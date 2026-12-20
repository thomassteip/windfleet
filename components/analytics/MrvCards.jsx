"use client";

// The dashboard's EU MRV section: measured fuel per nautical mile around the
// year each ship was fitted, against comparable ships. Data comes from
// mrvFit() in lib/analytics.js (one row per ship with a full-year report the
// year before AND the year after fitting); these components only draw it.
//
// "Comparable ships" = every MRV ship of the same MRV ship type, measured ship
// by ship over the same two years (mrv_control). Not a matched twin, and
// nothing here is adjusted for speed, route or weather: the captions say so.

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
import { POP, techColor } from "@/lib/theme";

const GOOD = POP.slate;    // less fuel per mile
const BAD = POP.coral;     // more fuel per mile
const SPEED_FLAG = 0.08;   // average speed moved more than 8%

export const pct = (x, digits = 1) =>
  x === null || x === undefined ? "–" : `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(100 * x).toFixed(digits)}%`;

const SOURCE = (
  <a
    href="https://mrv.emsa.europa.eu/#public/emission-report"
    target="_blank"
    rel="noopener noreferrer"
    className="underline decoration-edge underline-offset-2 hover:text-fg"
  >
    EMSA THETIS-MRV
  </a>
);

export function chrome(theme) {
  const dark = theme === "dark";
  return {
    axis: { fontFamily: "IBM Plex Mono, monospace", fontSize: 11, fill: dark ? "#7d8aa3" : "#5d6b82" },
    grid: dark ? "#16243a" : "#e6eaf1",
    context: dark ? "#3a4a63" : "#cdd4df",
    band: dark ? "#7d8aa3" : "#9aa5b8",
    ref: dark ? "#7d8aa3" : "#5d6b82",
  };
}

function FitTip({ active, payload, label }) {
  if (!active || !payload || !payload.length) return null;
  const r = payload[0].payload;
  const row = (name, v, color, dash) => (
    <div className="flex items-center gap-2">
      <span
        className="inline-block h-0.5 w-3"
        style={dash ? { borderTop: `2px dotted ${color}` } : { background: color, height: 3 }}
      />
      <span className="text-fg/90">{name}</span>
      <span className="ml-auto pl-3 tabular-nums text-fg">{v === null ? "–" : v.toFixed(1)}</span>
    </div>
  );
  return (
    <div className="rounded-lg border border-edge bg-ink/95 px-3 py-2 font-mono text-xs shadow-xl">
      <div className="mb-1 text-muted">{label}</div>
      {row("Wind ships, median", r.median, GOOD)}
      {row("Comparable ships", r.control, "#9aa5b8", true)}
      <div className="mt-1 text-muted">
        {r.n} ship{r.n === 1 ? "" : "s"} with data · 100 = year before fitting
      </div>
    </div>
  );
}

// View 1: every ship's fuel per mile indexed to its last full year before
// fitting, lined up on its own fitting year, with the median and the band of
// comparable ships.
export function MrvFitCard({ data, theme, hover }) {
  const c = chrome(theme);
  const { series, ships, medianNet, medianOwn, medianControl, improved, nJudged, n } = data;
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-end gap-x-6 gap-y-2">
        <div>
          <div className="font-mono text-3xl tabular-nums text-fg">{pct(medianNet)}</div>
          <div className="text-[11px] text-muted">fuel per mile vs comparable ships, median</div>
        </div>
        <div className="font-mono text-[11px] leading-5 text-muted">
          <div>
            wind ships <span className="text-fg">{pct(medianOwn)}</span> · comparable{" "}
            <span className="text-fg">{pct(medianControl)}</span>
          </div>
          <div>
            <span className="text-fg">{improved}</span> of {nJudged} improved more than comparable ships
          </div>
        </div>
      </div>

      <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-[3px] w-4 rounded" style={{ background: GOOD }} />
          Wind ships, median
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-4 rounded-sm opacity-40" style={{ background: c.band }} />
          Comparable ships, middle half
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-4" style={{ borderTop: `2px dotted ${c.band}` }} />
          Comparable ships, median
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-[2px] w-4" style={{ background: c.context }} />
          One ship each
        </span>
      </div>

      <ResponsiveContainer width="100%" height={260}>
        <ComposedChart data={series} margin={{ left: 0, right: 8, top: 4 }}>
          <CartesianGrid stroke={c.grid} vertical={false} />
          <XAxis dataKey="label" label={{ value: "years from fitting", position: "insideBottom", offset: 0, style: c.axis }} height={44} tick={c.axis} tickLine={false} axisLine={{ stroke: c.grid }} interval={0} />
          <YAxis tick={c.axis} tickLine={false} axisLine={false} width={34} domain={[60, 130]} ticks={[60, 70, 80, 90, 100, 110, 120, 130]} allowDataOverflow />
          <Tooltip content={<FitTip />} cursor={{ stroke: c.grid }} />
          <Area dataKey="band" stroke="none" fill={c.band} fillOpacity={0.22} isAnimationActive={false} connectNulls />
          <ReferenceLine y={100} stroke={c.ref} strokeDasharray="6 4" strokeWidth={1.5} />
          {ships.map((s) => {
            const on = hover === s.v.id;
            return (
              <Line
                key={s.v.id}
                dataKey={`s${s.v.id}`}
                stroke={on ? techColor(s.v.technology) : c.context}
                strokeWidth={on ? 2.5 : 1.2}
                dot={false}
                activeDot={false}
                connectNulls
                isAnimationActive={false}
              />
            );
          })}
          <Line dataKey="control" stroke={c.band} strokeWidth={1.5} strokeDasharray="2 3" dot={false} activeDot={false} connectNulls isAnimationActive={false} />
          <Line
            dataKey="median"
            stroke={GOOD}
            strokeWidth={3}
            dot={{ r: 3.5, fill: GOOD, strokeWidth: 0 }}
            activeDot={{ r: 5 }}
            connectNulls
            isAnimationActive={false}
          />
        </ComposedChart>
      </ResponsiveContainer>

      <p className="mt-2 text-[11px] leading-relaxed text-muted">
        Fuel burned per nautical mile, each ship set to 100 in its last full year before fitting, for the {n}{" "}
        ships with a full-year EU MRV report the year before and the year after. The fitting year is shown but not
        judged: the system was on board for part of it at most. Comparable ships are every MRV ship of the same
        type, measured ship by ship over the same years. EU/EEA voyages only; nothing is adjusted for speed,
        route or weather. Source: {SOURCE}.
      </p>
    </div>
  );
}

// View 2: one row per ship. A bar for its own change in fuel per mile, a tick
// for what comparable ships did, and the difference. Dot and line: hollow =
// year before fitting (always the centre, every ship indexed to it), filled =
// year after; Sorted by that difference.
export function MrvShipsCard({ data, hover, onHover, onSelect }) {
  const { ships } = data;
  const SCALE = 0.3; // ±30% fills the half-track; larger changes are capped
  const x = (f) => 50 + (Math.max(-SCALE, Math.min(SCALE, f)) / SCALE) * 50;
  return (
    <div>
      <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2 w-2 rounded-full border-[1.5px] border-muted" />
          Year before fitting
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2 w-2 rounded-full" style={{ background: GOOD }} />
          Year after: less fuel per mile
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2 w-2 rounded-full" style={{ background: BAD }} />
          more
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-3 w-[2px] bg-fg" />
          Comparable ships
        </span>
      </div>
      <ul className="space-y-0.5" onMouseLeave={() => onHover(null)}>
        {ships.map((s) => {
          const slower = s.knotsBefore && s.knotsAfter ? s.knotsAfter / s.knotsBefore - 1 : null;
          const flag = slower !== null && Math.abs(slower) > SPEED_FLAG;
          const left = Math.min(x(s.own), 50);
          const width = Math.abs(x(s.own) - 50);
          const tip =
            `${s.v.name}: ${s.before.toFixed(1)} → ${s.after.toFixed(1)} kg/nm (${pct(s.own)}). ` +
            (s.control !== null
              ? `Comparable ${s.mrvType.toLowerCase()}s: ${pct(s.control)} (${s.nControl} ships). `
              : "No comparable-ship figure for this MRV type. ") +
            (s.knotsBefore && s.knotsAfter
              ? `Average speed ${s.knotsBefore.toFixed(1)} → ${s.knotsAfter.toFixed(1)} kn.`
              : "");
          return (
            <li key={s.v.id}>
              <button
                type="button"
                title={tip}
                onMouseEnter={() => onHover(s.v.id)}
                onFocus={() => onHover(s.v.id)}
                onClick={() => onSelect && onSelect(s.v)}
                className={`block w-full rounded-md px-1.5 py-1 text-left transition ${
                  hover === s.v.id ? "bg-edge/40" : "hover:bg-edge/30"
                }`}
              >
                <span className="flex items-baseline gap-2">
                  <span className="h-2 w-2 shrink-0 self-center rounded-full" style={{ background: techColor(s.v.technology) }} />
                  <span className="min-w-0 truncate text-[12px] text-fg">{s.v.name}</span>
                  {flag && (
                    <span className="shrink-0 text-[10px] text-muted">
                      {slower < 0 ? "slower" : "faster"} {Math.abs(100 * slower).toFixed(0)}%
                    </span>
                  )}
                  <span className="ml-auto shrink-0 font-mono text-[12px] tabular-nums text-fg">{pct(s.net ?? s.own)}</span>
                </span>
                <span className="relative mt-1 block h-3.5">
                  <span className="absolute inset-y-0 left-1/2 w-px bg-edge" />
                  <span
                    className="absolute top-1/2 h-[2px] -translate-y-1/2"
                    style={{ left: `${left}%`, width: `${width}%`, background: s.own < 0 ? GOOD : BAD }}
                  />
                  {s.control !== null && (
                    <span className="absolute inset-y-0 w-[2px] bg-fg" style={{ left: `calc(${x(s.control)}% - 1px)` }} />
                  )}
                  <span
                    className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[1.5px] border-muted bg-panel"
                    style={{ left: "50%" }}
                  />
                  <span
                    className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-panel"
                    style={{ left: `${x(s.own)}%`, background: s.own < 0 ? GOOD : BAD }}
                  />
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="mt-1 flex justify-between px-1.5 font-mono text-[10px] text-muted">
        <span>−30%</span>
        <span>0</span>
        <span>+30%</span>
      </div>
      <p className="mt-2 text-[11px] leading-relaxed text-muted">
        Each ship's fuel per nautical mile, from the year before fitting (hollow dot) to the year after (filled dot);
        what comparable ships of its MRV type did over the same years (tick); and the difference between the two
        (the figure on the right). A ship that
        sailed more slowly burns less per mile without any wind: those whose average speed moved by more than 8% are
        flagged. Click a ship to open it. Source: {SOURCE}.
      </p>
    </div>
  );
}
