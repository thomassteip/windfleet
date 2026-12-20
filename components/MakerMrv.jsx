"use client";

// A maker profile's EU MRV section: what the public EU emission reports say
// about THIS maker's ships, one ship at a time. Never a maker-level score: no
// average across the maker's ships, nothing another maker could be ranked
// against (CLAUDE.md, "Makers are never ranked"). Every ship is judged against
// comparable ships of its own MRV type, exactly as on the dashboard and the
// vessel card (mrvShips -> fitFor), so the three can't disagree.

import { useState } from "react";
import { useMrvAll, imoKey } from "@/lib/mrv";
import { mrvShips } from "@/lib/analytics";
import { techColor } from "@/lib/theme";
import { MrvShipsCard } from "./analytics/MrvCards";

const UNIT = { mass: "tonne-mile", volume: "m³-mile", dwt: "dwt-mile" };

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

function Caption({ children }) {
  return <h3 className="mb-2 text-[11px] font-medium uppercase tracking-wider text-muted/80">{children}</h3>;
}

// Each reporting ship's latest peer percentile: the share of same-type ships
// carrying a similar load that used LESS fuel per unit of transport work.
function PeerRows({ rows, onSelect }) {
  return (
    <div>
      <ul className="space-y-0.5">
        {rows.map(({ v, p }) => (
          <li key={v.id}>
            <button
              type="button"
              onClick={() => onSelect && onSelect(v)}
              title={`${v.name}, ${p.reporting_year}: ${Math.round(p.percentile)}% of ${p.n_peers} ${String(
                p.ship_type
              ).toLowerCase()}s carrying a similar load (±${Math.round(100 * p.band)}%) used less fuel per ${
                UNIT[p.metric] || "unit of transport work"
              }.`}
              className="block w-full rounded-md px-1.5 py-1 text-left transition hover:bg-edge/30"
            >
              <span className="flex items-baseline gap-2">
                <span className="h-2 w-2 shrink-0 self-center rounded-full" style={{ background: techColor(v.technology) }} />
                <span className="min-w-0 truncate text-[12px] text-fg">{v.name}</span>
                <span className="shrink-0 font-mono text-[10px] tabular-nums text-muted">'{String(p.reporting_year).slice(2)}</span>
                <span className="ml-auto shrink-0 font-mono text-[12px] tabular-nums text-fg">
                  {Math.round(p.percentile)}%
                </span>
              </span>
              <span className="relative mt-1 block h-3">
                <span className="absolute inset-x-0 top-1/2 h-px bg-edge" />
                <span className="absolute inset-y-0 left-1/2 w-px bg-edge" />
                <span
                  className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-panel"
                  style={{ left: `${Math.max(0, Math.min(100, p.percentile))}%`, background: techColor(v.technology) }}
                />
              </span>
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-1 flex justify-between px-1.5 font-mono text-[10px] text-muted">
        <span>0%</span>
        <span>half</span>
        <span>100%</span>
      </div>
    </div>
  );
}

export default function MakerMrv({ maker, onSelectVessel, wide = false }) {
  const mrv = useMrvAll();
  const [hover, setHover] = useState(null);
  if (!mrv || !mrv.byImo.size) return null;

  const reporting = maker.vessels.filter((v) => v.imo && (mrv.byImo.get(imoKey(v.imo)) || []).length);
  if (!reporting.length) return null;

  // Before/after, sorted by the difference to comparable ships, as on the dashboard.
  const fits = mrvShips(maker.vessels, mrv).sort((a, b) => (a.net ?? 9) - (b.net ?? 9));

  // Latest peer row per ship; lower = fewer similar ships did better.
  const peerRows = reporting
    .map((v) => {
      const byYear = mrv.peers.get(imoKey(v.imo)) || {};
      const y = Object.keys(byYear).map(Number).sort((a, b) => b - a)[0];
      return y ? { v, p: byYear[y] } : null;
    })
    .filter(Boolean)
    .sort((a, b) => a.p.percentile - b.p.percentile || a.v.name.localeCompare(b.v.name));
  const noPeer = reporting.length - peerRows.length;

  // Why most ships have no before/after: built with the system, or no full
  // EU year on either side of fitting yet.
  const newbuilds = reporting.filter((v) => v.installType === "Newbuild").length;

  const beforeAfter = fits.length > 0 && (
    <section className="min-w-0">
      <Caption>Fuel per mile, year before → year after fitting</Caption>
      <MrvShipsCard data={{ ships: fits }} hover={hover} onHover={setHover} onSelect={onSelectVessel} />
    </section>
  );

  const peers = peerRows.length > 0 && (
    <section className="min-w-0">
      <Caption>Against similar ships, latest year</Caption>
      <PeerRows rows={peerRows} onSelect={onSelectVessel} />
      <p className="mt-2 text-[11px] leading-relaxed text-muted">
        Share of ships of the same MRV type, carrying a similar load, that used less fuel per tonne-mile (or per
        m³-mile) that year: lower is better, and half is the middle of the pack. Load is the cargo actually carried,
        not the ship's capacity, so ships with light, bulky cargo look worse than they are.
        {noPeer > 0 &&
          ` ${noPeer} reporting ship${noPeer === 1 ? " has" : "s have"} no figure (passenger ships report per passenger, or too few similar ships).`}
      </p>
    </section>
  );

  return (
    <section className="mt-6">
      <div className="mb-3 border-t border-edge/50 pt-4">
        <h2 className="text-[11px] font-medium uppercase tracking-wider text-muted/80">EU MRV emission reports</h2>
        <p className="mt-1 text-xs text-muted">
          <span className="font-mono tabular-nums text-fg">{reporting.length}</span> of {maker.count} ships report to the
          EU. {fits.length > 0 ? (
            <>
              <span className="font-mono tabular-nums text-fg">{fits.length}</span> have a full year before and after
              fitting.
            </>
          ) : (
            <>None has a full year before and after fitting yet{newbuilds ? ` (${newbuilds} ${newbuilds === 1 ? "was" : "were"} built with it)` : ""}.</>
          )}
        </p>
      </div>
      <div className={wide ? "grid gap-8 lg:grid-cols-2" : "space-y-6"}>
        {beforeAfter}
        {peers}
      </div>
      <p className="mt-3 text-[11px] leading-relaxed text-muted">
        Ship by ship, never a maker average: each ship is compared with ships of its own type, not with other makers.
        EU/EEA voyages only, as reported and verified; nothing is adjusted for speed, route or weather. Source:{" "}
        {SOURCE}.
      </p>
    </section>
  );
}
