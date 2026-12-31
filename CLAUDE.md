# WindFleet — context for Claude Code

Market-intel web app for the global wind-assisted propulsion (WAPS) shipping fleet.
Interactive 3D globe of every WAPS vessel + an analytics dashboard. Built in public
by Thomas Steip; the goal is thought leadership and a portfolio piece, not a product.

**Thomas is new to web development.** Explain tooling in plain terms — what a command
does and why, not just the command. Don't assume familiarity with npm, git internals,
build pipelines, or React idioms.

---

## Repo layout, and the thing that surprises people

The git repo root is `windfleet-app/`. The **database and its build scripts live one
level up, OUTSIDE the repo and untracked**:

```
Wind Assisted Fleet interactive mapping/     <- NOT a git repo
├── WindFleet_database.xlsx                  <- SOURCE OF TRUTH for vessel data
├── backups/                                <- dated copies of the workbook, one per edit
├── scripts/
│   ├── build_snapshot.py                    <- xlsx -> app snapshot
│   ├── build_supabase_sql.py                <- xlsx -> supabase/init.sql
│   └── build_pipeline.py                    <- Pipeline sheet -> Forecast data
└── windfleet-app/                           <- git repo root, deploys to Vercel
```

So `git status` will never show a database edit. Back the workbook up manually before
changing it, into `backups/` as `WindFleet_database_backup_<YYYYMMDD>_pre_<what>.xlsx`;
keep only the live workbook at the top level.

## Data flow

`WindFleet_database.xlsx` (specs, hand-curated) → generated `supabase/init.sql` →
pasted into the Supabase SQL editor → the app reads it live at runtime, through its
own `/api/vessels` route (see "The table is private" below).
`data/vessels.json` is a bundled snapshot used only for first paint and offline
fallback. Live AIS position/course/heading/destination/last port are layered on by a
daily GitHub Action, which also rebuilds `public/routes.json` and commits it. Photos are
NOT live: they're curated in the workbook's `Photo URL` / `Photo Credit` columns.
(Rows without one keep an older scraped MyShipTracking photo, captioned "via
MyShipTracking"; those are other people's uploads, so replace them over time.)

After editing the workbook:

```bash
cd ..
python3 scripts/build_snapshot.py       # xlsx -> windfleet-app/data/vessels.json
python3 scripts/build_supabase_sql.py   # xlsx -> windfleet-app/supabase/init.sql
# then paste init.sql into the Supabase SQL editor and Run (it drops + recreates)
cd windfleet-app
python3 scripts/build_routes.py         # -> public/routes.json (pip install searoute)
```

`init.sql` is a generated artifact — never hand-edit it, regenerate it. It is
**gitignored** (Oct 2026): it carries every row's private Notes and the repo is public,
so committing it would publish them. Older commits still contain it.

Pasting `init.sql` replaces every row, positions included. `build_supabase_sql.py`
therefore reads the *current* positions out of Supabase (service key from `.env.local`)
and keeps whichever of live / `vessels.json` is newer per vessel. Before Oct 2026 it
used `vessels.json` alone, and one paste rolled the whole map back to 25 June. If it
prints `WARNING: falling back…`, don't paste until you've fixed the connection.

Live fields (position, photo) belong to an **MMSI**, not to a row: both build scripts
drop them when a row's MMSI is cleared or changed. Otherwise fixing a wrong identity
leaves the other ship's dot on the globe forever, since the scraper skips rows with
no MMSI and never overwrites it (Spa, Oct 2026).

Both build scripts look columns up **by header name**, and hard-fail if an expected
column is missing. Adding or reordering a column in the workbook is therefore safe; it
was not before Aug 2026, when they indexed by position and a single inserted column
would have silently shifted every field by one. Keep it that way. A new column needs
four edits: the workbook, `SHEET_FIELDS`/`FIELDS` in the two build scripts, the `create
table` block and `COLS` in `build_supabase_sql.py`, and `rowToVessel` in `lib/data.js`
(plus an entry in `lib/fields.js` if it should appear in the Data table and its export).
`Vessel Class` and `Vessel Subtype` (Oct 2026) are the latest examples:
`vessel_class` / `vessel_subtype` in Supabase, `vesselClass` / `vesselSubtype` in the app.

**Deleting a row from the workbook renumbers every vessel after it.** `id` comes from
row position, so removing one ship shifts all the ids below it up by one — and
`public/routes.json` is keyed by `id`. If you delete a row and don't rebuild the routes,
each shifted vessel silently draws *another ship's* voyage line, in that ship's
technology colour. It happened in Sep 2026: dropping "Ilha de Tinhare" (id 92) moved 20
vessels, and four of them ended up with tracks terminating thousands of km from the
actual ship. Since Oct 2026 the daily Action rebuilds `routes.json` from **live Supabase**, so
after you paste a new `init.sql` the routes re-key themselves within a day. To fix it
immediately after a row deletion, run the Action by hand (Actions tab → Refresh vessel
positions → Run workflow), or locally:

```bash
python3 scripts/build_routes.py       # -> public/routes.json, keyed to the NEW ids
```

To check: the last point of a vessel's `travelled` leg (the last point of its last
piece) should sit on its current lat/lng — that's how the corruption was caught, and
it's cheap to re-verify.

Pushing to `main` deploys the front end to Vercel but does **nothing** to the database.
Supabase is updated only by running the SQL by hand. Forgetting this step is the single
easiest way to ship a build that looks stale — and after an id shift it's worse than
stale, because a fresh `init.sql` against an old `routes.json` is what actually triggers
the wrong-route bug above.

### EU MRV emissions (Dec 2026)

A second table, `mrv_reports`, holds the EU MRV (THETIS-MRV) annual reports for our
ships: fuel, CO₂, time at sea, fuel per nautical mile, one row per published report.
Schema in `supabase/mrv.sql` (hand-written and committed: it's public data, no Notes).
`init.sql` never touches it. It is filled by `scripts/import_mrv.py`, run **by hand
about once a year** (each year's data appears the summer after, and late reports keep
trickling into the files, so a re-run in the autumn is worth it). Try `--dry-run` first.
The EU files download with plain HTTP, no login: the script finds the latest version
of each year itself.

- Keyed by **IMO + period, never by `vessels.id`**, so a workbook row deletion can't
  shift it. A ship that changed company mid-year has several "partial" reports for
  that year; `lib/mrv.js` combines them (fuel per nm recomputed over the combined
  distance, not averaged).
- The card reads it through `/api/mrv` (service key, CDN-cached a day), fetched once
  per page load by `useMrv()`. No bundled fallback: if it fails the block just
  doesn't show.
- What the figures are: EU/EEA voyages only, as reported and verified, **not adjusted
  for speed, route or cargo**. The card shows raw figures and claims no saving; a
  before/after or savings estimate belongs with the Performance work, and needs a
  control: compare the ship's change in fuel per nm (last full year before fitting
  → first full year after) with the median change of every MRV ship of the same
  MRV ship type over the same two years. Dec 2026 first pass: 12 ships had such a
  pair, median −6% against the control, 8 of 12 improved, very wide spread.
- Licence: EMSA's site terms allow reproduction "provided the source is acknowledged"
  (emsa.europa.eu/disclaimer.html, checked Dec 2026). Both the card and the dashboard
  chart name and link EMSA THETIS-MRV; keep that credit wherever MRV figures appear.
- Dashboard (Dec 2026): "Fuel per mile around fitting" and "Change per ship", in
  `components/analytics/MrvCards.jsx`, derived by `mrvFit(keep)` inside
  `buildAnalytics(fleet, mrv)` and following the cross-filter. A ship counts only with a
  full-year report the year BEFORE and AFTER its `Installed Year`; it's indexed to the
  year before = 100 and judged against `mrv_control` for its MRV type over the same two
  years (the fitting year is drawn, never judged). Ships whose average speed (distance /
  hours at sea) moved > 8% are flagged, because slowing down cuts fuel per mile with no
  wind at all. A wrong `Installed Year` in the workbook silently moves a ship's "before"
  and "after": that column matters more now. (It replaced a CO₂-tonnes-per-year bar
  chart that mostly showed how many ships reported each year.)
- Vessel card (Dec 2026): the MRV block has a Chart / Years toggle. Chart = the ship's
  fuel per nm by year against comparable ships started from its year-before-fitting
  figure (median and middle half), then two sentences: its before/after (with speed,
  flagged > 8%) and its latest `mrv_peers` percentile (share of similar-load ships that
  burned LESS, so lower is better). The before/after is `fitFor()` in `lib/mrvFit.js`,
  the one function the dashboard's `mrvFit` also uses: never compute it twice. Watch
  thin base years: Pyxis Ocean's 2022 had only 211 h at sea in EU waters, which makes
  its "before" high.
- Maker pages (Dec 2026): `components/MakerMrv.jsx`, under each profile (side and full
  width). Ship by ship only: the same dot-and-line before/after rows as the dashboard
  (`mrvShips()` in `lib/analytics.js`, which the dashboard's `mrvFit` uses too), plus how
  many of its ships report. The peer percentiles were tried there and dropped (Dec 2026,
  Thomas's call): they stay on the vessel card only. **No maker-level average or headline
  number**: it would let makers be ranked against each other (see Domain rules).
- `/api/mrv` returns `{ reports, control, peers }` in one CDN-cached response, reading
  Supabase in pages of 1000 rows (its cap; `mrv_control` grows yearly). `lib/mrv.js`
  indexes it; `imoKey`/`controlKey` live in `lib/imo.js`, a plain module, because
  `lib/mrv.js` is `"use client"` and the server-rendered maker pages import
  `lib/analytics.js`.
- **Benchmarks (Dec 2026)**: `scripts/import_mrv_benchmarks.py` reads the same files
  for EVERY ship (12-19k a year) and writes two small tables (`supabase/mrv_benchmarks.sql`).
  Run it after `import_mrv.py`; pass both the same `--cache` folder so the ~45 MB of
  downloads happen once. Our own ships are left out of both tables.
  - `mrv_control` (ship_type, base_year, year): median and quartiles of the ship-by-ship
    ratio of fuel per nm between two years, across ships of that MRV type that reported
    a full year in both. It's the "comparable ships" yardstick for a before/after.
    Ratios outside 1/3-3 are dropped as reporting errors; types with < 20 ships get no row.
  - `mrv_peers` (imo, reporting_year): our ship's percentile for fuel per transport work
    among same-type ships carrying a similar load. The files hold **no deadweight**:
    size is the average cargo carried (fuel per nm × 1000 / fuel per transport work),
    peers within ±30% (±60% if < 20). That proxy is cargo, not capacity (~40-80% of dwt),
    and it penalises light, bulky cargo (Ville de Bordeaux carries ~570 t on 5,200 dwt):
    say so where it's shown. Passenger and ro-pax ships report per passenger: no row.
  - Dec 2026 check: the 12 ships with a year either side of fitting changed fuel per nm by
    a median −5.8% net of their control; 8 of 12 improved. MRV ship types are MRV's own
    and can differ from ours (Atlantic Orchard is a "General cargo ship" in MRV).
- The importer prints ships whose reports carry another name. Usually that's a
  rename (the IMO stays with the hull: Gagat was Maersk Pelican, the first rotor
  tanker), but it is also how a wrong IMO in the workbook shows up. Look, don't
  "fix" automatically. Checked Dec 2026: Maersk Trieste reports as MAERSK TACOMA
  and Maersk Tahiti as MAERSK TANGIER. Both are renames (same IMO; Tahiti was also
  reflagged DK → SG, so its MMSI changed), not wrong IMOs.

## THE RULE: one source of truth for the fleet

**Never import `data/vessels.json` anywhere except `lib/data.js`.**

In Aug 2026 the analytics page showed 102 vessels while the map showed 104. It wasn't a
counting bug: `lib/analytics.js` computed every export at module load from the bundled
snapshot, while `FleetExplorer` fetched live from Supabase. The snapshot had gone stale,
so *every chart on the dashboard* was drawing the wrong fleet — the KPI just happened to
be the visible symptom.

The fix, and the invariant to preserve:

- `lib/analytics.js` exports `buildAnalytics(fleet)` — a pure function of the array you
  hand it — plus `FALLBACK_ANALYTICS` for first paint only.
- `AnalyticsDashboard` takes an optional `vessels` prop. `FleetExplorer` passes its live
  fleet down (no second fetch). If it's ever rendered on its own without one, it fetches
  for itself via the same `fetchVessels()`.
- Adding a chart means deriving it **inside** `buildAnalytics`. Don't reach for the JSON.

## Stack

Next.js 14 (App Router, JS not TS) · Tailwind · Supabase (private table, read through
`/api/vessels`) · MapLibre GL (globe projection) · Recharts · deployed on Vercel.

### The table is private (Oct 2026)

`vessels` has row-level security on and **no read policy**, so the anon key reads
nothing. The browser never talks to Supabase: `fetchVessels()` calls
`app/api/vessels/route.js`, which reads with `SUPABASE_SERVICE_KEY` and decides what
leaves the server (Notes stay private; only a `needs_verify` flag goes out). Vercel's
CDN caches the response for an hour, so Supabase sees ~1 request an hour whatever the
traffic, and a fresh `init.sql` paste can take up to an hour to show. If the route fails
the app falls back to the snapshot, as before.

- The service key can **write and delete**. It must never get a `NEXT_PUBLIC_` name
  (those are copied into every visitor's browser); `next.config.js` fails the build if
  one does. Use it only in route files, never in `lib/` or `components/`.
- Use a **secret key** (`sb_secret_…`, Settings → API Keys), not the legacy
  `service_role` JWT, which Supabase deprecates by end of 2026. Secret keys go on the
  `apikey` header only (as `Authorization: Bearer` they fail as an invalid JWT); every
  caller here sends Bearer only for legacy keys, so either kind works. One secret key
  per place it's used means a leak forces one rotation, not three.
- It's needed in three places: Vercel's environment variables (Production and
  Preview), `.env.local` for the local scripts, and GitHub Actions secrets.
- An unauthorised key gets an **empty list, not an error**, from Supabase. Every script
  that reads the table treats zero rows as a failure for that reason; keep it so.
- Notes never reach the browser. The route and the snapshot `data/vessels.json` (bundled
  into the browser JS) both carry only a `needsVerify` flag; `build_snapshot.py` and
  `export_vessels.cjs` write that, not the Notes. Keep it that way in any new builder.

`next` is pinned at 14.2.35 deliberately — bump with care.

- `app/` — every route renders the explorer: `/` plain globe; `/analytics`, `/makers`,
  `/makers/<slug>`, `/data`, `/forecast` open it with that panel showing
- `components/` — `FleetExplorer` (state owner), `GlobeView`, `FilterPanel`, `VesselCard`,
  `VesselSearch`, `MakerPanel`, `PanelBar` (the shared panel top bar)
- `components/analytics/` — `AnalyticsDashboard`, `RibbonChart`, `ChartTip`;
  `components/forecast/ForecastPanel.jsx`
- `lib/` — `data.js` (Supabase + fallback), `mrv.js` (EU MRV reports), `analytics.js`, `makers.js` (maker websites),
  `chart.js`, `theme.js`, `wind.js` (+ `windWash.js`, `windParticles.js`), `ports.js`

Navigation (Oct 2026): a fixed rail down the right edge lists the sections (Analytics,
Makers, Data, Forecast, and Performance greyed out as a deliberate public teaser); on phones it's
a bottom tab bar. Each panel opens beside the rail at full window height, and every panel
has its own address, kept in step by `FleetExplorer` (`goTo`/`viewFromPath`), so the
browser's Back button closes panels. A new section needs a rail entry, a route and a
`viewFromPath` case. `AnalyticsDashboard` has two widths, side panel and full width (which
hides the header): check both after touching it.

Forecast (Oct 2026): the announced order book, not growth scenarios. The workbook's
**`Pipeline` sheet** lists installations announced but not fitted yet (one row per ship or
group: vessels, units, expected year, Firm/Planned, Pending/Installed/Cancelled, source URL).
`scripts/build_pipeline.py` (one level up, like the other build scripts) turns it into
`data/pipeline.json`, **without the Notes** (only a `needsVerify` flag): the file is bundled
into the browser and the repo is public. There is no Supabase table: commit and push the
JSON to publish a change. `buildForecast(fleet, pipeline)` in `lib/analytics.js`
adds each Pending row in its expected year on top of the recorded fleet; late rows count in
the current year, undated rows are listed but not charted. **Firm** means signed or publicly awarded (a tender
won, ship and wind system named). An owner's published fleet target counts as
**Planned** (Thomas, Dec 2026), net of ships already in `Fleet` or in other Pipeline rows:
MOL's 25 Wind Challenger ships by 2030 is a row of 13, to be lowered by one each time MOL
announces a ship. Its 80 by 2035 is not counted. Pipeline rows are **never** part
of the fleet: nothing that counts vessels may read them, and `pipeline.json` is imported only
by `lib/data.js`, same rule as `vessels.json`. When an announced ship is fitted, add it to
`Fleet` and set its Pipeline row to Installed, by hand. Before Oct 2026 this panel grew
installs at a fixed 10/25/45% a year; don't bring that back. Keep the method stated on the
page, in plain words, in step with the code. Firm is drawn solid and Planned **hatched**
everywhere on the panel (charts, breakdown bars, list markers): keep that pairing. The
"Announced orders detail" card (`byTech`/`byShip` from `buildForecast`, ship types via the same
`shipBucket` as the dashboard) is also the panel's filter: clicking a row re-runs
`buildForecast` on that slice of fleet and pipeline; outlooks always stay whole-fleet. The
"Order status detail" card states only what the data shows (due this year, late, unconfirmed,
Installed/Cancelled counts). There is no slippage or cancellation rate: the Pipeline sheet
has no fitted dates to measure one, so don't invent one; units missing at source stay
"not stated", never guessed. The panel's tech focus is local; it doesn't drive the globe,
since announced ships have no position. Published outlooks live in `lib/outlooks.js`:
only figures read at their source, with what they count (vessels vs installed systems)
and what they assume. CE Delft's 2017 range is a market potential in systems, not a ship
forecast; don't present it as one.

## Design system

Set in June 2026, don't drift from it:

- Type: IBM Plex Mono for the wordmark and **all numbers/data**; IBM Plex Sans for labels.
- Wordmark: lowercase `windfleet`, two-tone monochrome (bright "wind", muted "fleet"),
  no coloured accent.
- Light **and** dark themes, toggle in the header, persisted to `localStorage` key
  `wf-theme`, no-flash script in `layout.jsx`. Tailwind darkMode selector is
  `[data-theme="dark"]`.
- Colours are CSS-variable RGB channels in `globals.css` mapped to tokens
  (ink/panel/edge/muted/fg/accent). **Use `text-fg`, never `text-white`.**
- Palette is IEA "pop" categorical, in `lib/theme.js` as `POP`. `TECH_COLORS`:
  Rotor=cyan, Suction=orange, Wing=green, Soft Sail=rose, Kite=yellow.
- Charts are cross-filtered: clicking a technology fades non-matching segments across
  the tech-based charts, and highlights the matching dots on the globe.

## Domain rules

A **WAPS vessel** = any vessel in commercial service (cargo or fare-paying passenger)
fitted with a wind propulsion device, at any size — 292 dwt sail-cargo through VLOC,
rotor/suction/wing/rigid/kite/soft-sail rigs, wind as main or assisting propulsion.
Excluded: private yachts, sail-training vessels, naval ships, pure R&D demonstrators,
and anything on order until the system is **physically installed**.

`Vessel Type` has **seven** values (Oct 2026): Tanker, Gas Carrier, Bulk Carrier, General
Cargo, Container, Ro-Ro, Passenger — what the ship carries, not how it's propelled. The
old names map as Cement Carrier → Bulk Carrier, Wind Ship and Heavy Lift → General Cargo,
Ropax and Cruise → Passenger; `normaliseType` in `lib/data.js` applies that map to
Supabase rows and the snapshot, so data still in the old names (Supabase until the new
`init.sql` is pasted) lands in the right place. `SHIP_TYPES` in `lib/analytics.js` is the fixed order everywhere. The charts
use `SHIP_ORDER`/`shipBucket`, the same six types plus "Other": Container (one ship) folds
into Other on charts only, until there are enough to see; give it a bucket and a validated
colour (`SHIP_COLORS` in `lib/theme.js`, re-run the dataviz validator) when that changes.

`Vessel Class` = the size or market class within the type (Kamsarmax, MR (MR2), Aframax /
LR2, VLGC, Ro-Pax ferry…). A **curated** workbook column, not derived in code: dimensions
can override dwt (Kamsarmax is a 229 m LOA limit, Panamax a 32.31 m beam), and sources
disagree on band edges, so a person decides. **Leave it blank rather than guess**; the app
shows a blank as "Class not set", never hides it. The definitions, band edges and sources
are in `drafts/overnight-20261014/ship_taxonomy_review.md` (section 2). Key edges: bulk by
dwt (Mini-bulker < 10k, Handysize 10-40k, Handymax 40-50k, Supramax 50-60k, Ultramax
60-65k, Panamax/Kamsarmax by beam and LOA, Post-Panamax beam > 32.31 m, Capesize 120-185k,
Newcastlemax ~185-220k, VLOC ≥ 220k); tankers by dwt (Small < 10k, Intermediate 10-25k,
MR1 25-40k, MR2 40-55k, LR1 55-80k, Aframax/LR2 80-125k, Suezmax 125-200k, VLCC 200-320k);
gas carriers by cbm (small < 15k, VLGC ≥ 60-70k, LNG classes separate); container by TEU;
general cargo in WindFleet's own plain dwt bands (`GC < 5k dwt` … `GC ≥ 20k dwt`, cut at
CII's 20k), labelled as ours; Ro-Ro and Passenger are functional (PCTC, Ro-Ro cargo, Ro-Lo;
Ro-Pax ferry, Cruise, Expedition cruise) since no public size ladder exists. Classes are
always listed up the ladder, never A to Z or by count: the order lives in one constant,
`CLASS_LADDER` in `lib/analytics.js`, matched on the exact workbook strings. A new class
name needs adding there (unknown names still work, sorted after the ladder). The filter
panel goes type first, then class within each picked type (`classKey` = "Type|Class",
because "Panamax" is both a bulker and a tanker class); the dashboard lists a picked
type's classes (`CLASSES_BY_SHIP` from `buildAnalytics`).

`Vessel Subtype` = a third, optional level: what the ship carries within its type.
Tanker: Crude, Products, Chemical/products, Chemical, Fruit juice; Gas Carrier: LPG,
Ethylene/LPG, LNG, LCO2; Bulk Carrier: Cement, Ore, Combination; General Cargo:
Multipurpose, Heavy lift, Sail cargo, Nuclear fuel, Passenger/general cargo; Ro-Ro and
Passenger have none. About half the fleet has one (58 of 121 rows, Oct 2026). **Leave it
blank rather than guess.** It shows on the vessel card (its own quieter line), in search
and as a Data table column; there is no subtype filter or chart, and a blank is simply
not shown (unlike class, a missing subtype isn't a gap worth flagging).

**A ship can have two wind systems** (Dec 2026). Harmony Winds carries a MOL Wind
Challenger plus two Anemoi rotors. The second goes in the optional workbook columns
`WAPS Technology 2`, `WAPS OEM 2`, `OEM Country 2`, `Units Installed 2`, `System Size 2`,
`System Size Unit 2` (`technology2`, `oem2`… in the app), blank on every other ship. Such a
ship counts once in fleet totals but under BOTH makers and BOTH technologies, so the
technology figures can add up to more than the fleet (the dashboard says so); its devices are
split by system. Never test `v.technology` or `v.oem` directly to count or filter: use
`systemsOf` / `hasTech` / `techsOf` in `lib/systems.js`. The dot and route colour are system
1's. Use the columns only for two different systems, never to split one maker's units.

`Operator` = the charterer where known (owner + charterer is the pair worth showing),
otherwise the commercial manager.

`Installed Year` = the year the system was fitted, not the year the deal was announced.
`Installation Type` = **Newbuild** if the system was fitted at build or within about a
year of delivery, even at a different yard; **Retrofit** only for a ship that had been
in service longer than that. `System Size` for soft sails is the sail area in m².
`Status` enum is Active / Removed / Decommissioned. Non-Active rows are filtered out
everywhere (`isActive` in `lib/data.js`); two rows are Removed as of Oct 2026.

`Build Yard` = who built the hull. `Install Yard` = who physically fitted the wind
system: the yard if known, otherwise the port where it was done. For most newbuilds these
are the same yard (the rig goes on during construction); for retrofits they usually
diverge. Where they differ the gap is the interesting signal, and it can happen on a
newbuild too: Baltic Timber was built at Damen Yichang and fitted at Damen Shiprepair
Harlingen within a year of delivery, so it counts as a Newbuild (see `Installation Type`).
Coverage is deliberately partial (10 of 112 as of Aug 2026): **leave a yard blank rather
than guessing.** Honest gaps beat invented yards.

**Makers are never ranked** (Oct 2026 decision): no leaderboards, ranks, market shares
or size-ordered maker lists anywhere. Makers are listed A to Z and a profile states only
that maker's own facts. Per-maker figures come from `buildAnalytics` (`MAKERS`); maker
websites are hand-curated in `lib/makers.js`, checked by loading each page (leave one out
rather than guess). A maker's name is the workbook's `WAPS OEM` value, so renaming a maker
is a workbook edit plus a rebuild, not a code change.

Rows whose Notes contain `VERIFY` have unconfirmed data — usually a missing IMO or an
inferred spec. Don't treat them as settled, and don't silently "clean" them.

Vessels with no IMO/MMSI are skipped by the position scraper, so they render no globe
dot. They still count in every total — that's intended, not a bug.

## Gotchas

- **Voyage lines: the travelled leg is the real AIS track, not a guess** (since Oct
  2026). `build_routes.py` pulls each ship's Open Waters track since its previous port
  stop (max 30 days; Open Waters keeps only ~6 weeks), fills receiver gaps over 100 km
  with `searoute` and flags them `inferred` (drawn fainter). Before that it was a
  searoute guess from the `last_port` column, which goes stale whenever the 48 h port
  detection misses a call: every travelled line over 5,000 km was invented that way.
  Don't go back to it. Mid-ocean coverage is thin, so most of the *distance* is
  inferred; that's honest. Gap fills have no detour limit (Chile → River Plate is 3.3×
  the straight line, via Cape Horn); the planned leg does (3×), and is skipped for
  positions older than 14 days. Routes show only for the hovered/selected ship.
- The globe's rendered land/coastlines come from the CARTO vector-tile basemaps, not
  from GeoJSON polygons — that's what keeps them crisp at any zoom with no freeze.
  `world-atlas/land-110m.json` in `lib/windParticles.js` is a separate, invisible thing:
  a coarse land/ocean mask, rasterised once to 0.25°, used only to keep the wind
  particles at sea.
- The Wind layer has two data sources, picked with the Live/Average switch
  (`FleetExplorer`'s `windVariant` state, passed to `GlobeView` and `lib/wind.js`'s
  `loadWind(variant)`): "Live" reads `public/wind.json`, refreshed from NOAA's GFS 10m
  wind analysis (free, no API key, straight from NOMADS) twice daily by
  `scripts/fetch_gfs_wind.py` via `.github/workflows/refresh-wind.yml`. "Average" reads
  `public/wind-avg.json`, a static 1995-2025 ERA5 climatology from
  `scripts/fetch_era5_wind.py` (run by hand, needs a free CDS API key — see the script's
  docstring; it changes rarely enough that it isn't automated). Same JSON schema, both
  files — don't let that fool you into thinking they're kept in sync automatically, they
  aren't and shouldn't be. Both the particles and the speed wash read whichever file is
  currently selected.
- **The wind layer is one toggle** (Oct 2026): a static speed-colour wash plus white
  animated particles (dark ink in the light theme), Windy-style. The particles are
  deliberately uncoloured: colour already says how strong, motion says which way, and
  coloured particles over a coloured wash read as noise. They're a MapLibre custom
  WebGL layer in `lib/windParticles.js` that projects with MapLibre's own shader
  prelude, so they stay pinned to the globe while it spins and the far side is clipped.
  Trails are each particle's last few positions redrawn every frame, not a faded copy
  of the previous frame: fading a framebuffer would darken the wash and smear whenever
  the camera moves. Particles spawn at random screen pixels, so density is per pixel of
  visible sea and rises as you zoom in (capped by `MAX_LIVE`). Hidden, the layer costs
  nothing: MapLibre doesn't call its `render()`.
- **The speed wash is a WebGL mesh too** (`lib/windWash.js`), not an image source.
  The Mercator image it replaced left an empty disc at each pole (Mercator stops at
  85°) and drew a seam down the mid-Pacific: it was stretched over exactly -180..180
  although the grids start at -179.75 (GFS) / -177.5 (ERA5), and its two edges were
  never blended. The mesh starts at the grid's own `lon0`, the texture repeats column
  0 after the last one, and it runs to ±89.999°. Keep those three things if you touch
  it, or the seam and the hole come back.
- **The two wind files store their rows in opposite order**, and it is not cosmetic:
  `wind-avg.json` starts at +90 and steps south (`dlat` negative), `wind.json` starts at
  -90 and steps north (`dlat` positive). Anything that treats row 0 as a fixed hemisphere
  renders one of them upside down — which is exactly what the old `buildWindSpeedDataURL()` did
  until Sep 2026, painting the Southern Ocean's winds over the Arctic whenever you picked
  "Live". Derive direction from the sign of `dlat`; never assume. It hid for a while
  because the toggle defaults to "Average", the one that happened to match.
- **Mean wind SPEED is not the length of the mean u/v vector**, and conflating them
  understates every variable-wind region. Where direction varies the components cancel:
  the mid South Atlantic averages to a 0.22 m/s *vector* despite being windy almost
  always (live GFS read 6.87 m/s at the same spot). Averaging the monthly vectors only
  reaches 1.91 m/s, because monthly means have already smoothed out the daily variation.
  So `wind-avg.json` carries a separate `speed` array from ERA5's own `si10`
  (`10m_wind_speed`), which averages the HOURLY speeds — `u`/`v` are kept purely for the
  prevailing direction. `cellSpeed()` in `lib/windWash.js` (the wash) and `makeSampler()` in
  `lib/windParticles.js` (particle speed) read `speed` when a grid has
  it and falls back to `hypot(u, v)` otherwise, which is correct for Live: a single GFS
  instant has no distinction to make. Don't "simplify" that fallback away, and don't drop
  `10m_wind_speed` from the CDS request — before this split, the 0.5 m/s arrow cutoff was
  silently blanking 803 ocean cells that aren't remotely calm.
- `app/globals.css` line 1 `@import`s Google Fonts. In a sandboxed shell with no network
  this makes `next build` hang forever at ~0% CPU with no error. Build on a machine with
  real network access.
- Positions come from **Open Waters AIS** (openwaters.io, a volunteer receiver
  network with a real API: no scraping), via `scripts/refresh_positions.py` in the daily
  Action, which patches Supabase by row `id` with the service key. It replaced scraping
  in Oct 2026: MyShipTracking put a Cloudflare bot check on every page around 27 Sep,
  the old script got 0/113 positions yet exited 0, and the Action stayed green for a
  week while the map froze. The script now **exits 1 if under half the fleet comes
  back**. Don't weaken that check: a red ✗ is the only alarm there is.
- `position_updated` is AIS's own `seen` time (when the message was heard), not when the
  job ran, and the card shows it as "Last seen N days ago". Coverage is dense near
  Europe/N. America, thin mid-ocean, so ~20 ships routinely read a week or more old.
  That's honest, not a bug. When a fix arrives, every field in it is written, empty
  ones too, so a fresh position is never paired with a stale status or destination.
- `build_routes.py` makes one Open Waters request per ship (~120) right after the
  positions step, so it is the one that hits the rate limit. It retries 429/5xx with
  backoff (honouring `Retry-After`, 15 min total budget) and prints failures by HTTP
  status. If it still goes red, that status line says why (Dec 2026: 24/119 answered,
  with no status logged).
- `python3 scripts/refresh_positions.py --dry-run` fetches and prints everything
  without writing (falls back to the service key in `.env.local`). Run it first when
  something looks off.
- AIS has no "last port". It's **detected**: the latest moment in the past 48 h the
  ship sat still within 15 km of a known port. Destination is crew-typed free text,
  usually a LOCODE in some spelling ("BE ANR", "DE HAM >> NL RTM"); `scripts/portlib.py`
  parses it. Port coordinates: `lib/locodes.js` (curated, wins) > `data/ports.json`
  (~13k seaports from UN/LOCODE + NGA World Port Index, built rarely by
  `scripts/build_ports.py`) > `lib/ports.js` names. Many big ports have no coordinates
  in the open data; the refresh prints them as "Unplaced destination codes". Add those
  to `lib/locodes.js` by hand. `data/ports.json` is for scripts only: never import it
  in the browser (~480 KB).
- LOCODEs matter because port NAMES are ambiguous: "NEWCASTLE" is both Australia and
  the Tyne, and `lib/ports.js` has a single entry pointing at Australia. `resolvePort()`
  tries the LOCODE first, so filling those columns is what makes voyage lines correct
  rather than usually-correct.
- `.env.local` (gitignored) holds the Supabase URL and `SUPABASE_SERVICE_KEY`, for the
  local scripts. The service key is also in Vercel and GitHub Actions secrets. Never
  commit it.

## Open ideas, not yet built

Planned next, in rough order:

- **`/data` raw table.** Every vessel, every column, sortable, with CSV export. Reads
  the same `fetchVessels()` as everything else — see THE RULE above. Open question:
  gating part of it (full export, or the unpublished columns) behind a sign-in or a
  request form. Since the table went private (Oct 2026) the `/api/vessels` route is
  the only way in, so gating means checking a sign-in or API key there.
- **Literature and results.** A place for published performance and fuel-saving results —
  sea-trial reports, class society studies, OEM claims — linked to the vessels and OEMs
  they measure. Provenance matters more than the number here: whose figure, measured how,
  over what route. Needs a source table of its own; it does not belong in the vessel
  workbook.

Looser, unscheduled: back-filling the yard columns across the fleet (yard league table) ·
OEM locations on the map · flat 2D map toggle alongside the globe · alluvial
Technology→ship-type chart · handling vessels that installed then uninstalled (planned as
a `Removed Year` column + cumulative-ever-installed vs currently-active).
