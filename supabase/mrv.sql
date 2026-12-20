-- EU MRV (THETIS-MRV) annual emission reports for the WindFleet vessels.
--
-- Hand-written, NOT generated: unlike init.sql this file holds no private data
-- and is safe to commit. Run it once in the Supabase SQL editor; it does not
-- drop anything. scripts/import_mrv.py fills the table.
--
-- Keyed by IMO, never by vessels.id: ids are row positions in the workbook and
-- shift when a row is deleted (see CLAUDE.md), an IMO doesn't. A ship renamed
-- between years keeps one IMO, and `ship_name` records what it was called in
-- that report.
--
-- One row per published report. Normally that is one per ship per year, but a
-- ship that changed company mid-year has two or more "partial" reports, each
-- with its own period ("2025 (1/1 - 31/3)"). lib/mrv.js combines those.

create table if not exists public.mrv_reports (
  imo                 text    not null,
  period              text    not null,  -- "2024", or "2025 (1/1 - 31/3)" for a partial report
  reporting_year      integer not null,
  partial             boolean not null default false,
  ship_name           text,              -- as reported that year (may be a former name)
  ship_type           text,              -- MRV's own ship type, not WindFleet's
  technical_efficiency text,             -- e.g. "EEDI (4.2 gCO₂/t·nm)"
  fuel_t              numeric,           -- total fuel consumption, tonnes
  co2_t               numeric,           -- total CO2, tonnes
  co2eq_t             numeric,           -- total CO2eq, tonnes (reported from 2024 on)
  time_at_sea_h       numeric,
  fuel_per_nm_kg      numeric,           -- kg fuel per nautical mile
  fuel_per_dwt_nm_g   numeric,           -- g fuel per dwt carried per nautical mile
  source_version      text,              -- e.g. "2025-v113": which published file it came from
  imported_at         timestamptz not null default now(),
  primary key (imo, period)
);

create index if not exists mrv_reports_year on public.mrv_reports (reporting_year);

-- Same as vessels: row-level security on, no read policy. The anon key reads
-- nothing; the app reads through /api/mrv with the service key.
alter table public.mrv_reports enable row level security;
