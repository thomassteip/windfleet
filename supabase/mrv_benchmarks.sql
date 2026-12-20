-- EU MRV benchmarks: what the REST of the MRV fleet did, so a wind ship's
-- figures can be read against comparable ships. Filled by
-- scripts/import_mrv_benchmarks.py from the same public EU files as
-- mrv_reports (see supabase/mrv.sql).
--
-- Hand-written, NOT generated, and safe to commit: public EU data only.
-- Run once in the Supabase SQL editor; it drops nothing.
--
-- Our own wind ships are never counted as peers or in the control: a
-- benchmark that contains the ships it judges would flatter them.

-- 1. Control: how fuel per nautical mile changed between two years for
--    ships of one MRV ship type, measured ship by ship. Only ships with a
--    full-year report in BOTH years count, so a change in which ships report
--    can't move it. `median` is the median of (fuel/nm in `year`) /
--    (fuel/nm in `base_year`); 0.95 = 5% less fuel per mile.
--    View 1 reads the row with base_year = the year before a ship was fitted.
create table if not exists public.mrv_control (
  ship_type   text    not null,      -- MRV's own ship type, e.g. "Bulk carrier"
  base_year   integer not null,
  year        integer not null,      -- may be before base_year (pre-trend)
  n           integer not null,      -- ships counted
  p25         numeric not null,
  median      numeric not null,
  p75         numeric not null,
  source      text,                  -- e.g. "2018-v275..2025-v116"
  primary key (ship_type, base_year, year)
);

-- 2. Peers: where one of OUR ships sits among MRV ships of the same type
--    carrying a similar load, in one year. The files hold no deadweight, so
--    size is the average cargo carried (fuel per nm / fuel per transport
--    work); peers carry within ±30% of it (widened to ±60% when fewer than
--    20 qualify). Lower fuel per transport work = more efficient, so a
--    percentile of 18 means 18% of peers did better.
--    Passenger ships and ro-pax report per passenger, not per tonne: no row.
create table if not exists public.mrv_peers (
  imo             text    not null,
  reporting_year  integer not null,
  ship_type       text    not null,  -- MRV's own ship type that year
  metric          text    not null,  -- "mass" (g/t·nm), "volume" (g/m³·nm) or "dwt" (g/dwt carried·nm)
  value           numeric not null,  -- our ship's figure in that metric
  cargo           numeric not null,  -- average cargo carried, in the metric's unit (t or m³)
  band            numeric not null,  -- 0.3 or 0.6: how wide the peer window was
  n_peers         integer not null,
  percentile      numeric not null,  -- share of peers with a LOWER value, 0-100
  peer_p25        numeric not null,
  peer_median     numeric not null,
  peer_p75        numeric not null,
  source_version  text,
  primary key (imo, reporting_year)
);

-- Same as the other tables: row-level security on, no read policy. The app
-- reads through a route with the service key.
alter table public.mrv_control enable row level security;
alter table public.mrv_peers enable row level security;
