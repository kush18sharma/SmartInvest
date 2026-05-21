from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field

from app.services import notes_service as ns

router = APIRouter(prefix="/api/notes", tags=["notes"])


class NoteIn(BaseModel):
    symbol: str = Field(min_length=1, max_length=20)
    body: str = Field(min_length=1, max_length=20_000)
    tags: str = Field(default="", max_length=500)


class NoteUpdate(BaseModel):
    body: str = Field(min_length=1, max_length=20_000)
    tags: str = Field(default="", max_length=500)


@router.get("")
def list_all(symbol: str | None = Query(None, max_length=20)) -> dict:
    return {"notes": ns.list_notes(symbol)}


@router.post("")
def create(payload: NoteIn) -> dict:
    try:
        return {"id": ns.add_note(payload.symbol, payload.body, payload.tags)}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.put("/{note_id}")
def update(note_id: int, payload: NoteUpdate) -> dict:
    try:
        ok = ns.update_note(note_id, payload.body, payload.tags)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    if not ok:
        raise HTTPException(status_code=404, detail="Not found")
    return {"ok": True}


@router.delete("/{note_id}")
def delete(note_id: int) -> dict:
    if not ns.delete_note(note_id):
        raise HTTPException(status_code=404, detail="Not found")
    return {"deleted": note_id}
