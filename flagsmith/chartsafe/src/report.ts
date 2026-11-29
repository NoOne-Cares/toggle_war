import { createServer, type Server } from "node:http";
import type { Stats } from "./stats.ts";

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const STYLE = `:root{color-scheme:light dark}
body{font:15px/1.5 system-ui,sans-serif;max-width:62rem;margin:2rem auto;padding:0 1rem}
main{display:grid;gap:1rem;grid-template-columns:repeat(auto-fit,minmax(17rem,1fr));align-items:start}
section{border:1px solid #8886;border-radius:10px;padding:0 1rem 1rem}
h2{font-size:1rem;display:flex;justify-content:space-between}
.passed h2{color:#12805c}.removed h2{color:#b45309}.blocked h2{color:#c0362c}
table{width:100%;border-collapse:collapse}
td{border-top:1px solid #8884;padding:.3rem 0;overflow-wrap:anywhere}td+td{text-align:right;width:4rem}`;

export function renderReport(stats: Stats): string {
  const section = (category: string, title: string) => {
    const rows = stats.rows().filter((r) => r.category === category);
    const total = rows.reduce((sum, r) => sum + r.count, 0);
    const body = rows.length
      ? rows.map((r) => `<tr><td>${escape(r.name)}</td><td>${r.count}</td></tr>`).join("")
      : `<tr><td colspan="2">Nothing yet</td></tr>`;
    return `<section class="${category}"><h2>${title} <b>${total}</b></h2><table>${body}</table></section>`;
  };
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="5">
<title>ChartSafe: what left your app</title><style>${STYLE}</style></head><body><h1>What left your app</h1>
<p>Since ${escape(stats.startedAt.toISOString())}. Counts only: removed values are never stored.</p>
<main>${section("passed", "Passed to Flagsmith")}${section("removed", "Removed")}${section("blocked", "Blocked")}</main>
</body></html>`;
}

/** Served on a separate, local-only port so it is never exposed with the gateway. */
export function createReportServer(stats: Stats): Server {
  return createServer((req, res) => {
    if (req.url === "/stats.json") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(stats.rows()));
    } else if (req.url === "/" || req.url === "/chartsafe/report") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(renderReport(stats));
    } else {
      res.writeHead(404);
      res.end();
    }
  });
}
