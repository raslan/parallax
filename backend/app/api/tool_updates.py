"""Whether newer versions of the downloaded tools exist, as last checked in the background."""

from datetime import datetime

from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.services import tool_updates

router = APIRouter(prefix="/tool-updates", tags=["downloads"])


class ToolStatus(BaseModel):
    id: str
    installed: str | None
    latest: str | None = Field(description="Null until a check has reached the source")
    update_available: bool


class ToolStatusList(BaseModel):
    tools: list[ToolStatus]
    checked_at: datetime | None


@router.get("", response_model=ToolStatusList)
def get_tool_updates():
    """What the last background check found. Answers at once and never goes to the network."""
    tools, checked_at = tool_updates.status()
    return ToolStatusList(
        tools=[
            ToolStatus(
                id=t.id,
                installed=t.installed,
                latest=t.latest,
                update_available=t.update_available,
            )
            for t in tools
        ],
        checked_at=checked_at,
    )
