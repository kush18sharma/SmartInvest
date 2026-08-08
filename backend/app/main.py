"""FastAPI entry point."""
from __future__ import annotations

import logging
import os
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.config import REPO_ROOT, get_settings
from app.db import duck, sqlite as sql
from app.db.markets_schema import ensure_markets_tables
from app.db.notes_schema import ensure_notes_table
from app.db.paper_schema import ensure_paper_tables
from app.db.supply_chain_schema import ensure_supply_chain_table
from app.routes import (
    alerts,
    earnings,
    fundamentals,
    markets,
    news,
    notes,
    notifications,
    paper,
    portfolio,
    quotes,
    screener,
    supply_chain,
    watchlist,
)
from app.scheduler import start_scheduler
from app.services import markets_service as mks
from app.services import supply_chain_service as scs
from app.utils.cache import get_cache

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
    ensure_markets_tables()
    ensure_paper_tables()
    # Idempotent: only inserts rows that don't already exist.
    scs.seed_default_links()
    mks.seed_defaults()
    duck.init_db()
    swept = get_cache().sweep_expired()
    if swept:
        log.info("Dropped %d expired cache entries", swept)
    global _scheduler
    _scheduler = start_scheduler()
    log.info("Terminal backend ready")
    yield
    if _scheduler:
        _scheduler.shutdown(wait=False)


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="InvestSmart",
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
    app.include_router(markets.router)
    app.include_router(paper.router)

    # Serve the built React frontend from the same origin when present.
    # Lets the whole terminal run as a single process on a single port —
    # no Vite dev server, no CORS, no HMR cache. API routes still take
    # precedence because they were registered above.
    dist_dir = REPO_ROOT / "frontend" / "dist"
    if dist_dir.is_dir():
        assets_dir = dist_dir / "assets"
        if assets_dir.is_dir():
            app.mount(
                "/assets",
                StaticFiles(directory=str(assets_dir)),
                name="assets",
            )

        index_path = dist_dir / "index.html"

        @app.get("/{full_path:path}")
        def spa_fallback(full_path: str):
            # Never shadow API endpoints (404 here lets FastAPI's normal
            # 404 path apply if a route was missing).
            if full_path.startswith("api/"):
                raise HTTPException(status_code=404)

            # Allow direct access to bundled static files (favicon,
            # vite.svg, manifest, etc.) before falling back to the SPA.
            candidate = (dist_dir / full_path).resolve()
            try:
                candidate.relative_to(dist_dir.resolve())
            except ValueError:
                # Path traversal attempt — refuse and fall back to SPA.
                return FileResponse(index_path)
            if candidate.is_file():
                return FileResponse(candidate)

            return FileResponse(index_path)
    else:
        log.warning(
            "frontend/dist not found — UI will not be served. "
            "Run `make build` (or `npm run build` in frontend/) to build it."
        )

    return app


app = create_app()


def main() -> None:
    import uvicorn

    settings = get_settings()
    # Reload is great for dev (auto-reload on .py edits) but a foot-gun
    # in prod: it spawns a watcher, doubles processes, and re-runs
    # lifespan on every save. Toggle with TERMINAL_RELOAD=1 if needed.
    reload = os.environ.get("TERMINAL_RELOAD", "0") == "1"
    uvicorn.run(
        "app.main:app",
        host=settings.backend_host,
        port=settings.backend_port,
        reload=reload,
    )


if __name__ == "__main__":
    main()
