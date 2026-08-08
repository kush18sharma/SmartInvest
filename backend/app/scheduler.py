"""APScheduler jobs: nightly universe refresh + periodic alert evaluation."""
from __future__ import annotations

import logging

from apscheduler.schedulers.background import BackgroundScheduler

from app.services import alerts_service as als
from app.services import paper_service as paper
from app.services import screener_service as ss

log = logging.getLogger(__name__)


def _nightly_universe() -> None:
    log.info("Running nightly universe refresh...")
    try:
        result = ss.load_universe("ALL")
        log.info("Universe refresh complete: %s", result)
    except Exception as exc:
        log.error("Universe refresh failed: %s", exc)


def _evaluate_alerts() -> None:
    try:
        triggered = als.evaluate_alerts()
        if triggered:
            log.info("Alerts triggered: %s", triggered)
    except Exception as exc:
        log.error("Alert evaluation failed: %s", exc)


def _fill_paper_orders() -> None:
    try:
        paper.evaluate_open_orders()
    except Exception as exc:
        log.error("Paper order evaluation failed: %s", exc)


def start_scheduler() -> BackgroundScheduler:
    sched = BackgroundScheduler(timezone="UTC")
    # Nightly fundamentals refresh at 02:00 UTC
    sched.add_job(_nightly_universe, "cron", hour=2, minute=0)
    # Alert evaluation every 30 minutes
    sched.add_job(_evaluate_alerts, "interval", minutes=30)
    # Resting paper orders. Cheap: it only touches symbols that have an open
    # order, and the 5m bars behind it are cached for two minutes anyway.
    sched.add_job(_fill_paper_orders, "interval", minutes=2)
    sched.start()
    log.info("Scheduler started")
    return sched
