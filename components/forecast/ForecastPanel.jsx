"use client";

import { useId, useMemo, useState } from "react";
import {
  ResponsiveContainer,
  ComposedChart,
  Area,
  Line,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from "recharts";
import { useTheme } from "@/components/ThemeProvider";
import PanelBar, { PANEL_ICON_BTN } from "@/components/PanelBar";
import { buildForecast, shipBucket } from "@/lib/analytics";
import { FALLBACK_VESSELS, PIPELINE } from "@/lib/data";
import { hasTech } from "@/lib/systems";
import { OUTLOOKS } from "@/lib/outlooks";
import { niceTicks } from "@/lib/chart";
import { techColor, SHIP_COLORS, POP } from "@/lib/theme";

// The Forecast panel: the recorded fleet plus the installations that have been
// publicly announced, each placed in the year it is due. No growth rate: every
// future vessel on these charts comes from a published order, plan or owner's
// target, with a source, listed underneath.
// The fleet is the same live array as the globe (THE RULE in CLAUDE.md); the
// announcements come from the workbook's Pipeline sheet via lib/data.js, and
// never count toward the fleet anywhere else.
//
// Firm orders are drawn solid, Planned ones hatched, everywhere on the page,
// so the weaker half of the order book never looks as solid as the stronger.

const fmt = (n) => Math.round(n).toLocaleString("en-GB");
const plural = (n, one, many = `${one}s`) => `${fmt(n)} ${n === 1 ? one : many}`;

// Which announcements and which recorded vessels a breakdown row stands for.
// Ship types use the dashboard's own buckets (shipBucket), so "Other" means
// the same thing here as on the analytics charts.
const techOf = (p) => p.technology || "Not stated";
const shipOf = (p) => (p.type ? shipBucket(p.type) : "Other");
const groupColor = (dim, key) => (dim === "ship" ? SHIP_COLORS[key] || POP.grey : techColor(key));

// CSS hatching for the HTML bars, matching the SVG pattern on the charts.
const hatch = (color) => ({
  backgroundImage: `repeating-linear-gradient(135deg, ${color} 0 2px, transparent 2px 5px), linear-gradient(${color}26, ${color}26)`,
});

function Caption({ children, className = "" }) {
  return (
    <h3 className={`mb-2 text-[11px] font-medium uppercase tracking-wider text-muted/80 ${className}`}>
      {children}
    </h3>
  );
}

function Kpi({ value, label, sub }) {
  return (
    <div className="rounded-xl border border-edge/50 bg-panel/50 px-4 py-3">
      <div className="font-mono text-2xl font-semibold leading-none tabular-nums text-fg">{value}</div>
      <div className="mt-1.5 text-[10px] uppercase tracking-[0.12em] text-muted">{label}</div>
      {sub && <div className="mt-1 text-[11px] text-muted">{sub}</div>}
    </div>
  );
}

function TipRow({ name, value, muted = false }) {
  if (value == null) return null;
  return (
    <div className={`flex justify-between gap-4 ${muted ? "text-muted" : ""}`}>
      <span className={muted ? "" : "text-fg/80"}>{name}</span>
      <span className={`tabular-nums ${muted ? "" : "text-fg"}`}>{fmt(value)}</span>
    </div>
  );
}

function Tip({ active, payload, label, children }) {
  if (!active || !payload || !payload.length) return null;
  return (
    <div className="rounded-lg border border-edge bg-ink/95 px-3 py-2 font-mono text-xs shadow-xl">
      <div className="mb-1 text-muted">{label}</div>
      {children(payload[0].payload)}
    </div>
  );
}

function Tag({ children, tone = "muted" }) {
  const cls =
    tone === "accent"
      ? "border-accent/60 text-fg"
      : tone === "warn"
        ? "border-amber-500/60 text-amber-600 dark:text-amber-400"
        : "border-edge/70 text-muted";
  return <span className={`rounded border px-1.5 py-px font-mono text-[10px] uppercase tracking-wide ${cls}`}>{children}</span>;
}

function Toggle({ options, value, onChange, label }) {
  return (
    <div className="flex gap-1" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          aria-pressed={value === o.value}
          className={`rounded-md border px-2 py-0.5 font-mono text-[11px] transition ${
            value === o.value ? "border-accent bg-accent/15 text-fg" : "border-edge/70 text-muted hover:text-fg"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

// SVG hatch for Recharts fills: url(#id). useId() gives ":r1:", which isn't
// a valid fragment inside url(), hence the clean-up.
function HatchDef({ id, color }) {
  return (
    <pattern id={id} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="5" height="5" fill={color} fillOpacity={0.15} />
      <line x1="0" y1="0" x2="0" y2="5" stroke={color} strokeWidth="2" strokeOpacity={0.75} />
    </pattern>
  );
}

// The order book by technology or ship type. One row per group, firm solid
// and planned hatched in the group's colour; a row is a button that focuses
// the whole page on that group.
function OrderBook({ F, dim, metric, focus, onPick }) {
  const groups = dim === "ship" ? F.byShip : F.byTech;
  const val = (g, k) => (metric === "units" ? g[`${k}Units`] : g[k]);
  const max = Math.max(1, ...groups.map((g) => val(g, "firm") + val(g, "planned")));
  const missing = metric === "units" ? groups.reduce((s, g) => s + g.unitsMissing, 0) : 0;
  const other = dim === "ship" && groups.find((g) => g.key === "Other");
  return (
    <div>
      <div className="space-y-1">
        {groups.map((g) => {
          const firm = val(g, "firm");
          const planned = val(g, "planned");
          const color = groupColor(dim, g.key);
          const on = focus && focus.dim === dim && focus.key === g.key;
          const faded = focus && focus.dim === dim && !on;
          return (
            <button
              key={g.key}
              onClick={() => onPick(on ? null : { dim, key: g.key })}
              aria-pressed={on}
              title={on ? "Show everything again" : `Show only ${g.key}`}
              className={`flex w-full items-center gap-3 rounded-md px-1.5 py-1 text-left transition hover:bg-edge/30 ${on ? "bg-edge/40" : ""}`}
              style={{ opacity: faded ? 0.4 : 1 }}
            >
              <span className={`w-[5.5rem] shrink-0 truncate text-[11px] ${on ? "text-fg" : "text-muted"}`}>{g.key}</span>
              <span className="flex h-4 min-w-0 flex-1 gap-[2px]">
                {firm > 0 && <span className="rounded-sm" style={{ width: `${(firm / max) * 100}%`, background: color }} />}
                {planned > 0 && <span className="rounded-sm" style={{ width: `${(planned / max) * 100}%`, ...hatch(color) }} />}
              </span>
              <span className="w-[4.75rem] shrink-0 whitespace-nowrap text-right font-mono text-[11px] tabular-nums text-fg">
                {fmt(firm)}
                {planned > 0 && <span className="text-muted"> + {fmt(planned)}</span>}
                {metric === "units" && g.unitsMissing > 0 && <span className="text-muted"> +?</span>}
              </span>
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-[11px] leading-relaxed text-muted">
        Firm orders solid, planned hatched{metric === "units" ? ", in wind units (rotors, sails, wings)" : ", in vessels"}. Dated
        and undated announcements both count here. Click a row to show only that kind on the whole page.
        {missing > 0 && (
          <>
            {" "}
            <span className="font-mono text-fg">+?</span> marks groups with ships whose unit count isn't published (
            {plural(missing, "vessel")} in all); those are left out of the unit totals, not guessed.
          </>
        )}
        {other && <> “Other” here is {other.types.join(", ")}.</>}
      </p>
    </div>
  );
}

export default function ForecastPanel({ vessels, wide = false, onClose, onExpand, onCollapse }) {
  const { theme } = useTheme();
  const pipeline = PIPELINE;
  const [dim, setDim] = useState("tech");
  const [metric, setMetric] = useState("vessels");
  const [focus, setFocus] = useState(null); // { dim: "tech" | "ship", key }
  const [conf, setConf] = useState("all"); // list filter: all | Firm | Planned
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");

  const fleet = vessels || FALLBACK_VESSELS;
  const F = useMemo(() => buildForecast(fleet, pipeline), [fleet, pipeline]);

  // Focused on one technology or ship type: the charts and numbers show that
  // slice of the recorded fleet plus that slice of the order book, built by
  // the same buildForecast. A slice with no recorded vessels ("Not stated")
  // is stacked on the whole recorded fleet instead, and the banner says so.
  const view = useMemo(() => {
    if (!F || !focus) return { V: F, sliced: false };
    const pick = focus.dim === "ship" ? shipOf : techOf;
    const orders = pipeline.filter((p) => pick(p) === focus.key);
    // hasTech: a ship with two wind systems belongs to both technologies.
    const inFocus = focus.dim === "ship" ? (v) => shipOf(v) === focus.key : (v) => hasTech(v, focus.key);
    const V = buildForecast(fleet.filter(inFocus), orders);
    return V ? { V, sliced: true } : { V: buildForecast(fleet, orders) || F, sliced: false };
  }, [F, focus, fleet, pipeline]);
  const V = view.V;

  const ink = theme === "dark" ? "#c9d2e0" : "#33415a";
  const accent = theme === "dark" ? "#34BBE6" : "#1F86C4";
  const AXIS = { fontFamily: "IBM Plex Mono, monospace", fontSize: 10, fill: theme === "dark" ? "#7d8aa3" : "#5d6b82" };
  const GRID = theme === "dark" ? "#16243a" : "#e6eaf1";

  const model = useMemo(() => {
    if (!V) return null;
    const from = Math.max(V.rows[0].year, V.thisYear - 8);
    const rows = V.rows.filter((r) => r.year >= from);
    // Bands stacked on today's fleet: firm orders, then planned on top.
    const cum = rows.map((r) => ({
      ...r,
      firmBand: r.cumFirm != null ? [V.fleetNow, r.cumFirm] : null,
      plannedBand: r.cumAll != null ? [r.cumFirm, r.cumAll] : null,
    }));
    return { cum, rows };
  }, [V]);

  // Outlooks are about the whole fleet, so they always use the unfocused F.
  const outlookRows = useMemo(() => {
    if (!F) return [];
    // Our figure is "recorded + announced and dated by then". For devices,
    // only rows that state their unit count can add to it.
    return OUTLOOKS.map((o) => {
      if (o.metric === "vessels") {
        return { ...o, firm: F.fleetAt(o.year, { includePlanned: false }), all: F.fleetAt(o.year) };
      }
      const dated = F.announcements.filter((a) => a.year && a.year <= o.year);
      const devices = F.devicesNow + dated.reduce((s, a) => s + (a.units || 0), 0);
      return { ...o, devices, devicesPartial: dated.some((a) => a.units == null) };
    });
  }, [F]);

  if (!F || !model) {
    return (
      <div className="h-full w-full bg-ink p-5 text-sm text-muted">
        <PanelBar onClose={onClose} closeLabel="Close forecast" />
        No installation record to forecast from yet.
      </div>
    );
  }

  const cumTicks = niceTicks(Math.max(...model.cum.map((r) => Math.max(r.cumRecorded || 0, r.cumAll || 0))), 4);
  const annTicks = niceTicks(Math.max(...model.rows.map((r) => (r.recorded || 0) + (r.firm || 0) + (r.planned || 0))), 4);
  const chartH = wide ? 280 : 200;
  const hatchId = `wf-hatch-${uid}`;

  // Totals of the (focused) order book, dated or not.
  const firmAll = V.byTech.reduce((s, g) => s + g.firm, 0);
  const plannedAll = V.byTech.reduce((s, g) => s + g.planned, 0);
  const plannedUndated = V.announcements.filter((a) => !a.year && a.confidence !== "Firm").reduce((s, a) => s + a.vessels, 0);
  const fleetEnd = V.fleetAt(V.lastYear);

  // How much of the current year is left, for "due this year" below.
  const now = new Date();
  const weeksLeft = Math.max(0, Math.ceil((new Date(F.thisYear, 11, 31) - now) / (7 * 864e5)));

  // The list: focus (technology / ship type) and confidence, grouped by year.
  const pickFocus = focus ? (focus.dim === "ship" ? shipOf : techOf) : null;
  const listed = F.announcements.filter(
    (a) => (!pickFocus || pickFocus(a) === focus.key) && (conf === "all" || (conf === "Firm") === (a.confidence === "Firm"))
  );
  const byYear = [];
  for (const a of listed) {
    const last = byYear[byYear.length - 1];
    if (last && last.year === a.year) last.items.push(a);
    else byYear.push({ year: a.year, items: [a] });
  }
  const unchecked = V.announcements.filter((a) => a.verify).length;
  const { installed, cancelled } = V.outcomes;

  const announcementRow = (a) => (
    <li key={a.id} className="border-t border-edge/40 py-2.5 first:border-t-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="flex items-baseline gap-2 text-xs font-medium text-fg">
          <span
            aria-hidden="true"
            className="inline-block h-2.5 w-2.5 shrink-0 translate-y-px rounded-sm"
            style={a.confidence === "Firm" ? { background: accent } : hatch(accent)}
          />
          {a.project}
        </span>
        <span className="font-mono text-[11px] tabular-nums text-muted">
          {plural(a.vessels, "vessel")}
          {a.units != null ? ` · ${plural(a.units, "unit")}` : " · units not stated"}
        </span>
      </div>
      <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 pl-[18px] text-[11px] text-muted">
        {[
          <span key="t" className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-full" style={{ background: techColor(a.technology) }} />
            {a.technology || "technology not stated"}
          </span>,
          a.oem && a.oem !== "na" && <span key="o">{a.oem}</span>,
          a.shipowner && <span key="s">{a.shipowner}</span>,
          a.type && <span key="y">{a.type.toLowerCase()}</span>,
          a.installType && <span key="i">{a.installType.toLowerCase()}</span>,
          a.expectedTiming && <span key="d">due {a.expectedTiming}</span>,
        ]
          .filter(Boolean)
          .flatMap((el, i) => (i ? [<span key={`sep${i}`} aria-hidden="true">·</span>, el] : [el]))}
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-1.5 pl-[18px]">
        <Tag tone={a.confidence === "Firm" ? "accent" : "muted"}>{a.confidence === "Firm" ? "firm order" : "planned"}</Tag>
        {a.late && <Tag tone="warn">late: due {a.due}</Tag>}
        {a.verify && <Tag>unconfirmed</Tag>}
        {a.sourceUrl ? (
          <a
            href={a.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[11px] text-muted underline decoration-dotted underline-offset-2 hover:text-accent"
          >
            {a.source || "source"}
            {a.announced && `, ${a.announced}`}
          </a>
        ) : (
          a.source && <span className="text-[11px] text-muted">{a.source}</span>
        )}
      </div>
    </li>
  );

  return (
    <div className="scroll-thin h-full w-full overflow-y-auto bg-ink">
      <div className={wide ? "mx-auto max-w-6xl px-6 py-8" : "px-4 py-5"}>
        <PanelBar
          onClose={onClose}
          closeLabel="Close forecast"
          actions={
            wide
              ? onCollapse && (
                  <button onClick={onCollapse} aria-label="Collapse forecast to side panel" title="Back to side panel" className={PANEL_ICON_BTN}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M9 3H3v6M21 15v6h-6M3 3l7 7M21 21l-7-7" />
                    </svg>
                  </button>
                )
              : onExpand && (
                  <button onClick={onExpand} aria-label="Expand forecast to full screen" title="Expand to full width" className={PANEL_ICON_BTN}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
                    </svg>
                  </button>
                )
          }
        />

        <h1 className={`font-mono font-medium lowercase tracking-tight text-fg ${wide ? "text-2xl" : "text-xl"}`}>fleet forecast</h1>
        <p className={`mt-1 text-muted ${wide ? "text-sm" : "text-xs"}`}>
          What announced orders, plans and owners&apos; own targets add to the fleet. Everything here has been made public
          and has a source: no growth assumptions of ours.
        </p>

        {focus && (
          <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-accent/50 bg-accent/10 px-3 py-2 text-xs text-fg">
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ background: groupColor(focus.dim, focus.key) }} />
              Showing <span className="font-medium">{focus.key}</span> only
            </span>
            <span className="text-muted">
              {view.sliced
                ? "recorded fleet and announcements of that kind; outlooks stay whole-fleet"
                : "announcements of that kind, on top of the whole recorded fleet (none recorded under this heading)"}
            </span>
            <button onClick={() => setFocus(null)} className="ml-auto rounded border border-edge/70 px-2 py-0.5 text-[11px] text-muted hover:text-fg">
              Show all
            </button>
          </div>
        )}

        {/* Headline numbers */}
        <div className={`mt-5 grid gap-3 ${wide ? "grid-cols-2 lg:grid-cols-4" : "grid-cols-2"}`}>
          <Kpi value={fmt(V.fleetNow)} label="vessels today" sub={`${fmt(V.recordedThisYear)} fitted in ${V.thisYear} so far`} />
          <Kpi value={fmt(firmAll)} label="on firm order" sub={plannedAll > 0 ? `+${fmt(plannedAll)} planned or targeted, no contract per ship` : "none only planned"} />
          <Kpi value={fmt(fleetEnd)} label={`by ${V.lastYear}, if all delivered`} sub="dated firm + planned" />
          <Kpi value={fmt(V.undatedVessels)} label="announced, no date" sub="listed, not charted" />
        </div>

        <div className={`mt-6 grid gap-6 ${wide ? "lg:grid-cols-2" : ""}`}>
          {/* Cumulative fleet */}
          <section className="rounded-2xl border border-edge/60 bg-panel/60 p-4">
            <Caption>Fleet size · vessels in service</Caption>
            <ResponsiveContainer width="100%" height={chartH}>
              <ComposedChart data={model.cum} margin={{ top: 6, right: 8, bottom: 0, left: -12 }}>
                <defs>
                  <HatchDef id={`${hatchId}-c`} color={accent} />
                </defs>
                <CartesianGrid stroke={GRID} vertical={false} />
                <XAxis dataKey="year" tick={AXIS} tickLine={false} axisLine={false} tickFormatter={(y) => `'${String(y).slice(2)}`} interval="preserveStartEnd" minTickGap={6} />
                <YAxis tick={AXIS} tickLine={false} axisLine={false} ticks={cumTicks} domain={[0, cumTicks[cumTicks.length - 1]]} tickFormatter={(v) => v.toLocaleString("en-GB")} width={48} />
                <Tooltip
                  cursor={{ stroke: GRID }}
                  content={(p) => (
                    <Tip {...p}>
                      {(r) => (
                        <>
                          <TipRow name={r.year === V.thisYear ? "Recorded so far" : "Recorded"} value={r.cumRecorded} />
                          <TipRow name="+ firm orders" value={r.cumFirm} />
                          <TipRow name="+ planned" value={r.cumAll} muted />
                        </>
                      )}
                    </Tip>
                  )}
                />
                <Area dataKey="firmBand" stroke="none" fill={accent} fillOpacity={0.22} isAnimationActive={false} />
                <Area dataKey="plannedBand" stroke="none" fill={`url(#${hatchId}-c)`} isAnimationActive={false} />
                <Line dataKey="cumFirm" stroke={accent} strokeWidth={2} strokeDasharray="5 4" dot={false} isAnimationActive={false} />
                <Line dataKey="cumRecorded" stroke={ink} strokeWidth={2} dot={{ r: 2, fill: ink }} isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
            <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted">
              <span className="flex items-center gap-1.5">
                <span className="h-0.5 w-4" style={{ background: ink }} /> recorded
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-4 rounded-sm border-t-2 border-dashed" style={{ borderColor: accent, background: `${accent}38` }} /> + firm orders
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-4 rounded-sm" style={hatch(accent)} /> + planned
              </span>
            </p>
          </section>

          {/* Installations per year */}
          <section className="rounded-2xl border border-edge/60 bg-panel/60 p-4">
            <Caption>Installations per year · vessels</Caption>
            <ResponsiveContainer width="100%" height={chartH}>
              <ComposedChart data={model.rows} margin={{ top: 6, right: 8, bottom: 0, left: -12 }}>
                <defs>
                  <HatchDef id={`${hatchId}-a`} color={accent} />
                </defs>
                <CartesianGrid stroke={GRID} vertical={false} />
                <XAxis dataKey="year" tick={AXIS} tickLine={false} axisLine={false} tickFormatter={(y) => `'${String(y).slice(2)}`} interval="preserveStartEnd" minTickGap={6} />
                <YAxis tick={AXIS} tickLine={false} axisLine={false} ticks={annTicks} domain={[0, annTicks[annTicks.length - 1]]} tickFormatter={(v) => v.toLocaleString("en-GB")} width={48} />
                <Tooltip
                  cursor={{ fill: theme === "dark" ? "#ffffff08" : "#00000008" }}
                  content={(p) => (
                    <Tip {...p}>
                      {(r) => (
                        <>
                          <TipRow name={r.year === V.thisYear ? "Recorded so far" : "Recorded"} value={r.recorded} />
                          <TipRow name="Firm orders due" value={r.firm || null} />
                          <TipRow name="Planned" value={r.planned || null} muted />
                        </>
                      )}
                    </Tip>
                  )}
                />
                <Bar dataKey="recorded" stackId="a" fill={ink} fillOpacity={0.85} maxBarSize={22} isAnimationActive={false} />
                <Bar dataKey="firm" stackId="a" fill={accent} fillOpacity={0.8} maxBarSize={22} isAnimationActive={false} />
                <Bar dataKey="planned" stackId="a" fill={`url(#${hatchId}-a)`} maxBarSize={22} isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
            <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted">
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm" style={{ background: ink, opacity: 0.85 }} /> recorded
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm" style={{ background: accent, opacity: 0.8 }} /> firm orders
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm" style={hatch(accent)} /> planned
              </span>
            </p>
          </section>
        </div>

        <p className="mt-3 text-[11px] leading-relaxed text-muted">
          Orders are rarely announced more than a few years ahead, so the later years hold few firm ones. Planned ships in
          those years can include an owner&apos;s target, placed in its target year although the ships would arrive over
          several.
        </p>

        <div className={`mt-6 grid gap-6 ${wide ? "lg:grid-cols-2" : ""}`}>
          {/* The order book, broken down */}
          <section className="rounded-2xl border border-edge/60 bg-panel/60 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <Caption className="mb-0">What is on order</Caption>
              <div className="flex flex-wrap gap-2">
                <Toggle
                  label="Group by"
                  value={dim}
                  onChange={setDim}
                  options={[
                    { value: "tech", label: "technology" },
                    { value: "ship", label: "ship type" },
                  ]}
                />
                <Toggle
                  label="Count"
                  value={metric}
                  onChange={setMetric}
                  options={[
                    { value: "vessels", label: "vessels" },
                    { value: "units", label: "units" },
                  ]}
                />
              </div>
            </div>
            <OrderBook F={F} dim={dim} metric={metric} focus={focus} onPick={setFocus} />
          </section>

          {/* How firm is it */}
          <section className="rounded-2xl border border-edge/60 bg-panel/60 p-4 text-xs leading-relaxed text-muted">
            <Caption>How firm is it</Caption>
            <ul className="space-y-2">
              <li>
                <span className="font-mono text-fg">{fmt(firmAll)}</span> of the{" "}
                <span className="font-mono text-fg">{fmt(firmAll + plannedAll)}</span> announced vessels are on firm orders, signed or publicly awarded.
                {plannedAll > 0 && (
                  <>
                    {" "}
                    The other <span className="font-mono text-fg">{fmt(plannedAll)}</span> are plans or owners&apos; targets without a contract per ship
                    {plannedUndated > 0 && (
                      <>
                        , and <span className="font-mono text-fg">{fmt(plannedUndated)}</span> of those have no date
                      </>
                    )}
                    .
                  </>
                )}
              </li>
              {V.dueThisYear > 0 && (
                <li>
                  <span className="font-mono text-fg">{fmt(V.dueThisYear)}</span> {V.dueThisYear === 1 ? "is" : "are"} due in {V.thisYear} and not recorded as fitted
                  yet, with <span className="font-mono text-fg">{weeksLeft}</span> {weeksLeft === 1 ? "week" : "weeks"} of the year
                  left. Whatever misses the year moves into {V.thisYear + 1}.
                </li>
              )}
              {V.lateVessels > 0 && (
                <li>
                  <span className="font-mono text-fg">{fmt(V.lateVessels)}</span> {V.lateVessels === 1 ? "is" : "are"} already past their due year and still not
                  fitted, so counted in {V.thisYear}.
                </li>
              )}
              {unchecked > 0 && (
                <li>
                  <span className="font-mono text-fg">{fmt(unchecked)}</span> of {V.announcements.length} announcements {unchecked === 1 ? "is" : "are"} still to be
                  confirmed against their source.
                </li>
              )}
              <li>
                {installed.rows + cancelled.rows === 0 ? (
                  <>
                    No announcement on the list has been closed out yet, so there is no track record of slippage or cancellations
                    to measure. When one is fitted or cancelled it stays on file, and this will show how many fell through.
                  </>
                ) : (
                  <>
                    Of <span className="font-mono text-fg">{fmt(installed.rows + cancelled.rows)}</span> announcements closed out so far,{" "}
                    <span className="font-mono text-fg">{fmt(installed.rows)}</span> were fitted and{" "}
                    <span className="font-mono text-fg">{fmt(cancelled.rows)}</span> cancelled
                    {cancelled.vessels > 0 && <> ({plural(cancelled.vessels, "vessel")})</>}.
                  </>
                )}
              </li>
            </ul>
          </section>
        </div>

        {/* The announcements themselves */}
        <section className="mt-6">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <Caption className="mb-0">
              Announced installations · {plural(listed.reduce((s, a) => s + a.vessels, 0), "vessel")}
            </Caption>
            <Toggle
              label="Show"
              value={conf}
              onChange={setConf}
              options={[
                { value: "all", label: "all" },
                { value: "Firm", label: "firm" },
                { value: "Planned", label: "planned" },
              ]}
            />
          </div>
          {byYear.length === 0 && <p className="text-xs text-muted">Nothing announced matches this filter.</p>}
          <div className={wide ? "gap-x-6 lg:columns-2" : ""}>
            {byYear.map((g) => {
              const n = g.items.reduce((s, a) => s + a.vessels, 0);
              return (
                <div key={g.year ?? "none"} className="mb-4 break-inside-avoid">
                  <div className="mb-1 flex items-baseline gap-2 px-1">
                    <span className="font-mono text-sm text-fg">{g.year ?? "No date yet"}</span>
                    <span className="font-mono text-[11px] text-muted">
                      {plural(n, "vessel")}
                      {g.year == null && " · not on the charts"}
                      {g.year === F.thisYear && weeksLeft > 0 && ` · ${weeksLeft} weeks of the year left`}
                    </span>
                  </div>
                  <ul className="rounded-xl border border-edge/50 bg-panel/40 px-3">{g.items.map(announcementRow)}</ul>
                </div>
              );
            })}
          </div>
        </section>

        {/* Published outlooks */}
        <section className="mt-2">
          <Caption>Published outlooks, next to the order book</Caption>
          <div className="space-y-3">
            {outlookRows.map((o) => {
              const u = o.metric === "vessels" ? "vessels" : "devices";
              return (
                <div key={o.id} className="rounded-xl border border-edge/50 bg-panel/40 p-3 text-xs">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <a href={o.url} target="_blank" rel="noopener noreferrer" className="font-medium text-fg underline decoration-dotted underline-offset-2 hover:text-accent">
                      {o.source}
                    </a>
                    <span className="text-muted">{o.published}</span>
                  </div>
                  <div className="mt-2 grid gap-x-6 gap-y-1 sm:grid-cols-2">
                    <div>
                      <span className="text-muted">Their figure: </span>
                      <span className="font-mono tabular-nums text-fg">
                        {o.value != null ? `≈${fmt(o.value)}` : `${fmt(o.low)}–${fmt(o.high)}`} {u}
                      </span>
                      <span className="text-muted"> by {o.when}</span>
                    </div>
                    <div>
                      <span className="text-muted">Recorded + announced: </span>
                      {o.metric === "vessels" ? (
                        <>
                          <span className="font-mono tabular-nums text-fg">{fmt(o.firm)} {u}</span>
                          <span className="text-muted">
                            {o.all > o.firm ? ` on firm orders, ${fmt(o.all)} with planned` : " (all on firm orders)"}
                          </span>
                        </>
                      ) : (
                        <>
                          <span className="font-mono tabular-nums text-fg">
                            {o.devicesPartial ? "at least " : ""}
                            {fmt(o.devices)} {u}
                          </span>
                          {o.devicesPartial && <span className="text-muted"> (some orders don't state a unit count)</span>}
                        </>
                      )}
                    </div>
                  </div>
                  <p className="mt-2 leading-relaxed text-muted">{o.note}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Method */}
        <section className="mt-6 mb-4 text-xs leading-relaxed text-muted">
          <Caption>How this is worked out</Caption>
          <p>
            Up to today, the line is the fleet WindFleet has recorded: <span className="font-mono text-fg">{fmt(F.fleetNow)}</span> vessels. After
            that, every announced installation that hasn't happened yet is added in the year it is due. Nothing is
            extrapolated: if it isn't on the list above, it isn't on the chart.
          </p>
          <p className="mt-2">
            A <span className="text-fg">firm order</span> (drawn solid) is a contract or order that has been signed or
            publicly awarded.{" "}
            <span className="text-fg">Planned</span> (drawn hatched) covers intentions, negotiations, fleet programmes and
            owners&apos; published targets, without a contract per ship. A target counts only the ships not already recorded or
            listed separately. Where a source gives a range of years, the last one is used. An installation that
            is past its due date but not yet recorded is counted in {F.thisYear}
            {F.lateVessels > 0 && <> ({fmt(F.lateVessels)} vessels at the moment)</>}. Announcements with no date are
            listed but left off the charts. Unit counts are only what the source states.
          </p>
          <p className="mt-2">
            So this is what owners have announced, not a prediction. Orders slip, targets are missed, and some are cancelled, but no slippage or
            cancellation rate is applied: none is assumed, and “How firm is it” above shows only what the record itself
            says. Some installations are only made
            public once they are done, so the real fleet can grow faster than its announced pipeline suggests, especially
            beyond the next year or two.
          </p>
        </section>
      </div>
    </div>
  );
}
