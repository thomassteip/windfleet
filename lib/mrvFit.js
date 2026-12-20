// One ship's EU MRV before/after, shared by the dashboard (lib/analytics.js,
// mrvFit) and the vessel card, so the two can never disagree about a ship.
// A plain module (no "use client"): lib/analytics.js is imported by
// server-rendered pages too.
//
// The comparison: fuel per nautical mile in the last full year BEFORE the
// system was fitted (F-1) against the first full year AFTER (F+1). The fitting
// year itself is shown but never judged: the system was on board for part of
// it at most. "Comparable ships" is mrv_control: every MRV ship of the same
// MRV ship type, measured ship by ship over the same two years.

import { controlKey } from "./imo";

export const REL = [-3, -2, -1, 0, 1, 2, 3];
// Average speed moved more than this: flagged, because a ship that slows down
// burns less per mile with no help from the wind.
export const SPEED_FLAG = 0.08;

// `years` as lib/mrv.js byImo gives them; `control` the Map from loadAll.
// Returns null when the ship has no full-year report for the year before
// fitting. `after` and everything judged from it are null until the year
// after fitting has been reported.
export function fitFor(years, installedYear, control) {
  const F = Number(installedYear) || null;
  if (!F || !years || !years.length) return null;
  const at = new Map(years.filter((e) => !e.partial && e.fuelPerNm > 0).map((e) => [e.year, e]));
  const base = at.get(F - 1);
  if (!base) return null;
  const after = at.get(F + 1) || null;

  // Comparable ships' ratio for year y against F-1 (1 for F-1 itself).
  const ctl = (y) =>
    y === F - 1
      ? { median: 1, p25: 1, p75: 1, n: null }
      : (control && control.get(controlKey(base.type, F - 1, y))) || null;

  const c1 = after ? ctl(F + 1) : null;
  const own = after ? after.fuelPerNm / base.fuelPerNm : null;
  const speed =
    after && base.knots && after.knots ? after.knots / base.knots - 1 : null;
  return {
    F,
    base,
    after,
    at,
    ctl,
    mrvType: base.type,
    own: own === null ? null : own - 1,
    control: c1 ? c1.median - 1 : null,
    net: c1 && own !== null ? own / c1.median - 1 : null,
    nControl: c1 ? c1.n : null,
    knotsBefore: base.knots,
    knotsAfter: after ? after.knots : null,
    speedChange: speed,
    speedFlag: speed !== null && Math.abs(speed) > SPEED_FLAG,
    // Indexed to F-1 = 100, for the dashboard's lined-up chart.
    points: REL.map((rel) => {
      const e = at.get(F + rel);
      const c = ctl(F + rel);
      return {
        rel,
        index: e ? (100 * e.fuelPerNm) / base.fuelPerNm : null,
        control: c ? 100 * c.median : null,
        lo: c ? 100 * c.p25 : null,
        hi: c ? 100 * c.p75 : null,
      };
    }),
  };
}
