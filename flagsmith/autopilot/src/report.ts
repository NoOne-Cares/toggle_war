// A small page that shows each guardrail's evidence over time against the
// threshold, and the moment Autopilot acted. Bind it to 127.0.0.1 only.
import { createServer } from "node:http";
import type { Check } from "./autopilot.ts";

const escape = (value: unknown) =>
  String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const COLORS = ["#2563eb", "#d97706", "#7c3aed", "#059669"];

function chart(checks: Check[]): string {
  const judged = checks.filter((c) => c.guardrails?.length);
  if (judged.length < 2) return `<p class="muted">Waiting for checks.</p>`;
  const width = 720;
  const height = 220;
  const pad = 36;
  const threshold = judged[0]!.guardrails![0]!.threshold;
  const series = new Map<string, number[]>();
  judged.forEach((check, i) => {
    for (const g of check.guardrails!) {
      const key = `${g.event} (${g.variant})`;
      const values = series.get(key) ?? Array(judged.length).fill(NaN);
      values[i] = Math.max(0, Math.min(g.logLambda, threshold * 2));
      series.set(key, values);
    }
  });
  const top = threshold * 2;
  const x = (i: number) => pad + (i / (judged.length - 1)) * (width - pad * 2);
  const y = (v: number) => height - pad - (v / top) * (height - pad * 2);
  const lines = [...series.entries()]
    .map(([key, values], i) => {
      const points = values.map((v, j) => (Number.isNaN(v) ? null : `${x(j).toFixed(1)},${y(v).toFixed(1)}`)).filter(Boolean);
      return `<polyline fill="none" stroke="${COLORS[i % COLORS.length]}" stroke-width="2" points="${points.join(" ")}"><title>${escape(key)}</title></polyline>`;
    })
    .join("");
  const legend = [...series.keys()]
    .map((key, i) => `<span><i style="background:${COLORS[i % COLORS.length]}"></i>${escape(key)}</span>`)
    .join("");
  const acted = judged.findIndex((c) => c.action);
  const marker =
    acted >= 0
      ? `<line x1="${x(acted)}" x2="${x(acted)}" y1="${pad / 2}" y2="${height - pad}" stroke="#dc2626" stroke-width="2"/>
         <text x="${x(acted) + 4}" y="${pad / 2 + 10}" fill="#dc2626" font-size="12">${escape(judged[acted]!.action!.dryRun ? "would act (dry run)" : "rolled back")}</text>`
      : "";
  return `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Guardrail evidence over time">
    <line x1="${pad}" x2="${width - pad}" y1="${y(threshold)}" y2="${y(threshold)}" stroke="currentColor" stroke-dasharray="4 4" opacity=".6"/>
    <text x="${pad}" y="${y(threshold) - 6}" font-size="12" fill="currentColor">threshold log(1/α) = ${threshold.toFixed(2)}</text>
    <line x1="${pad}" x2="${width - pad}" y1="${height - pad}" y2="${height - pad}" stroke="currentColor" opacity=".3"/>
    <text x="${pad}" y="${height - 10}" font-size="12" fill="currentColor">${escape(judged[0]!.at.slice(11, 19))}</text>
    <text x="${width - pad}" y="${height - 10}" font-size="12" text-anchor="end" fill="currentColor">${escape(judged.at(-1)!.at.slice(11, 19))}</text>
    ${lines}${marker}</svg><div class="legend">${legend}</div>`;
}

function section(name: string, checks: Check[]): string {
  const last = checks.at(-1)!;
  const events = checks.filter((c) => c.kind === "breach" || c.kind === "error" || c.action);
  const rows = (last.guardrails ?? [])
    .map(
      (g) => `<tr><td>${escape(g.event)}</td><td>${escape(g.variant)}</td><td>${g.n.control} / ${g.n.variant}</td>
        <td>${g.controlMean.toFixed(3)}</td><td>${g.variantMean.toFixed(3)}</td><td>${g.logLambda.toFixed(2)}</td>
        <td>${g.harmful ? "<b class=bad>breached</b>" : g.significant ? "different, not harmful" : "ok"}</td></tr>`,
    )
    .join("");
  const srm = last.srm
    ? `<p>Traffic split: observed ${escape(JSON.stringify(last.srm.observed))}, expected ${escape(
        JSON.stringify(last.srm.expected),
      )}, log Bayes factor ${last.srm.logBayesFactor.toFixed(2)}${last.srm.mismatch ? " <b class=bad>mismatch</b>" : ""}</p>`
    : "";
  const log = events
    .slice(-20)
    .reverse()
    .map(
      (c) =>
        `<li><time>${escape(c.at)}</time> ${escape(c.kind)}: ${escape(c.reason ?? "")}${
          c.action ? ` → <b>${escape(c.action.type)}</b> ${escape(c.action.detail ?? "")}` : ""
        }</li>`,
    )
    .join("");
  return `<section><h2>${escape(name)}</h2>
    <p class="muted">Last check ${escape(last.at)}: ${escape(last.kind)}${last.reason ? ` (${escape(last.reason)})` : ""}</p>
    ${chart(checks)}
    ${rows ? `<table><tr><th>Guardrail</th><th>Variant</th><th>n control / variant</th><th>Control mean</th><th>Variant mean</th><th>log Λ</th><th></th></tr>${rows}</table>` : ""}
    ${srm}
    ${log ? `<h3>Decisions</h3><ul>${log}</ul>` : ""}</section>`;
}

export function renderReport(checks: Check[]): string {
  const byExperiment = new Map<string, Check[]>();
  for (const check of checks) byExperiment.set(check.experiment, [...(byExperiment.get(check.experiment) ?? []), check]);
  const body = [...byExperiment.entries()].map(([name, list]) => section(name, list)).join("") || "<p>No checks yet.</p>";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="refresh" content="10"><title>Autopilot</title>
<style>
:root{color-scheme:light dark;font-family:system-ui,sans-serif}body{max-width:60rem;margin:2rem auto;padding:0 1rem;line-height:1.5}
.muted{opacity:.7}.bad{color:#dc2626}svg{width:100%;height:auto;margin:.5rem 0}table{border-collapse:collapse;width:100%;font-size:.9rem}
td,th{border-bottom:1px solid #8884;padding:.3rem .5rem;text-align:left}.legend span{margin-right:1rem;font-size:.85rem}
.legend i{display:inline-block;width:.8rem;height:.8rem;margin-right:.3rem;vertical-align:middle;border-radius:2px}
section{margin-bottom:2.5rem}time{font-variant-numeric:tabular-nums;opacity:.7}
</style></head><body><h1>Autopilot</h1>
<p class="muted">Guardrails are tested with an always-valid sequential test, so checking every few seconds does not raise the false alarm rate.</p>
${body}</body></html>`;
}

export function serveReport(port: number, read: () => Check[]) {
  const server = createServer((req, res) => {
    if (req.url !== "/" && req.url !== "/index.html") {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(renderReport(read()));
  });
  server.listen(port, process.env.AUTOPILOT_REPORT_HOST ?? "127.0.0.1");
  return server;
}
