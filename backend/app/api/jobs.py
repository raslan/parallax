import asyncio
import json
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.database import SessionLocal, get_db
from app.models.job import Job, JobStatus
from app.schemas import JobRead
from app.services import job_files

router = APIRouter(prefix="/jobs", tags=["jobs"])


async def files_busy_handler(_: Request, exc: job_files.FilesBusy) -> JSONResponse:
    return JSONResponse({"detail": str(exc)}, status_code=409)


def active_jobs(db: Session) -> list[dict]:
    """The running and waiting jobs as the stream sends them. `file_progress` maps the catalogue
    id of each file being worked on to how much of it is done."""
    active = db.query(Job).filter(Job.status.in_([JobStatus.RUNNING, JobStatus.PENDING])).all()
    return [
        {
            "id": j.id,
            "type": j.type,
            "status": j.status,
            "progress": j.progress,
            "processed_files": j.processed_files,
            "total_files": j.total_files,
            "current_file": j.current_file,
            "error": j.error,
            "library_id": j.library_id,
            "started_at": j.started_at.isoformat() if j.started_at else None,
            "file_progress": {
                file_id: round(fraction, 2)
                for file_id, fraction in job_files.active_progress(j.id).items()
            },
        }
        for j in active
    ]


@router.get("/stream")
async def stream_jobs():
    """SSE stream that pushes active job state every 500ms until all jobs settle."""

    async def generate():
        last_payload = None
        idle_ticks = 0
        while True:
            # Open/close per tick rather than holding one connection for the
            # whole (potentially indefinite) SSE lifetime — a handful of open
            # tabs/reconnects would otherwise exhaust the pool.
            db = SessionLocal()
            try:
                active = active_jobs(db)
            finally:
                db.close()
            payload = json.dumps(active)

            if payload != last_payload:
                yield f"data: {payload}\n\n"
                last_payload = payload
                idle_ticks = 0
            else:
                idle_ticks += 1

            # Slow down polling when idle; keep fast when jobs are running
            delay = 0.5 if active else min(2.0 + idle_ticks * 0.5, 10.0)
            await asyncio.sleep(delay)

    return StreamingResponse(
        generate(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.get("", response_model=list[JobRead])
def list_jobs(
    limit: int = Query(50, ge=1, le=200),
    db: Session = Depends(get_db),
):
    return db.query(Job).order_by(Job.created_at.desc()).limit(limit).all()


@router.get("/{job_id}", response_model=JobRead)
def get_job(job_id: int, db: Session = Depends(get_db)):
    job = db.get(Job, job_id)
    if not job:
        raise HTTPException(404, "Job not found")
    return job


class JobFile(BaseModel):
    id: int
    path: str
    state: Literal["queued", "running", "done", "skipped", "failed"]
    size: int
    codec: str | None
    result_path: str | None
    result_size: int | None
    error: str | None


class JobFiles(BaseModel):
    kind: Literal["video", "audio", "image"] | None
    files: list[JobFile]


@router.get("/{job_id}/files", response_model=JobFiles, summary="Get the files of a job")
def get_job_files(job_id: int, db: Session = Depends(get_db)):
    """The files a job holds and what became of each one. `error` says why a file failed, or why
    it was left as it was. Empty for a job that does not work on
    chosen files, and for a job that ended before the last restart."""
    if not db.get(Job, job_id):
        raise HTTPException(404, "Job not found")
    return job_files.snapshot(job_id) or {"kind": None, "files": []}


@router.post("/{job_id}/retry-cpu")
async def retry_cpu(job_id: int, db: Session = Depends(get_db)):
    """Re-run the files a GPU encode failure left untouched, on the software encoder."""
    from app.queue import enqueue
    from app.services.retry_cpu import plan_retry

    new_id, fn, args = plan_retry(db, job_id)
    await enqueue(new_id, fn, *args)
    return {"job_id": new_id}


@router.get("/{job_id}/logs")
def get_job_logs(job_id: int, db: Session = Depends(get_db)):
    from app.models.job import JobLog

    job = db.get(Job, job_id)
    if not job:
        raise HTTPException(404, "Job not found")
    logs = db.query(JobLog).filter(JobLog.job_id == job_id).order_by(JobLog.timestamp).all()
    return [
        {
            "message": log_entry.message,
            "level": log_entry.level,
            "timestamp": log_entry.timestamp.isoformat(),
        }
        for log_entry in logs
    ]


@router.post("/{job_id}/cancel", status_code=202)
def cancel_job(job_id: int, db: Session = Depends(get_db)):
    from app.queue import cancel_pending
    from app.services.common import now, request_cancel

    job = db.get(Job, job_id)
    if not job:
        raise HTTPException(404, "Job not found")
    if job.status not in (JobStatus.RUNNING, JobStatus.PENDING):
        raise HTTPException(400, "Job is not cancellable")

    if job.status == JobStatus.PENDING:
        cancel_pending(job_id)
        job.status = JobStatus.CANCELLED
        job.error = "Cancelled by user"
        job.finished_at = now()
        db.commit()
    else:
        request_cancel(job_id)

    return {"message": "Cancelled"}


@router.delete("/history", status_code=204)
def clear_history(db: Session = Depends(get_db)):
    from app.models.job import JobLog

    ended = [JobStatus.COMPLETED, JobStatus.FAILED, JobStatus.CANCELLED]
    job_ids = [j.id for j in db.query(Job.id).filter(Job.status.in_(ended))]
    if job_ids:
        db.query(JobLog).filter(JobLog.job_id.in_(job_ids)).delete(synchronize_session=False)
        db.query(Job).filter(Job.id.in_(job_ids)).delete(synchronize_session=False)
        db.commit()
        job_files.forget(job_ids)
