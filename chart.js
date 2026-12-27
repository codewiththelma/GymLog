/*******************************************************
 *  SMALL LINE AND BAR CHARTS (plain SVG, so they work offline)
 *******************************************************/
import { fromKey, show } from "./dates.js";
const W = 340, H = 150, L = 4, R = 46, T = 10, B = 24;
const nice = (n) => (Math.abs(n) >= 1000 ? Math.round(n).toLocaleString("en-GB") : Number(n.toFixed(1)));

/* points: [{ x: "2026-12-24", y }]. line: a smoother line to draw instead of joining the points. band: [low, high] target */
export function drawLine({ label, points, line = null, band = null, unit = "" }) {
  const t = (p) => fromKey(p.x).getTime();
  const x0 = t(points[0]), x1 = t(points.at(-1)) || x0 + 1;
  const ys = [...points, ...(line || [])].map((p) => p.y).concat(band || []);
  let lo = Math.min(...ys), hi = Math.max(...ys);
  const pad = (hi - lo) * 0.12 || Math.max(Math.abs(hi) * 0.05, 1);
  lo = Math.max(lo - pad, 0); hi += pad;
  const X = (p) => (L + 4 + ((t(p) - x0) / (x1 - x0 || 1)) * (W - L - R - 8)).toFixed(1);
  const Y = (v) => (T + ((hi - v) / (hi - lo)) * (H - T - B)).toFixed(1);
  const path = (list) => "M" + list.map((p) => `${X(p)} ${Y(p.y)}`).join(" L");
  const mid = (lo + hi) / 2;
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${label} from ${nice(points[0].y)}${unit} on ${show(points[0].x)} to ${nice(points.at(-1).y)}${unit} on ${show(points.at(-1).x)}">
    ${[hi - pad / 2, mid, lo + pad / 2].map((v) => `<path class="grid" d="M${L} ${Y(v)}H${W - R}"/><text x="${W}" y="${Number(Y(v)) + 4}" text-anchor="end">${nice(v)}</text>`).join("")}
    ${band ? `<rect class="band" x="${L}" y="${Y(band[1])}" width="${W - L - R}" height="${Math.max(Y(band[0]) - Y(band[1]), 2)}"/>` : ""}
    <path class="ln" d="${path(line || points)}"/>
    ${points.length < 40 || line ? points.map((p) => `<circle class="${line ? "dot soft" : "dot"}" cx="${X(p)}" cy="${Y(p.y)}" r="${line ? 2.4 : 3.2}"/>`).join("") : ""}
    <text x="${L}" y="${H - 5}">${show(points[0].x)}</text><text x="${W - R}" y="${H - 5}" text-anchor="end">${show(points.at(-1).x)}</text></svg>`;
}

/* goal: a dashed line. each: a name under every bar. soft: a paler bar */
export function drawBars({ label, bars, unit = "", goal = 0, each = false }) {
  const max = Math.max(...bars.map((b) => b.y), goal ? goal * 1.1 : 1), step = (W - R) / bars.length;
  const gy = Number((H - B - (goal / max) * (H - T - B)).toFixed(1)), clash = goal && Math.abs(gy - T) < 14;
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}: ${bars.map((b) => `${b.x} ${nice(b.y)}`).join(", ")}">
    <path class="grid" d="M0 ${T}H${W - R}M0 ${H - B}H${W - R}"/>${clash ? "" : `<text x="${W}" y="${T + 4}" text-anchor="end">${nice(max)}${unit}</text>`}
    ${bars.map((b, i) => { const h = (b.y / max) * (H - T - B); return `<rect class="bar${b.soft ? " pale" : ""}" x="${(i * step + 3).toFixed(1)}" y="${(H - B - h).toFixed(1)}" width="${(step - 6).toFixed(1)}" height="${h.toFixed(1)}" rx="3"/>`; }).join("")}
    ${goal ? `<path class="goal" d="M0 ${gy}H${W - R}"/><text x="${W}" y="${gy + 4}" text-anchor="end">${nice(goal)}${unit}</text>` : ""}
    ${each ? bars.map((b, i) => `<text x="${((i + 0.5) * step).toFixed(1)}" y="${H - 5}" text-anchor="middle">${b.x}</text>`).join("")
      : `<text x="0" y="${H - 5}">${bars[0].x}</text><text x="${W - R}" y="${H - 5}" text-anchor="end">${bars.at(-1).x}</text>`}</svg>`;
}
