"""FastAPI entry point."""
from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.db import duck, sqlite as sql
from app.db.notes_schema import ensure_notes_table
from app.db.supply_chain_schema import ensure_supply_chain_table
from app.routes import (
    alerts,
    earnings,
    fundamentals,
    news,
    notes,
    notifications,
    portfolio,
    quotes,
    screener,
    supply_chain,
    watchlist,
)
from app.scheduler import start_scheduler
from app.services import supply_chain_service as scs

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
log = logging.getLogger("terminal")

_scheduler = None


@asynccontextmanager
async def lifespan(app: FastAPI):
    sql.init_db()
    ensure_notes_table()
    ensure_supply_chain_table()
    # Idempotent: only inserts rows that don't already exist.
    scs.seed_default_links()
    duck.init_db()
    global _scheduler
    _scheduler = start_scheduler()
    log.info("Terminal backend ready")
    yield
    if _scheduler:
        _scheduler.shutdown(wait=False)


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="Personal Bloomberg Terminal",
        version="0.2.0",
        lifespan=lifespan,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[
            "http://localhost:5173",
            "http://127.0.0.1:5173",
        ],
        allow_credentials=False,
        allow_methods=["GET", "POST", "DELETE", "PUT", "OPTIONS"],
        allow_headers=["*"],
    )

    @app.get("/api/health")
    def health() -> dict:
        return {
            "status": "ok",
            "version": app.version,
            "cache_ttl": settings.quote_cache_ttl,
        }

    app.include_router(quotes.router)
    app.include_router(watchlist.router)
    app.include_router(fundamentals.router)
    app.include_router(news.router)
    app.include_router(portfolio.router)
    app.include_router(screener.router)
    app.include_router(alerts.router)
    app.include_router(notes.router)
    app.include_router(earnings.router)
    app.include_router(notifications.router)
    app.include_router(supply_chain.router)

    return app


app = create_app()


def main() -> None:
    import uvicorn

    settings = get_settings()
    uvicorn.run(
        "app.main:app",
        host=settings.backend_host,
        port=settings.backend_port,
        reload=True,
    )


if __name__ == "__main__":
    main()
