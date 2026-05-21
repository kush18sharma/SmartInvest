"""Supply chain / dependency map.

A locally-curated registry of supplier <-> customer relationships between
publicly-listed companies. There is no free public API for this data, so
the registry is seeded from well-documented 10-K / supplier-list disclosures
and is fully editable by the user (add/delete via the API).

Storage: SQLite table `supply_chain_links` with one row per (customer,
supplier, product) triple; queries return both directions for a focal symbol.
"""
from __future__ import annotations

import logging
from typing import Any

from app.db import sqlite as sql
from app.db.supply_chain_schema import ensure_supply_chain_table
from app.utils.symbols import normalize

log = logging.getLogger(__name__)

MAX_PRODUCT = 200
MAX_URL = 500
MAX_NOTES = 2_000

# ---- Seed data ----
# Public-knowledge relationships sourced from supplier disclosures, 10-K filings,
# and press releases. Source URLs cite the most authoritative public reference.
# Treat this as a starting point — the user should add/edit to suit their needs.
SEED_LINKS: list[tuple[str, str, str, str]] = [
    # (customer, supplier, product, source_url)

    # --- Apple ecosystem ---
    ("AAPL", "TSM",      "Application processors (A/M-series SoC)",          "https://www.apple.com/supplier-list/"),
    ("AAPL", "AVGO",     "Wireless RF components (FBAR filters)",            "https://www.apple.com/supplier-list/"),
    ("AAPL", "QCOM",     "Cellular modems (5G iPhone)",                      "https://www.apple.com/supplier-list/"),
    ("AAPL", "SONY",     "CMOS image sensors for iPhone cameras",            "https://www.apple.com/supplier-list/"),
    ("AAPL", "005930.KS", "OLED displays for iPhone / iPad (Samsung)",       "https://www.apple.com/supplier-list/"),
    ("AAPL", "MU",       "NAND flash and DRAM",                              "https://www.apple.com/supplier-list/"),

    # --- AI / GPU stack ---
    ("NVDA", "TSM",      "GPU and accelerator manufacturing (H100, B200)",   "https://www.nvidia.com/"),
    ("NVDA", "MU",       "HBM3 / HBM3e memory for AI accelerators",          "https://investors.micron.com/"),
    ("NVDA", "005930.KS", "HBM3e memory for AI accelerators (Samsung)",      "https://semiconductor.samsung.com/"),
    ("AMD",  "TSM",      "CPU and GPU manufacturing",                        "https://www.amd.com/"),
    ("AVGO", "TSM",      "Wireless and networking chip fabrication",         "https://www.broadcom.com/"),

    # --- Semicap (TSM, INTC supply chain) ---
    ("TSM",  "ASML",     "EUV lithography systems for advanced nodes",       "https://www.asml.com/"),
    ("TSM",  "AMAT",     "Deposition and etch equipment",                    "https://www.appliedmaterials.com/"),
    ("TSM",  "KLAC",     "Process control and wafer inspection systems",     "https://www.kla.com/"),
    ("TSM",  "LRCX",     "Etch and deposition equipment",                    "https://www.lamresearch.com/"),
    ("INTC", "ASML",     "EUV / DUV lithography systems",                    "https://www.asml.com/"),

    # --- Hyperscaler GPU buyers (Nvidia downstream customers) ---
    ("META", "NVDA",     "GPUs for AI training infrastructure",              "https://about.meta.com/"),
    ("MSFT", "NVDA",     "GPUs for Azure AI infrastructure",                 "https://news.microsoft.com/"),
    ("ORCL", "NVDA",     "GPUs for OCI Supercluster",                        "https://www.oracle.com/cloud/"),
    ("GOOG", "TSM",      "TPU manufacturing",                                "https://cloud.google.com/tpu"),

    # --- Aerospace ---
    ("BA",   "GE",       "Jet engines (787, 747)",                           "https://www.boeing.com/"),
    ("BA",   "RTX",      "Pratt & Whitney engines",                          "https://www.boeing.com/"),
    ("BA",   "SPR",      "Fuselages and structures (737, 787)",              "https://www.boeing.com/"),
    ("LMT",  "RTX",      "Engines and propulsion subsystems",                "https://www.lockheedmartin.com/"),

    # --- India ---
    ("TCS.NS",      "MSFT", "Microsoft 365 + Azure for client deployments",   "https://www.tcs.com/"),
    ("INFY.NS",     "MSFT", "Microsoft cloud and tooling for delivery",       "https://www.infosys.com/"),
    ("RELIANCE.NS", "MSFT", "Strategic cloud partnership for Jio",            "https://news.microsoft.com/"),
    ("RELIANCE.NS", "GOOG", "Investment in Jio Platforms; Android partnership","https://about.google/"),
]


def _looks_like_ticker(s: str) -> bool:
    """Light validation: tickers are uppercase, may contain . - ^ digits."""
    s = (s or "").strip()
    if not s or len(s) > 20:
        return False
    return all(ch.isalnum() or ch in ".-^" for ch in s)


def _validate(customer: str, supplier: str, product: str,
              source_url: str, notes: str) -> tuple[str, str, str, str, str]:
    cust = normalize(customer)
    supp = normalize(supplier)
    if not _looks_like_ticker(cust):
        raise ValueError(f"customer ticker '{customer}' looks invalid")
    if not _looks_like_ticker(supp):
        raise ValueError(f"supplier ticker '{supplier}' looks invalid")
    if cust == supp:
        raise ValueError("customer and supplier cannot be the same ticker")
    prod = (product or "").strip()
    if not prod:
        raise ValueError("product / relationship description required")
    if len(prod) > MAX_PRODUCT:
        raise ValueError(f"product description too long (max {MAX_PRODUCT})")
    url = (source_url or "").strip()
    if len(url) > MAX_URL:
        raise ValueError(f"source_url too long (max {MAX_URL})")
    # Only allow http/https in source URLs to prevent javascript:/file: vectors
    # if a future UI ever opens them as <a href>.
    if url and not (url.startswith("http://") or url.startswith("https://")):
        raise ValueError("source_url must start with http:// or https://")
    notes_s = (notes or "").strip()[:MAX_NOTES]
    return cust, supp, prod, url, notes_s


# ---- Public API ----

def seed_default_links() -> int:
    """Idempotently insert the curated seed set. Returns rows inserted (0 if
    everything already present). Safe to call on every startup."""
    ensure_supply_chain_table()
    inserted = 0
    with sql.connection() as conn:
        for cust, supp, prod, url in SEED_LINKS:
            try:
                cust_n, supp_n, prod_n, url_n, _ = _validate(cust, supp, prod, url, "")
            except ValueError as exc:
                log.warning("Skipping invalid seed row %s/%s: %s", cust, supp, exc)
                continue
            c = conn.execute(
                "INSERT OR IGNORE INTO supply_chain_links "
                "(customer, supplier, product, source_url, notes) "
                "VALUES (?, ?, ?, ?, '')",
                (cust_n, supp_n, prod_n, url_n),
            )
            if c.rowcount:
                inserted += 1
    if inserted:
        log.info("supply_chain: seeded %d new links", inserted)
    return inserted


def add_link(customer: str, supplier: str, product: str,
             source_url: str = "", notes: str = "") -> int:
    ensure_supply_chain_table()
    cust, supp, prod, url, n = _validate(customer, supplier, product, source_url, notes)
    with sql.connection() as conn:
        try:
            c = conn.execute(
                "INSERT INTO supply_chain_links "
                "(customer, supplier, product, source_url, notes) "
                "VALUES (?, ?, ?, ?, ?)",
                (cust, supp, prod, url, n),
            )
            return int(c.lastrowid or 0)
        except Exception as exc:
            # Likely UNIQUE violation — surface a friendly error.
            raise ValueError(
                f"This relationship already exists: {cust} buys '{prod}' from {supp}."
            ) from exc


def delete_link(link_id: int) -> bool:
    ensure_supply_chain_table()
    with sql.connection() as conn:
        c = conn.execute("DELETE FROM supply_chain_links WHERE id = ?", (link_id,))
        return c.rowcount > 0


def get_for_symbol(symbol: str) -> dict[str, Any]:
    """Return both directions for a focal ticker:
       - suppliers: rows where this ticker is the customer (it BUYS from them)
       - customers: rows where this ticker is the supplier (they BUY from it)
    """
    ensure_supply_chain_table()
    sym = normalize(symbol)
    with sql.connection() as conn:
        suppliers = [
            dict(r) for r in conn.execute(
                "SELECT id, customer, supplier, product, source_url, notes, created_at "
                "FROM supply_chain_links WHERE customer = ? "
                "ORDER BY supplier ASC",
                (sym,),
            ).fetchall()
        ]
        customers = [
            dict(r) for r in conn.execute(
                "SELECT id, customer, supplier, product, source_url, notes, created_at "
                "FROM supply_chain_links WHERE supplier = ? "
                "ORDER BY customer ASC",
                (sym,),
            ).fetchall()
        ]
    return {
        "symbol": sym,
        "suppliers": suppliers,  # ticker BUYS each row's `product` from row.supplier
        "customers": customers,  # each row's `customer` BUYS row.product from ticker
        "supplier_count": len(suppliers),
        "customer_count": len(customers),
    }


def list_all(limit: int = 1000) -> list[dict[str, Any]]:
    ensure_supply_chain_table()
    limit = max(1, min(int(limit), 5000))
    with sql.connection() as conn:
        rows = conn.execute(
            "SELECT id, customer, supplier, product, source_url, notes, created_at "
            "FROM supply_chain_links ORDER BY customer, supplier LIMIT ?",
            (limit,),
        ).fetchall()
    return [dict(r) for r in rows]


def get_graph(symbol: str, depth: int = 2) -> dict[str, Any]:
    """BFS the supply graph up to `depth` hops in BOTH directions from `symbol`.

    The two BFSes are run independently so the graph stays a coherent chain:
      - Upstream BFS follows INCOMING edges (find this node's suppliers, then
        their suppliers, ...). Nodes get negative levels: -1, -2, ...
      - Downstream BFS follows OUTGOING edges (find this node's customers,
        then their customers, ...). Nodes get positive levels: +1, +2, ...

    This avoids the "sibling pollution" trap — when exploring AAPL we don't
    want to show NVDA at the same column just because both buy from TSM. If
    the user wants to inspect NVDA's network, they click NVDA in the graph
    to re-anchor on it.

    Edges are emitted in goods-flow direction (source = supplier, target =
    customer) so visual arrows read "supplies".
    """
    ensure_supply_chain_table()
    sym = normalize(symbol)
    depth = max(1, min(int(depth), 3))

    level: dict[str, int] = {sym: 0}
    edges_seen: set[int] = set()
    edges_out: list[dict[str, Any]] = []

    def _emit_edge(row: Any) -> None:
        eid = int(row["id"])
        if eid in edges_seen:
            return
        edges_seen.add(eid)
        edges_out.append({
            "id": eid,
            "source": row["supplier"],
            "target": row["customer"],
            "label": row["product"],
            "source_url": row["source_url"] or "",
        })

    # ---- Upstream BFS (follow each node's suppliers) ----
    frontier = [sym]
    for _ in range(depth):
        if not frontier:
            break
        placeholders = ",".join(["?"] * len(frontier))
        with sql.connection() as conn:
            rows = conn.execute(
                f"SELECT id, customer, supplier, product, source_url "
                f"FROM supply_chain_links WHERE customer IN ({placeholders})",
                tuple(frontier),
            ).fetchall()
        next_frontier: list[str] = []
        for r in rows:
            _emit_edge(r)
            supp = r["supplier"]
            if supp not in level:
                level[supp] = level[r["customer"]] - 1
                next_frontier.append(supp)
        frontier = next_frontier

    # ---- Downstream BFS (follow each node's customers) ----
    frontier = [sym]
    for _ in range(depth):
        if not frontier:
            break
        placeholders = ",".join(["?"] * len(frontier))
        with sql.connection() as conn:
            rows = conn.execute(
                f"SELECT id, customer, supplier, product, source_url "
                f"FROM supply_chain_links WHERE supplier IN ({placeholders})",
                tuple(frontier),
            ).fetchall()
        next_frontier = []
        for r in rows:
            _emit_edge(r)
            cust = r["customer"]
            if cust not in level:
                level[cust] = level[r["supplier"]] + 1
                next_frontier.append(cust)
        frontier = next_frontier

    nodes_out = [
        {"id": n, "label": n, "is_focal": n == sym, "level": lv}
        for n, lv in sorted(level.items(), key=lambda kv: (kv[1], kv[0]))
    ]

    return {
        "symbol": sym,
        "depth": depth,
        "nodes": nodes_out,
        "edges": edges_out,
    }
