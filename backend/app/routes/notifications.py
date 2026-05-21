from __future__ import annotations

from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.services import notifier_service as notifier

router = APIRouter(prefix="/api/notifications", tags=["notifications"])


class TestPayload(BaseModel):
    message: str = Field(default="Test from terminal", max_length=500)


@router.get("/status")
def get_status() -> dict:
    return notifier.status()


@router.post("/test")
def test_send(payload: TestPayload) -> dict:
    delivered = notifier.send("Terminal Test", payload.message)
    return {"delivered": delivered}
