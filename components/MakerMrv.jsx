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
import { MrvShipsCard } from "./analytics/MrvCards";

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

export default function MakerMrv({ maker, onSelectVessel, wide = false }) {
  const mrv = useMrvAll();
  const [hover, setHover] = useState(null);
  if (!mrv || !mrv.byImo.size) return null;

  const reporting = maker.vessels.filter((v) => v.imo && (mrv.byImo.get(imoKey(v.imo)) || []).length);
  if (!reporting.length) return null;

  // Before/after, sorted by the difference to comparable ships, as on the dashboard.
  const fits = mrvShips(maker.vessels, mrv).sort((a, b) => (a.net ?? 9) - (b.net ?? 9));

  // Why most ships have no before/after: built with the system, or no full
  // EU year on either side of fitting yet.
  const newbuilds = reporting.filter((v) => v.installType === "Newbuild").length;

  const beforeAfter = fits.length > 0 && (
    <section className="min-w-0">
      <Caption>Fuel per mile, year before → year after fitting</Caption>
      <MrvShipsCard data={{ ships: fits }} hover={hover} onHover={setHover} onSelect={onSelectVessel} />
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
              <span className="font-mono tabular-nums text-fg">{fits.length}</span> {fits.length === 1 ? "has" : "have"} a full year before and after
              fitting.
            </>
          ) : (
            <>None has a full year before and after fitting yet{newbuilds ? ` (${newbuilds} ${newbuilds === 1 ? "was" : "were"} built with it)` : ""}.</>
          )}
        </p>
      </div>
      {beforeAfter && <div className={wide ? "max-w-2xl" : ""}>{beforeAfter}</div>}
      <p className="mt-3 text-[11px] leading-relaxed text-muted">
        {beforeAfter ? (
          "Ship by ship, never a maker average: each ship is compared with ships of its own type, not with other makers."
        ) : (
          <>EU/EEA voyages only, as reported and verified. Source: {SOURCE}.</>
        )}
      </p>
    </section>
  );
}
