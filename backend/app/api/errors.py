from fastapi.responses import JSONResponse


async def overflow_error_handler(_: object, exc: Exception) -> JSONResponse:
    """An id past SQLite's 64-bit integer matches nothing, so it is a missing one, not a crash."""
    if "SQLite INTEGER" not in str(exc):
        raise exc
    return JSONResponse({"detail": "Not found"}, status_code=404)
