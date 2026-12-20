"use client";

// The vessel card's EU MRV chart and summary: one ship's fuel per nautical
// mile year by year, against what comparable ships did from the same starting
// point (the year before fitting), plus its before/after and its place among
// ships carrying a similar load. The before/after comes from lib/mrvFit.js,
// the same function the dashboard uses, so the card and the dashboard always
// agree about a ship. Raw reported figures: nothing is adjusted for speed,
// route or weather, and the text says so.

import {
  ResponsiveContainer,
  ComposedChart,
  Line,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from "recharts";
import { useTheme } from "@/components/ThemeProvider";
import { chrome, pct } from "@/components/analytics/MrvCards";

const UNIT = { mass: "tonne-mile", volume: "m³-mile", dwt: "dwt-mile" };

function Tip({ active, payload }) {
  if (!active || !payload || !payload.length) return null;
  const r = payload[0].payload;
  return (
    <div className="rounded-md border border-edge bg-panel px-2.5 py-1.5 text-[11px] shadow-lg">
      <div className="mb-0.5 font-mono text-fg">{r.year}</div>
      <div className="flex justify-between gap-3">
        <span className="text-muted">This ship</span>
        <span className="font-mono tabular-nums text-fg">{r.own.toFixed(1)} kg/nm</span>
      </div>
      {r.ctl !== null && (
        <div className="flex justify-between gap-3">
          <span className="text-muted">Comparable, same start</span>
          <span className="font-mono tabular-nums text-fg">{r.ctl.toFixed(1)}</span>
        </div>
      )}
    </div>
  );
}

export function MrvShipChart({ years, fit, fitted, color }) {
  const { theme } = useTheme();
  const c = chrome(theme);
  const rows = years
    .filter((y) => !y.partial && y.fuelPerNm > 0)
    .map((y) => {
      const k = fit ? fit.ctl(y.year) : null;
      const b = fit ? fit.base.fuelPerNm : null;
      return {
        year: y.year,
        own: y.fuelPerNm,
        ctl: k ? b * k.median : null,
        band: k ? [b * k.p25, b * k.p75] : null,
      };
    })
    .sort((a, b) => a.year - b.year);
  if (rows.length < 2) return null;
  const hasCtl = rows.some((r) => r.ctl !== null);
  const vals = rows.flatMap((r) => [r.own, ...(r.band || [])]);
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  // Round ticks (60 80 100 120, not 67 87 107): pick a 1/2/5 step for ~4 of them.
  const pad = Math.max(1, (hi - lo) * 0.15);
  const raw = (hi - lo + 2 * pad) / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((k) => k >= raw);
  const y0 = Math.max(0, Math.floor((lo - pad) / step) * step);
  const y1 = Math.ceil((hi + pad) / step) * step;
  const ticks = [];
  for (let t = y0; t <= y1 + 1e-9; t += step) ticks.push(Math.round(t * 10) / 10);

  return (
    <div>
      <div className="mb-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-muted">
        <span className="flex items-center gap-1">
          <span className="inline-block h-0.5 w-3" style={{ background: color }} />
          This ship, kg/nm
        </span>
        {hasCtl && (
          <>
            <span className="flex items-center gap-1">
              <span className="inline-block h-0.5 w-3 border-t border-dotted" style={{ borderColor: c.ref }} />
              Comparable ships, same start
            </span>
            <span className="flex items-center gap-1">
              <span className="inline-block h-2 w-3 rounded-sm opacity-30" style={{ background: c.band }} />
              their middle half
            </span>
          </>
        )}
      </div>
      <div className="h-[130px]">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={rows} margin={{ top: 12, right: 8, bottom: 0, left: -8 }}>
            <CartesianGrid stroke={c.grid} vertical={false} />
            <XAxis
              dataKey="year"
              type="number"
              domain={["dataMin", "dataMax"]}
              ticks={rows.map((r) => r.year)}
              tickFormatter={(y) => `'${String(y).slice(2)}`}
              tick={{ ...c.axis, fontSize: 10 }}
              axisLine={false}
              tickLine={false}
              padding={{ left: 6, right: 6 }}
            />
            <YAxis
              domain={[y0, y1]}
              ticks={ticks}
              tick={{ ...c.axis, fontSize: 10 }}
              axisLine={false}
              tickLine={false}
              width={40}
            />
            {fitted && rows.some((r) => r.year === fitted) && (
              <ReferenceLine
                x={fitted}
                stroke={color}
                strokeDasharray="3 3"
                label={{ value: "fitted", position: "top", fill: c.axis.fill, fontSize: 10, fontFamily: "IBM Plex Sans, sans-serif" }}
              />
            )}
            {hasCtl && (
              <Area dataKey="band" stroke="none" fill={c.band} fillOpacity={0.22} isAnimationActive={false} connectNulls={false} />
            )}
            {hasCtl && (
              <Line dataKey="ctl" stroke={c.ref} strokeWidth={1.5} strokeDasharray="2 3" dot={false} isAnimationActive={false} />
            )}
            <Line
              dataKey="own"
              stroke={color}
              strokeWidth={2}
              dot={{ r: 3, fill: color, stroke: "none" }}
              activeDot={{ r: 4 }}
              isAnimationActive={false}
            />
            <Tooltip content={<Tip />} cursor={{ stroke: c.grid }} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

// The two sentences under the chart: before/after against comparable ships
// (with speed, which explains a lot), and the latest peer percentile.
export function MrvShipSummary({ years, fit, fitted, peers }) {
  const lines = [];
  if (fit && fit.after) {
    const ctlTxt =
      fit.control !== null
        ? ` Comparable ${fit.mrvType.toLowerCase()}s: ${pct(fit.control)} (${fit.nControl} ships).`
        : " No comparable-ship figure for its MRV type.";
    lines.push(
      <p key="fit">
        <span className="text-fg">
          {fit.F - 1} → {fit.F + 1}:{" "}
          <span className="font-mono tabular-nums">
            {fit.base.fuelPerNm.toFixed(1)} → {fit.after.fuelPerNm.toFixed(1)} kg/nm ({pct(fit.own)})
          </span>
        </span>
        .{ctlTxt}
        {fit.net !== null && (
          <>
            {" "}Net of that: <span className="font-mono tabular-nums text-fg">{pct(fit.net)}</span>.
          </>
        )}
        {fit.knotsBefore && fit.knotsAfter && (
          <>
            {" "}Average speed{" "}
            <span className="font-mono tabular-nums">
              {fit.knotsBefore.toFixed(1)} → {fit.knotsAfter.toFixed(1)} kn
            </span>
            {fit.speedFlag && (
              <span className="text-fg">
                {" "}({fit.speedChange < 0 ? "slower" : "faster"} by {Math.abs(100 * fit.speedChange).toFixed(0)}%, which
                alone changes fuel per mile)
              </span>
            )}
            .
          </>
        )}
      </p>,
    );
  } else if (fit) {
    lines.push(
      <p key="fit">
        Before/after waits for the first full year after fitting ({fit.F + 1}) to be reported.
      </p>,
    );
  } else if (fitted) {
    const full = years.filter((y) => !y.partial).map((y) => y.year);
    if (full.length && Math.min(...full) >= fitted)
      lines.push(
        <p key="fit">No full-year report from before fitting ({fitted}), so no before/after.</p>,
      );
  }

  const latest = Object.keys(peers || {})
    .map(Number)
    .sort((a, b) => b - a)[0];
  const p = latest ? peers[latest] : null;
  if (p) {
    lines.push(
      <p key="peer">
        In {p.reporting_year},{" "}
        <span className="font-mono tabular-nums text-fg">{Math.round(p.percentile)}%</span> of {p.n_peers}{" "}
        {String(p.ship_type).toLowerCase()}s carrying a similar load (±{Math.round(100 * p.band)}%) used less fuel per{" "}
        {UNIT[p.metric] || "unit of transport work"}. Load here is cargo actually carried, so ships with light,
        bulky cargo look worse than they are.
      </p>,
    );
  }
  if (!lines.length) return null;
  return <div className="mt-2 space-y-1.5 text-[11px] leading-snug text-muted">{lines}</div>;
}
