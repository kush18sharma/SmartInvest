# Auto-pick the newest Python >= 3.11 that's actually installed.
# Override on the command line: `make setup PYTHON=python3.12`
PYTHON ?= $(shell command -v python3.13 || command -v python3.12 || command -v python3.11 || command -v python3)

# Where the production server's PID + log live. Kept in data/ which is
# already gitignored.
PID_FILE := data/terminal.pid
LOG_FILE := data/terminal.log

.PHONY: help setup setup-backend setup-frontend dev backend frontend build \
        start stop restart status logs app uninstall-app \
        clean lint test check check-python check-node doctor

help:
	@echo "InvestSmart — make targets"
	@echo ""
	@echo "  Setup / dev"
	@echo "    doctor           Diagnose your setup (run this if anything seems off)"
	@echo "    setup            Install backend + frontend dependencies"
	@echo "    dev              Run backend (8000) and frontend (5173) together (HMR)"
	@echo "    backend          Run backend only (dev, with reload)"
	@echo "    frontend         Run frontend only (Vite dev server)"
	@echo ""
	@echo "  Production / packaged"
	@echo "    build            Build the frontend into frontend/dist/"
	@echo "    start            Start prod server (one process on :8000) in background"
	@echo "    stop             Stop the prod server"
	@echo "    restart          stop + start"
	@echo "    status           Is the prod server running?"
	@echo "    logs             Tail the prod server log"
	@echo "    app              Build + install InvestSmart.app into ~/Applications"
	@echo "    uninstall-app    Remove InvestSmart.app from ~/Applications"
	@echo ""
	@echo "  Misc"
	@echo "    load-universe    One-shot: pull S&P 500 + NIFTY 50 fundamentals into DuckDB"
	@echo "    lint             Typecheck the frontend + enforce the data-layer boundary"
	@echo "    test             Run backend pytest suite"
	@echo "    check            lint + test"
	@echo "    clean            Remove caches"

doctor:
	@echo "=== Tooling ==="
	@command -v brew >/dev/null && echo "brew    : $$(brew --version | head -1)" || echo "brew    : MISSING (install from https://brew.sh)"
	@command -v $(PYTHON) >/dev/null && echo "python  : $$($(PYTHON) --version) ($(PYTHON))" || echo "python  : MISSING — run: brew install python@3.11"
	@command -v node >/dev/null && echo "node    : $$(node --version)" || echo "node    : MISSING — run: brew install node"
	@command -v npm  >/dev/null && echo "npm     : $$(npm --version)"  || echo "npm     : MISSING — run: brew install node"
	@echo ""
	@echo "=== Backend venv ==="
	@if [ -x backend/.venv/bin/python ]; then \
		echo "venv    : $$(backend/.venv/bin/python --version)"; \
		if backend/.venv/bin/python -c "import fastapi" 2>/dev/null; then \
			echo "fastapi : OK ($$(backend/.venv/bin/python -c 'import fastapi; print(fastapi.__version__)'))"; \
		else \
			echo "fastapi : NOT INSTALLED in venv — recreate it:"; \
			echo "          rm -rf backend/.venv && make setup PYTHON=python3.11"; \
		fi; \
	else \
		echo "venv    : not created — run: make setup"; \
	fi
	@echo ""
	@echo "=== Frontend ==="
	@if [ -d frontend/node_modules ]; then echo "modules : installed"; else echo "modules : not installed — run: make setup"; fi

check-python:
	@command -v $(PYTHON) >/dev/null 2>&1 || { \
		echo ""; \
		echo "ERROR: Could not find Python 3.11+. Install it first:"; \
		echo "  brew install python@3.11"; \
		echo ""; \
		echo "Then re-run: make setup"; \
		exit 1; \
	}
	@$(PYTHON) -c 'import sys; vi=sys.version_info; \
exit(0) if (vi.major,vi.minor) >= (3,11) else \
(print("\nERROR: %s is %d.%d.%d but this project needs >= 3.11.\n  brew install python@3.11\nThen: rm -rf backend/.venv && make setup PYTHON=python3.11\n" % ("$(PYTHON)", vi.major, vi.minor, vi.micro)) or exit(1))'
	@echo "Using $(PYTHON): $$($(PYTHON) --version)"

check-node:
	@command -v npm >/dev/null 2>&1 || { \
		echo ""; \
		echo "ERROR: Node.js / npm not installed. Install first:"; \
		echo "  brew install node"; \
		echo ""; \
		exit 1; \
	}
	@echo "Using node: $$(node --version), npm: $$(npm --version)"

setup: setup-backend setup-frontend

setup-backend: check-python
	cd backend && $(PYTHON) -m venv .venv && \
		.venv/bin/pip install --upgrade pip && \
		.venv/bin/pip install -r requirements.txt && \
		cp -n .env.example .env || true
	@echo "Backend ready. Edit terminal/backend/.env to add API keys (optional)."

setup-frontend: check-node
	cd frontend && (npm ci || npm install)

backend: check-python
	cd backend && .venv/bin/python -m app.main

frontend: check-node
	cd frontend && npm run dev

dev:
	@if [ ! -x backend/.venv/bin/python ]; then \
		echo ""; \
		echo "ERROR: backend/.venv missing. Run 'make setup' first."; \
		echo ""; \
		exit 1; \
	fi
	@if ! backend/.venv/bin/python -c "import fastapi" 2>/dev/null; then \
		echo ""; \
		echo "ERROR: fastapi is not installed in backend/.venv."; \
		echo "Most likely the venv was built with the wrong Python (3.9 instead of 3.11+)."; \
		echo ""; \
		echo "Recover with:"; \
		echo "  rm -rf backend/.venv"; \
		echo "  make setup PYTHON=python3.11"; \
		echo ""; \
		echo "Run 'make doctor' to see your tooling state."; \
		exit 1; \
	fi
	@if ! command -v npm >/dev/null 2>&1; then \
		echo ""; \
		echo "ERROR: npm not installed. Run: brew install node"; \
		echo ""; \
		exit 1; \
	fi
	@echo "Starting backend (8000) + frontend (5173). Ctrl+C stops both."
	@( cd backend && .venv/bin/python -m app.main 2>&1 | sed -u 's/^/[backend] /' ) & \
	BACK_PID=$$! ; \
	trap "kill $$BACK_PID 2>/dev/null; exit" INT TERM ; \
	sleep 2 ; \
	( cd frontend && npm run dev 2>&1 | sed -u 's/^/[frontend] /' ) ; \
	kill $$BACK_PID 2>/dev/null || true

load-universe:
	cd backend && .venv/bin/python -c "from app.services.screener_service import load_universe; print(load_universe('ALL'))"

lint:
	cd frontend && npx tsc --noEmit
	./scripts/check-data-layer.sh

test:
	cd backend && .venv/bin/python -m pytest

check: lint test

clean:
	find backend -type d -name "__pycache__" -prune -exec rm -rf {} + 2>/dev/null || true
	rm -rf frontend/node_modules frontend/dist 2>/dev/null || true

# -----------------------------------------------------------------------------
# Production single-process mode (for the Mac app)
# -----------------------------------------------------------------------------

build: check-node
	cd frontend && (npm ci || npm install) && npm run build
	@echo ""
	@echo "Frontend built to frontend/dist/"

# Start the prod server in the background. Uses a PID file so we don't
# spawn multiple instances. Idempotent: if it's already running, exits 0.
start:
	@mkdir -p data
	@if [ -f $(PID_FILE) ] && kill -0 $$(cat $(PID_FILE)) 2>/dev/null; then \
		echo "Already running (pid $$(cat $(PID_FILE))). Use 'make restart' to bounce."; \
		exit 0; \
	fi
	@if [ ! -x backend/.venv/bin/python ]; then \
		echo "ERROR: backend/.venv missing. Run 'make setup' first."; exit 1; \
	fi
	@if [ ! -d frontend/dist ]; then \
		echo "frontend/dist missing — running 'make build' first..."; \
		$(MAKE) build || exit 1; \
	fi
	@echo "Starting Terminal on http://127.0.0.1:8000 (logs: $(LOG_FILE))"
	@# `exec` replaces the subshell with python so $$! is the python PID, not
	@# a transient wrapper subshell that immediately exits.
	@( cd backend && exec nohup .venv/bin/python -m app.main >> ../$(LOG_FILE) 2>&1 ) & \
		echo $$! > $(PID_FILE)
	@sleep 2
	@if kill -0 $$(cat $(PID_FILE)) 2>/dev/null; then \
		echo "Started (pid $$(cat $(PID_FILE))). Open: http://127.0.0.1:8000"; \
	else \
		echo "Failed to start. Check $(LOG_FILE)"; rm -f $(PID_FILE); exit 1; \
	fi

stop:
	@if [ -f $(PID_FILE) ]; then \
		PID=$$(cat $(PID_FILE)); \
		if kill -0 $$PID 2>/dev/null; then \
			echo "Stopping pid $$PID..."; \
			kill $$PID; \
			for i in 1 2 3 4 5; do \
				kill -0 $$PID 2>/dev/null || break; \
				sleep 1; \
			done; \
			kill -0 $$PID 2>/dev/null && kill -9 $$PID 2>/dev/null || true; \
			echo "Stopped."; \
		else \
			echo "Stale PID file (no process). Cleaning up."; \
		fi; \
		rm -f $(PID_FILE); \
	else \
		echo "Not running."; \
	fi
	@# The PID file is lost if the shell that ran `make start` is killed, which
	@# leaves a process holding :8000 that `make start` then cannot bind over.
	@ORPHANS=$$(lsof -ti :8000 2>/dev/null || true); \
	if [ -n "$$ORPHANS" ]; then \
		echo "Reclaiming port 8000 from untracked pid(s): $$ORPHANS"; \
		kill $$ORPHANS 2>/dev/null || true; \
	fi
	@# Poll rather than sleep: `restart` runs `start` the instant this returns,
	@# and a SIGTERM'd uvicorn holds the listening socket for a beat while it
	@# shuts down, which is long enough for the new process to fail to bind.
	@for i in 1 2 3 4 5 6 7 8 9 10; do \
		lsof -ti :8000 >/dev/null 2>&1 || break; \
		[ $$i = 5 ] && kill -9 $$(lsof -ti :8000 2>/dev/null) 2>/dev/null || true; \
		sleep 1; \
	done

restart: stop start

status:
	@if [ -f $(PID_FILE) ] && kill -0 $$(cat $(PID_FILE)) 2>/dev/null; then \
		echo "RUNNING (pid $$(cat $(PID_FILE))) — http://127.0.0.1:8000"; \
	else \
		echo "STOPPED"; \
	fi

logs:
	@touch $(LOG_FILE)
	@tail -f $(LOG_FILE)

# Build an InvestSmart.app launcher and drop it into ~/Applications.
# The actual bundle scaffolding lives in scripts/install-mac-app.sh,
# which keeps Makefile escaping sane.
app: build
	@bash scripts/install-mac-app.sh

# Removes the current InvestSmart.app *and* the legacy Terminal.app
# from a previous rename, so Spotlight doesn't keep stale entries.
uninstall-app:
	@removed=0; \
	for APP_DIR in "$$HOME/Applications/InvestSmart.app" "$$HOME/Applications/Terminal.app"; do \
		if [ -d "$$APP_DIR" ]; then \
			rm -rf "$$APP_DIR"; echo "Removed $$APP_DIR"; removed=1; \
		fi; \
	done; \
	if [ $$removed -eq 0 ]; then echo "Not installed."; fi
