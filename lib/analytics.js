// Pure data aggregations for the analytics page.
//
// IMPORTANT: everything here is a function of the fleet you pass in. The globe
// reads the live fleet from Supabase, so the dashboard must aggregate that SAME
// array — otherwise the two views silently disagree (this is exactly how the
// map once showed 104 vessels while the KPI said 102). Never import
// data/vessels.json here; that snapshot is only the offline fallback, and
// lib/data.js already owns that decision.
import { FALLBACK_VESSELS } from "@/lib/data";
import { TECH_ORDER } from "./theme";
import { imoKey } from "./imo";
import { hasTech, systemsOf } from "./systems";
import { fitFor, REL } from "./mrvFit";

const num = (x) => {
  const n = Number(x);
  return Number.isFinite(n) ? n : null;
};

// Static ordering constants — independent of the data.

// The seven ship types (Oct 2026 taxonomy, see CLAUDE.md), grouped by what the
// ship carries: liquids, dry cargo, wheels, people. Every filter and table
// lists types in this order.
export const SHIP_TYPES = [
  "Tanker",
  "Gas Carrier",
  "Bulk Carrier",
  "General Cargo",
  "Container",
  "Ro-Ro",
  "Passenger",
];

// The chart buckets: the same order, minus Container. Container holds one
// ship (two more on order), and a one-vessel slice is a sliver nobody can
// read or click, so on the charts it folds into "Other" together with any
// untyped row. It stays a type of its own everywhere else (filter chips,
// vessel card, Data table). Give it its own bucket, and a colour, once there
// are enough container ships to see.
export const SHIP_ORDER = [
  "Tanker",
  "Gas Carrier",
  "Bulk Carrier",
  "General Cargo",
  "Ro-Ro",
  "Passenger",
  "Other",
];

// Vessel Class ladders: within each type, classes in size order (small to
// large), because that is how the market reads them. Alphabetical would put
// VLOC before Handysize. Definitions and band edges are in the taxonomy review
// (drafts/overnight-20261014/ship_taxonomy_review.md); in short: bulk by dwt
// (Handysize 10-40k, Supramax 50-60k, Kamsarmax/Panamax by beam 32.31 m,
// Newcastlemax ~185-220k, VLOC 220k+), tankers by dwt (MR2 40-55k, Aframax/LR2
// 80-125k, VLCC 200k+), gas by cbm (small < 15k, VLGC 60/70k+), container by
// TEU, general cargo by plain dwt bands (WindFleet's own, cut at CII's 20k).
// Ro-Ro and Passenger have no size ladder, so their classes are functional and
// listed in a sensible reading order. Class names are matched exactly as the
// workbook writes them; a class not listed here sorts after these, A to Z.
export const CLASS_LADDER = {
  "Tanker": ["Small tanker", "Intermediate", "Handy (MR1)", "MR (MR2)", "LR1 / Panamax", "Aframax / LR2", "Suezmax", "VLCC", "ULCC"],
  "Gas Carrier": ["Small gas carrier (< 15k cbm)", "Handy gas carrier", "Mid-size (MGC)", "LGC", "VLGC", "LNG small-scale", "LNG large conventional (174k m3)", "Q-Flex", "Q-Max"],
  "Bulk Carrier": ["Mini-bulker", "Handysize", "Handymax", "Supramax", "Ultramax", "Panamax", "Kamsarmax", "Post-Panamax", "Capesize", "Newcastlemax", "VLOC"],
  "General Cargo": ["GC < 5k dwt", "GC 5-10k dwt", "GC 10-20k dwt", "GC ≥ 20k dwt", "GC >= 20k dwt"],
  "Container": ["Small feeder", "Feeder 1,000-1,999 TEU", "Sub-Panamax", "Panamax+"],
  "Ro-Ro": ["Ro-Ro cargo", "Ro-Lo (ro-ro / lift-on)", "Con-Ro", "Vehicle carrier (PCTC)"],
  "Passenger": ["Ro-Pax ferry", "Cruise (sailing)", "Expedition cruise"],
};

// What a blank class is called wherever classes are listed. Shown, not hidden:
// "not set" is a fact about the data, and hiding it would make the classes
// look like they cover every ship.
export const NO_CLASS = "Class not set";
export const classOf = (v) => (v.vesselClass && String(v.vesselClass).trim()) || NO_CLASS;

// Filter key for one class of one type ("Bulk Carrier|Kamsarmax"): class
// names alone can repeat across types ("Panamax" is a bulker and a tanker).
export const classKey = (type, cls) => `${type}|${cls}`;

// Does a vessel pass a class filter? Classes only narrow the types they belong
// to: pick Bulk Carrier > Kamsarmax and Tanker (no class), and you get the
// Kamsarmaxes plus every tanker.
export function passesClassFilter(v, classes) {
  if (!classes || !classes.size) return true;
  const prefix = `${v.type}|`;
  for (const k of classes) if (k.startsWith(prefix)) return classes.has(classKey(v.type, classOf(v)));
  return true;
}

// Sort a type's class names: ladder order first, then unknown ones A to Z,
// "Class not set" last.
const classRank = (type, c) => {
  const ladder = CLASS_LADDER[type] || [];
  return c === NO_CLASS ? 2e3 : ladder.includes(c) ? ladder.indexOf(c) : 1e3;
};
export function sortClasses(type, names) {
  return [...names].sort((a, b) => classRank(type, a) - classRank(type, b) || a.localeCompare(b));
}

// Two vessels by class: type first (SHIP_TYPES order), then up the ladder.
// The Data table sorts its Class column with this, so "Kamsarmax" lands
// between Ultramax and Post-Panamax instead of between Intermediate and LGC.
export function compareClass(a, b) {
  const ti = (t) => (SHIP_TYPES.includes(t) ? SHIP_TYPES.indexOf(t) : SHIP_TYPES.length);
  const ca = classOf(a);
  const cb = classOf(b);
  return ti(a.type) - ti(b.type) || classRank(a.type, ca) - classRank(b.type, cb) || ca.localeCompare(cb);
}

export const INSTALL_ORDER = ["Newbuild", "Retrofit"];

// The OEM column uses placeholder values for "no maker" — "None" on most rows,
// "na" on the traditional-sail rows (rigs built by the owner or a sailmaker).
// Every place that counts or lists makers goes through this one check, so a
// placeholder can never show up as a company.
const NO_MAKER = new Set(["", "none", "na", "n/a", "-", "unknown"]);
export const hasMaker = (oem) =>
  typeof oem === "string" && !NO_MAKER.has(oem.trim().toLowerCase());

// URL slug for a maker page: "Hyundai (HD KSOE)" -> "hyundai-hd-ksoe". Every link to a
// maker is built with this, so the links and the pages can't drift apart.
export const makerSlug = (name) =>
  String(name)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

// Ship-type buckets used by the "by ship type" charts. Exported because the
// globe cross-filter has to reproduce the SAME bucketing to know which vessels
// a clicked band ("Bulk Carrier", "Other", …) stands for.
export const shipBucket = (t) => (t && SHIP_ORDER.includes(t) && t !== "Other" ? t : "Other");

/**
 * Build every aggregation the dashboard needs from one fleet array.
 * @param {Array} fleet vessels in the camelCase shape lib/data.js produces
 */
// `mrv` (optional) is the EU MRV map from lib/mrv.js (IMO -> years). It's a
// separate dataset joined by IMO, not a second copy of the fleet: the ships
// counted are still only the ones in `fleet`.
// Every ship in `vessels` with a full-year MRV report the year before AND the
// year after fitting, as fitFor() judges it. Shared by the dashboard (via
// buildAnalytics' mrvFit) and the maker pages, so they can't disagree about a
// ship. `mrv` is what useMrvAll() gives; [] while it's missing.
export function mrvShips(vessels, mrv) {
  if (!mrv || !mrv.byImo || !mrv.byImo.size) return [];
  const out = [];
  for (const v of vessels) {
    const f = fitFor(mrv.byImo.get(imoKey(v.imo)), v.installedYear, mrv.control);
    if (f && f.after) out.push({ v, ...f, before: f.base.fuelPerNm, after: f.after.fuelPerNm });
  }
  return out;
}

export function buildAnalytics(fleet, mrv = null) {
  const V = (fleet || []).map((v) => ({
    ...v,
    installedYear: num(v.installedYear),
    builtYear: num(v.builtYear),
    units: num(v.units) || 1,
    units2: v.technology2 || v.oem2 ? num(v.units2) || 1 : null,
    dwt: num(v.dwt),
  }));

  const TOTAL = V.length;
  // Ships carrying two different technologies: they count once in TOTAL but
  // under both in every by-technology figure.
  const TWO_SYSTEMS = V.filter((v) => v.technology2 && v.technology2 !== v.technology).length;

  // EVERY year from the first install to the latest, empty ones included. Only
  // listing years that had installs drew 2010, 2014 and 2018 as neighbours,
  // squeezing an eight-year gap into two column widths on every time chart.
  const YEARS = (() => {
    const ys = V.map((v) => v.installedYear).filter(Boolean);
    if (!ys.length) return [];
    const out = [];
    for (let y = Math.min(...ys); y <= Math.max(...ys); y++) out.push(y);
    return out;
  })();

  // --- Cumulative stacked series keyed by a chosen dimension ---
  function cumulativeBy(isCat, categories) {
    return YEARS.map((y) => {
      const row = { year: String(y) };
      categories.forEach((c) => {
        row[c] = V.filter(
          (v) => isCat(v, c) && v.installedYear && v.installedYear <= y
        ).length;
      });
      return row;
    });
  }

  // "Other" only gets a legend chip when something is in it: the one Container
  // ship is Removed, so with the Oct 2026 data the bucket is empty, and an empty
  // chip would click through to nothing.
  const SHIP_KEYS = SHIP_ORDER.filter((b) => b !== "Other" || V.some((v) => shipBucket(v.type) === "Other"));
  const CUMULATIVE = {
    ship: { keys: SHIP_KEYS, data: cumulativeBy((v, c) => shipBucket(v.type) === c, SHIP_KEYS) },
    tech: { keys: TECH_ORDER, data: cumulativeBy(hasTech, TECH_ORDER) },
    inst: {
      keys: INSTALL_ORDER,
      data: cumulativeBy((v, c) => v.installType === c, INSTALL_ORDER),
    },
  };

  // --- Vessel classes within each ship-type bucket ---
  // Shown on the dashboard when a ship type is picked: how that type splits by
  // size/market class, in ladder order (never sorted by count). "Other" mixes
  // types, so its rows carry the type in the label.
  const CLASSES_BY_SHIP = Object.fromEntries(
    SHIP_ORDER.map((bucket) => {
      const inBucket = V.filter((v) => shipBucket(v.type) === bucket);
      const types = SHIP_TYPES.filter((t) => inBucket.some((v) => v.type === t));
      if (inBucket.some((v) => !SHIP_TYPES.includes(v.type))) types.push(null);
      const rows = types.flatMap((t) => {
        const ofType = inBucket.filter((v) => (t ? v.type === t : !SHIP_TYPES.includes(v.type)));
        const names = sortClasses(t, [...new Set(ofType.map(classOf))]);
        return names.map((cls) => ({
          type: t,
          cls,
          label: bucket === "Other" ? `${t || "Type not set"} · ${cls}` : cls,
          n: ofType.filter((v) => classOf(v) === cls).length,
        }));
      });
      return [bucket, { total: inBucket.length, rows }];
    })
  );

  // --- Installations per year, stacked by install type ---
  const INSTALLS_PER_YEAR = YEARS.map((y) => ({
    year: String(y),
    Newbuild: V.filter((v) => v.installedYear === y && v.installType === "Newbuild")
      .length,
    Retrofit: V.filter((v) => v.installedYear === y && v.installType === "Retrofit")
      .length,
  }));

  // --- Annual installations per technology (non-cumulative), for the ribbon chart ---
  const INSTALLS_BY_TECH = YEARS.map((y) => {
    const row = { year: String(y) };
    TECH_ORDER.forEach((t) => {
      row[t] = V.filter((v) => v.installedYear === y && hasTech(v, t)).length;
    });
    return row;
  });

  // The most recent year is in progress (year-to-date), so its totals undercount.
  const LAST_YEAR = YEARS.length ? String(YEARS[YEARS.length - 1]) : null;

  // --- EU MRV: fuel per nautical mile around the fitting year ---
  // For every ship with a full-year MRV report the year BEFORE it was fitted
  // (F-1) and the year AFTER (F+1): its fuel per nm indexed to F-1 = 100, and
  // the same for comparable ships (mrv_control: ships of its MRV type, ship by
  // ship, across the same two years). The fitting year itself is shown but not
  // judged: the system was on for part of it at most. Lining ships up on their
  // own fitting year, and using fuel per mile rather than tonnes, is what makes
  // ships fitted in different years, of different sizes, comparable.
  const MRV_FIT = mrvShips(V, mrv);

  const median = (xs) => {
    const a = xs.filter((x) => x !== null && x !== undefined).sort((p, q) => p - q);
    if (!a.length) return null;
    const m = a.length >> 1;
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
  };

  // The ships passing `keep` (the dashboard's cross-filter). null when there's
  // no MRV data at all, so the dashboard can hide the section.
  function mrvFit(keep = () => true) {
    if (!MRV_FIT.length) return null;
    const ships = MRV_FIT.filter((s) => keep(s.v));
    const series = REL.map((rel, i) => {
      const row = { rel, label: rel === 0 ? "fit" : rel > 0 ? `+${rel}` : `−${-rel}` };
      const at = ships.map((s) => s.points[i]);
      for (const s of ships) row[`s${s.v.id}`] = s.points[i].index;
      const withData = at.filter((p) => p.index !== null);
      // Thin samples swing wildly; only draw the median where 3+ ships have data.
      row.n = withData.length;
      row.median = withData.length >= 3 ? median(withData.map((p) => p.index)) : null;
      const c = at.filter((p) => p.control !== null);
      row.control = c.length >= 3 ? median(c.map((p) => p.control)) : null;
      row.band = c.length >= 3 ? [median(c.map((p) => p.lo)), median(c.map((p) => p.hi))] : null;
      return row;
    });
    const judged = ships.filter((s) => s.net !== null);
    return {
      ships: [...ships].sort((a, b) => (a.net ?? 9) - (b.net ?? 9)),
      series,
      n: ships.length,
      nJudged: judged.length,
      improved: judged.filter((s) => s.net < 0).length,
      medianNet: median(judged.map((s) => s.net)),
      medianOwn: median(ships.map((s) => s.own)),
      medianControl: median(judged.map((s) => s.control)),
    };
  }

  // --- Technology x install type ---
  const TECH_INSTALL = TECH_ORDER.map((t) => ({
    tech: t,
    Newbuild: V.filter((v) => hasTech(v, t) && v.installType === "Newbuild").length,
    Retrofit: V.filter((v) => hasTech(v, t) && v.installType === "Retrofit").length,
  })).filter((d) => d.Newbuild + d.Retrofit > 0);

  // --- Market size per technology (toggleable metric) ---
  const techSum = (t, metric) => {
    const set = V.filter((v) => hasTech(v, t));
    if (metric === "vessels") return set.length;
    if (metric === "dwt") return set.reduce((s, v) => s + (v.dwt || 0), 0);
    // devices: only the units of THIS technology
    return set.reduce(
      (s, v) => s + systemsOf(v).filter((x) => x.technology === t).reduce((n, x) => n + x.units, 0),
      0
    );
  };
  function marketSize(metric) {
    return TECH_ORDER.map((t) => {
      const raw = techSum(t, metric);
      return { tech: t, value: metric === "dwt" ? Math.round(raw / 1000) : raw };
    }).filter((d) => d.value > 0);
  }

  // --- Technology share, three ways (100% bars) ---
  // Same technology, different weight: suction sails lead on vessel count, but
  // rotor sails on big tankers and bulkers carry more of the deadweight. The
  // "market size" chart shows the absolute numbers; this shows the split.
  const TECH_SHARE = [
    ["vessels", "Vessels"],
    ["devices", "Devices"],
    ["dwt", "Deadweight"],
  ].map(([metric, label]) => {
    const parts = TECH_ORDER.map((tech) => ({ tech, value: techSum(tech, metric) })).filter(
      (p) => p.value > 0
    );
    const total = parts.reduce((s, p) => s + p.value, 0);
    return {
      metric,
      label,
      parts: parts.map((p) => ({ ...p, share: total ? p.value / total : 0 })),
      // Vessels this row can't weigh (no DWT on record), so the caption can say so.
      missing: metric === "dwt" ? V.filter((v) => !v.dwt).length : 0,
    };
  });

  // --- Makers: one profile per maker (the OEM column), for the maker panel and its index ---
  const MAKERS = (() => {
    const groups = new Map();
    V.forEach((v) => {
      // A ship with two makers' systems is in both fleets, each with its own
      // units (makerUnits), technology and country.
      const bySlug = new Map();
      systemsOf(v).forEach((s) => {
        if (!hasMaker(s.oem)) return;
        const slug = makerSlug(s.oem);
        bySlug.set(slug, [...(bySlug.get(slug) || []), s]);
      });
      bySlug.forEach((systems, slug) => {
        if (!groups.has(slug)) groups.set(slug, { name: systems[0].oem, slug, vessels: [] });
        groups.get(slug).vessels.push({
          ...v,
          makerTech: systems[0].technology,
          makerCountry: systems[0].oemCountry,
          makerUnits: systems.reduce((n, s) => n + s.units, 0),
        });
      });
    });
    const tally = (list, get) => {
      const m = {};
      list.forEach((v) => {
        const k = get(v);
        if (k) m[k] = (m[k] || 0) + 1;
      });
      return Object.entries(m).sort((a, b) => b[1] - a[1]);
    };
    const known = (x) => (x && x !== "None" ? x : null);
    return [...groups.values()]
      .map(({ name, slug, vessels }) => {
        const years = vessels.map((v) => v.installedYear).filter(Boolean);
        const first = years.length ? Math.min(...years) : null;
        const owners = tally(vessels, (v) => known(v.shipowner));
        const techs = tally(vessels, (v) => v.makerTech);
        // Installs per year, stacked two ways (same buckets and order as the
        // dashboard's charts, so a maker's chart reads like the fleet's).
        const span = first ? YEARS.filter((y) => y >= first) : [];
        const perYear = (get, keys) =>
          span.map((y) => {
            const row = { year: String(y) };
            keys.forEach((k) => {
              row[k] = vessels.filter((v) => v.installedYear === y && get(v) === k).length;
            });
            return row;
          });
        return {
          name,
          slug,
          country: tally(vessels, (v) => v.makerCountry)[0]?.[0] || null,
          techs: techs.map(([t]) => t),
          count: vessels.length,
          retrofits: vessels.filter((v) => v.installType === "Retrofit").length,
          // Who physically fitted the systems. Partial coverage by design (see
          // CLAUDE.md, Build Yard / Install Yard): only list what's recorded.
          yards: tally(vessels, (v) => known(v.installYard)).map(([yard, n]) => ({ yard, n })),
          yardsKnown: vessels.filter((v) => known(v.installYard)).length,
          units: vessels.reduce((s, v) => s + v.makerUnits, 0),
          first,
          latest: years.length ? Math.max(...years) : null,
          vessels: [...vessels].sort(
            (a, b) => (b.installedYear || 0) - (a.installedYear || 0) || a.name.localeCompare(b.name)
          ),
          // Every shipowner, A to Z, with how many of this maker's ships each
          // owns. "Owner", not "customer": the buyer is often the operator or
          // charterer instead.
          owners: owners
            .map(([owner, n]) => ({ owner, n }))
            .sort((a, b) => a.owner.localeCompare(b.owner)),
          unknownOwners: vessels.filter((v) => !known(v.shipowner)).length,
          perYear: {
            ship: perYear((v) => shipBucket(v.type), SHIP_ORDER),
            inst: perYear((v) => v.installType, INSTALL_ORDER),
          },
        };
      })
      // A to Z, deliberately: WindFleet doesn't rank makers or show one as
      // bigger than another (Oct 2026 decision). No rank, no market share, no
      // size ordering anywhere a maker is listed. Each profile states its own
      // facts only.
      .sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }));
  })();

  // --- Headline KPIs ---
  const KPIS = (() => {
    const lastY = YEARS.length ? YEARS[YEARS.length - 1] : null;
    const byYear = (y) => V.filter((v) => v.installedYear === y).length;
    const prev = lastY ? byYear(lastY - 2) : 0;
    const cur = lastY ? byYear(lastY - 1) : 0;
    const yoy = prev ? Math.round(((cur - prev) / prev) * 100) : null;
    return {
      total: TOTAL,
      yoy,
      yoyLabel: lastY ? `${String(lastY - 2).slice(2)}→${String(lastY - 1).slice(2)}` : "",
      devices: V.reduce((s, v) => s + v.units + (v.units2 || 0), 0),
      retrofitPct: TOTAL
        ? Math.round((V.filter((v) => v.installType === "Retrofit").length / TOTAL) * 100)
        : 0,
      // Same grouping as the maker pages, so the KPI and the makers list agree.
      makers: MAKERS.length,
      countries: new Set(
        V.flatMap(systemsOf).filter((s) => hasMaker(s.oem)).map((s) => s.oemCountry).filter(Boolean)
      ).size,
    };
  })();

  return {
    TOTAL,
    YEARS,
    CUMULATIVE,
    CLASSES_BY_SHIP,
    INSTALLS_PER_YEAR,
    INSTALLS_BY_TECH,
    LAST_YEAR,
    TECH_SHARE,
    TWO_SYSTEMS,
    TECH_INSTALL,
    MAKERS,
    marketSize,
    mrvFit,
    KPIS,
    SHIP_ORDER,
    INSTALL_ORDER,
  };
}

/**
 * The Forecast panel: the recorded fleet, plus the installations that have
 * been publicly ANNOUNCED (the workbook's Pipeline sheet), placed in the year
 * each one is due. No growth rate, no extrapolation: every future vessel on
 * the chart comes from a published order, plan or owner's target, with a source.
 *
 * Rules, stated on the page too:
 *  - only Pending rows count (Installed ones are already in the fleet);
 *  - a row due in an earlier year but still Pending is late: it's counted in
 *    the current year, not dropped and not back-dated;
 *  - a row with no Expected Year is listed but can't be placed on the chart;
 *  - Firm (order signed or publicly awarded) and Planned (intention, negotiation, an owner's
 *    published target) stay separate.
 *
 * @param {Array} fleet    vessels, as lib/data.js produces them
 * @param {Array} pipeline announcements, as lib/data.js produces them
 * @param {number} thisYear the current calendar year (a parameter so the
 *                          function stays pure)
 */
export function buildForecast(fleet, pipeline, thisYear = new Date().getFullYear()) {
  const V = (fleet || []).map((v) => ({ year: num(v.installedYear), units: systemsOf(v).reduce((s, x) => s + (num(x.units) || 1), 0) }));
  const years = V.map((v) => v.year).filter(Boolean);
  if (!years.length) return null;

  // Blank stays blank here: num(null) is 0, and "units not stated" must not
  // read as "no units".
  const opt = (x) => (x == null || x === "" ? null : num(x));
  const pending = (pipeline || [])
    .filter((p) => p.status === "Pending" && opt(p.vessels))
    .map((p) => {
      const due = opt(p.expectedYear);
      return {
        ...p,
        vessels: opt(p.vessels),
        units: opt(p.units),
        due,
        year: due ? Math.max(due, thisYear) : null,
        late: Boolean(due && due < thisYear),
        verify: Boolean(p.needsVerify),
      };
    })
    .sort((a, b) => (a.year ?? 9999) - (b.year ?? 9999) || a.project.localeCompare(b.project));

  const dated = pending.filter((p) => p.year);
  const lastYear = Math.max(thisYear, ...dated.map((p) => p.year));
  const firstYear = Math.min(...years);
  const sum = (rows, key = "vessels") => rows.reduce((s, r) => s + (r[key] || 0), 0);

  // One row per year. Past years: what was recorded. From this year on, the
  // recorded fleet stays where it is today and the announcements stack on top.
  const rows = [];
  let cumRecorded = 0;
  let cumFirm = 0;
  let cumPlanned = 0;
  for (let y = firstYear; y <= lastYear; y++) {
    const recorded = V.filter((v) => v.year === y).length;
    const due = dated.filter((p) => p.year === y);
    const firm = sum(due.filter((p) => p.confidence === "Firm"));
    const planned = sum(due.filter((p) => p.confidence !== "Firm"));
    cumRecorded += recorded;
    cumFirm += firm;
    cumPlanned += planned;
    rows.push({
      year: y,
      recorded: y <= thisYear ? recorded : null,
      firm: y >= thisYear ? firm : null,
      planned: y >= thisYear ? planned : null,
      cumRecorded: y <= thisYear ? cumRecorded : null,
      cumFirm: y >= thisYear ? cumRecorded + cumFirm : null,
      cumAll: y >= thisYear ? cumRecorded + cumFirm + cumPlanned : null,
    });
  }

  const fleetNow = V.length;
  const firm = dated.filter((p) => p.confidence === "Firm");
  const planned = dated.filter((p) => p.confidence !== "Firm");
  const undated = pending.filter((p) => !p.year);

  // The order book split by one key (technology, ship type): every Pending
  // row, dated or not, Firm and Planned apart, in vessels and in units. Units
  // stay "not stated" where a source gives none; they are never guessed.
  function orderBook(keyOf, order) {
    const groups = new Map();
    for (const p of pending) {
      const key = keyOf(p);
      if (!groups.has(key)) {
        groups.set(key, { key, firm: 0, planned: 0, firmUnits: 0, plannedUnits: 0, unitsMissing: 0, rows: 0, types: new Set() });
      }
      const g = groups.get(key);
      const f = p.confidence === "Firm";
      g[f ? "firm" : "planned"] += p.vessels;
      if (p.units == null) g.unitsMissing += p.vessels;
      else g[f ? "firmUnits" : "plannedUnits"] += p.units;
      g.rows += 1;
      g.types.add(p.type || "not stated");
    }
    const rank = (k) => (order.includes(k) ? order.indexOf(k) : order.length);
    return [...groups.values()]
      .map((g) => ({ ...g, types: [...g.types].sort() }))
      .sort((a, b) => rank(a.key) - rank(b.key) || a.key.localeCompare(b.key));
  }

  // What has become of announcements already closed out. The Pipeline sheet
  // keeps Installed and Cancelled rows, so once there are some, this is the
  // only honest track record there is. No dates of fitting are kept, so it
  // can say how many were cancelled, not how late the rest were.
  const closed = (status) => {
    const rows = (pipeline || []).filter((p) => p.status === status);
    return { rows: rows.length, vessels: sum(rows.map((p) => ({ vessels: opt(p.vessels) }))) };
  };
  const dueNow = dated.filter((p) => p.year === thisYear);

  // Fleet size if every dated announcement up to `year` is delivered. A
  // fractional year (2027.5 = mid-2027) interpolates within that year.
  function fleetAt(year, { includePlanned = true } = {}) {
    const y0 = Math.floor(year);
    const take = (y) =>
      sum(dated.filter((p) => p.year <= y && (includePlanned || p.confidence === "Firm")));
    const recordedBy = (y) => V.filter((v) => v.year <= y).length;
    const at = (y) => (y < thisYear ? recordedBy(y) : fleetNow + take(y));
    if (year === y0) return at(y0);
    return at(y0 - 1) + (year - y0) * (at(y0) - at(y0 - 1));
  }

  return {
    thisYear,
    lastYear,
    rows,
    announcements: pending,
    fleetNow,
    recordedThisYear: V.filter((v) => v.year === thisYear).length,
    devicesNow: sum(V, "units"),
    firmVessels: sum(firm),
    plannedVessels: sum(planned),
    undatedVessels: sum(undated),
    lateVessels: sum(pending.filter((p) => p.late)),
    dueThisYear: sum(dueNow),
    dueThisYearFirm: sum(dueNow.filter((p) => p.confidence === "Firm")),
    byTech: orderBook((p) => p.technology || "Not stated", TECH_ORDER),
    byShip: orderBook((p) => (p.type ? shipBucket(p.type) : "Other"), SHIP_ORDER),
    outcomes: { installed: closed("Installed"), cancelled: closed("Cancelled") },
    unitsAnnounced: sum(dated, "units"),
    unitsMissing: dated.filter((p) => p.units == null).length,
    fleetAt,
  };
}

// Offline/first-paint aggregation, from the bundled snapshot. The dashboard
// replaces this as soon as the live fetch resolves.
export const FALLBACK_ANALYTICS = buildAnalytics(FALLBACK_VESSELS);
