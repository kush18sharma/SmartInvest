import { useEffect, useState } from "react";
import { api, type AlertRow } from "../lib/api";
import { apiExt, type NotifierStatus } from "../lib/api-ext";
import { fmtNum } from "../lib/format";

const METRICS = [
  { key: "price", label: "Price" },
  { key: "change_pct", label: "Day % Change" },
  { key: "pe", label: "P/E" },
  { key: "pb", label: "P/B" },
  { key: "dividend_yield", label: "Dividend Yield" },
];
const OPS = [">", "<", ">=", "<=", "="];

export function Alerts() {
  const [alerts, setAlerts] = useState<AlertRow[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [form, setForm] = useState({ symbol: "", metric: "price", operator: ">", threshold: "" });
  const [notif, setNotif] = useState<NotifierStatus | null>(null);
  const [testResult, setTestResult] = useState<string>("");

  async function load() {
    try {
      const r = await api.alerts.list();
      setAlerts(r.alerts);
    } catch (e) {
      setErr((e as Error).message);
    }
  }
  async function loadNotif() {
    try {
      setNotif(await apiExt.notifications.status());
    } catch {
      /* ignore */
    }
  }
  useEffect(() => { load(); loadNotif(); }, []);

  async function add() {
    setErr(null);
    try {
      await api.alerts.add(
        form.symbol.trim().toUpperCase(),
        form.metric,
        form.operator,
        parseFloat(form.threshold),
      );
      setForm({ ...form, symbol: "", threshold: "" });
      load();
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  async function evalNow() {
    try {
      const r = await api.alerts.evaluate();
      if (r.triggered.length === 0) alert("No alerts triggered");
      else alert(`${r.triggered.length} alert(s) triggered — notifications dispatched if configured`);
      load();
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  async function testNotify() {
    setTestResult("sending…");
    try {
      const r = await apiExt.notifications.test();
      const parts: string[] = [];
      if (r.delivered.telegram) parts.push("Telegram ✓");
      else if (notif?.telegram_configured) parts.push("Telegram ✗");
      if (r.delivered.desktop) parts.push("Desktop ✓");
      else if (notif?.desktop_supported) parts.push("Desktop ✗");
      setTestResult(parts.join(" • ") || "no channels configured");
    } catch (e) {
      setTestResult((e as Error).message);
    }
  }

  return (
    <div className="h-full p-1">
      <div className="panel h-full flex flex-col">
        <div className="panel-header">
          <span>Alerts</span>
          <button onClick={evalNow} className="btn-amber">Evaluate Now</button>
        </div>
        <div className="p-2 text-xs">
          {err && <div className="text-terminal-red mb-2">{err}</div>}

          <div className="panel p-2 mb-3 flex justify-between items-center">
            <div>
              <span className="text-terminal-amber text-[10px] uppercase tracking-wider mr-3">
                Notifications
              </span>
              <span className={notif?.telegram_configured ? "text-terminal-green" : "text-terminal-dim"}>
                Telegram: {notif?.telegram_configured ? "configured" : "off"}
              </span>
              <span className="mx-2 text-terminal-dim">|</span>
              <span className={notif?.desktop_supported ? "text-terminal-green" : "text-terminal-dim"}>
                Desktop: {notif?.desktop_supported ? "macOS banner" : "off"}
              </span>
              {testResult && <span className="ml-3 text-terminal-amber">{testResult}</span>}
            </div>
            <button onClick={testNotify} className="btn">Send Test</button>
          </div>

          <div className="panel p-2 mb-3">
            <div className="text-terminal-amber text-[10px] uppercase tracking-wider mb-2">
              New Alert
            </div>
            <div className="grid grid-cols-5 gap-2">
              <input
                className="input"
                placeholder="Symbol"
                value={form.symbol}
                onChange={(e) => setForm({ ...form, symbol: e.target.value })}
              />
              <select
                className="input"
                value={form.metric}
                onChange={(e) => setForm({ ...form, metric: e.target.value })}
              >
                {METRICS.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
              </select>
              <select
                className="input"
                value={form.operator}
                onChange={(e) => setForm({ ...form, operator: e.target.value })}
              >
                {OPS.map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
              <input
                className="input"
                type="number"
                step="any"
                placeholder="Threshold"
                value={form.threshold}
                onChange={(e) => setForm({ ...form, threshold: e.target.value })}
              />
              <button onClick={add} className="btn-amber">Create</button>
            </div>
          </div>
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="text-terminal-dim border-b border-terminal-border">
                <th className="text-left py-1 px-2">Symbol</th>
                <th className="text-left py-1 px-2">Metric</th>
                <th className="text-left py-1 px-2">Op</th>
                <th className="text-right py-1 px-2">Threshold</th>
                <th className="text-left py-1 px-2">Status</th>
                <th className="text-left py-1 px-2">Triggered</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {alerts.map((a) => (
                <tr key={a.id} className="border-b border-terminal-border hover:bg-terminal-panelAlt">
                  <td className="py-1 px-2 font-bold text-terminal-amber">{a.symbol}</td>
                  <td className="py-1 px-2">{a.metric}</td>
                  <td className="py-1 px-2">{a.operator}</td>
                  <td className="py-1 px-2 text-right num">{fmtNum(a.threshold)}</td>
                  <td className="py-1 px-2">
                    {a.is_active ? (
                      <span className="text-terminal-green">active</span>
                    ) : (
                      <span className="text-terminal-dim">triggered</span>
                    )}
                  </td>
                  <td className="py-1 px-2 text-terminal-dim">{a.triggered_at || "—"}</td>
                  <td className="py-1 px-2 text-right">
                    <button
                      onClick={async () => {
                        await api.alerts.delete(a.id);
                        load();
                      }}
                      className="text-terminal-red"
                    >×</button>
                  </td>
                </tr>
              ))}
              {alerts.length === 0 && (
                <tr><td colSpan={7} className="py-4 text-center text-terminal-dim">No alerts</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
