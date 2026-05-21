from __future__ import annotations

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app.services import alerts_service as als

router = APIRouter(prefix="/api/alerts", tags=["alerts"])


class AlertIn(BaseModel):
    symbol: str = Field(min_length=1, max_length=20)
    metric: str = Field(min_length=1, max_length=20)
    operator: str = Field(min_length=1, max_length=2)
    threshold: float


@router.get("")
def list_all(active_only: bool = False) -> dict:
    return {"alerts": als.list_alerts(active_only=active_only)}


@router.post("")
def add(payload: AlertIn) -> dict:
    try:
        return {"id": als.add_alert(
            payload.symbol, payload.metric, payload.operator, payload.threshold
        )}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.delete("/{alert_id}")
def delete(alert_id: int) -> dict:
    if not als.delete_alert(alert_id):
        raise HTTPException(status_code=404, detail="Not found")
    return {"deleted": alert_id}


@router.post("/evaluate")
def evaluate() -> dict:
    return {"triggered": als.evaluate_alerts()}
