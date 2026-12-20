#!/usr/bin/env python3
"""Import EU MRV (THETIS-MRV) emission reports for the WindFleet vessels.

The EU publishes one spreadsheet per reporting year (2018 onward) with every
ship over 5,000 GT (and, from 2025, general cargo ships of 400-5,000 GT) that
called at an EU/EEA port: fuel, CO2, time at sea, fuel per nautical mile...
This script downloads those files, keeps only the ships in our `vessels` table
(matched on IMO number), and upserts them into Supabase's `mrv_reports` table
(schema: supabase/mrv.sql).

Run it by hand, about once a year: each year's data is published around the
summer after (2025's appeared in 2026), and the files are regenerated quietly
as late reports arrive, so a re-run later in the year picks up stragglers.

    pip install openpyxl requests
    python3 scripts/import_mrv.py --dry-run          # download + match, print, write nothing
    python3 scripts/import_mrv.py                    # all years
    python3 scripts/import_mrv.py --years 2025       # just one year

Credentials: SUPABASE_URL + SUPABASE_SERVICE_KEY from the environment, else
NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_KEY from .env.local.

The figures cover voyages to, from and between EU/EEA ports only, not a ship's
whole year. They're what the operator reported, verified by a third party, but
not adjusted for speed, route or cargo.
"""
import argparse
import os
import re
import sys
import tempfile
import unicodedata
import warnings

import openpyxl
import requests

APP = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MRV = "https://mrv.emsa.europa.eu/api/public-emission-report"
UA = {"User-Agent": "windfleet-mrv-import"}

# Columns are found by the END of their header text: older files prefix some
# with "Annual average" / "Annual Total", and the 2025 file has ~110 columns
# where 2018 had ~60. A required column that isn't found stops the import
# rather than silently importing the wrong one (same rule as the build scripts).
COLUMNS = {
    "fuel_t": ("Total fuel consumption [m tonnes]", True),
    "co2_t": ("Total CO₂ emissions [m tonnes]", True),
    "co2eq_t": ("Total CO₂eq emissions [m tonnes]", False),   # 2024 onward only
    "time_at_sea_h": ("ime spent at sea [hours]", True),        # not "...through ice [hours]"
    "fuel_per_nm_kg": ("uel consumption per distance [kg / n mile]", True),
    "fuel_per_dwt_nm_g": ("uel consumption per transport work (dwt) [g / dwt carried · n miles]", True),
}
# The first columns are fixed, and both "Ship" and "Company" blocks start with
# "IMO Number" / "Name", so these go by position.
IMO, NAME, TYPE, PERIOD, EFFICIENCY = 0, 1, 2, 3, 4


def load_env(path):
    env = {}
    if os.path.exists(path):
        for line in open(path):
            if "=" in line and not line.lstrip().startswith("#"):
                k, v = line.split("=", 1)
                env[k.strip()] = v.strip()
    url = os.environ.get("SUPABASE_URL") or env.get("NEXT_PUBLIC_SUPABASE_URL", "")
    key = os.environ.get("SUPABASE_SERVICE_KEY") or env.get("SUPABASE_SERVICE_KEY", "")
    if not url or not key:
        sys.exit("ERROR: no Supabase URL/service key (environment or .env.local).")
    # New sb_secret_ keys go on the apikey header only; legacy JWTs also as Bearer.
    hdr = {"apikey": key, **({} if key.startswith("sb_") else {"Authorization": f"Bearer {key}"})}
    return url.rstrip("/") + "/rest/v1", hdr


def fleet_imos(rest, hdr):
    r = requests.get(f"{rest}/vessels", headers=hdr, params={"select": "imo,name"}, timeout=30)
    r.raise_for_status()
    rows = r.json()
    # An unauthorised key gets an empty list, not an error: treat it as one.
    if not rows:
        sys.exit("ERROR: read 0 vessels from Supabase. Wrong or unauthorised key?")
    imos = {}
    for v in rows:
        imo = re.sub(r"\D", "", str(v.get("imo") or "").split(".")[0])
        if len(imo) == 7:
            imos[imo] = v["name"]
    return imos


def published_files():
    r = requests.get(f"{MRV}/downloadable-files", headers=UA, timeout=60)
    r.raise_for_status()
    return {f["reportingPeriod"]: f for f in r.json()["results"]}


def download(f, cache):
    year, version = f["reportingPeriod"], f["version"]
    path = os.path.join(cache, f"mrv_{year}_v{version}.xlsx")
    if not os.path.exists(path):
        print(f"  downloading {year} (version {version})…")
        r = requests.get(f"{MRV}/reporting-period-document/binary/{year}/{version}",
                         headers=UA, timeout=600)
        r.raise_for_status()
        if not r.content.startswith(b"PK"):
            sys.exit(f"ERROR: the {year} download is not a spreadsheet.")
        with open(path, "wb") as fh:
            fh.write(r.content)
    return path


def number(v):
    # Cells hold numbers, "N/A", "Division by zero!" or nothing.
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def read_reports(path, year, version, imos):
    warnings.filterwarnings("ignore", module="openpyxl")
    out = []
    wb = openpyxl.load_workbook(path, read_only=True)
    for ws in wb.worksheets:              # "Full ERs" and "Partial ERs" (one sheet before 2024)
        rows = ws.iter_rows(values_only=True)
        hdr = None
        for _ in range(5):
            r = next(rows)
            if r and r[0] == "IMO Number":
                hdr = [str(c or "") for c in r]
                break
        if hdr is None:
            sys.exit(f"ERROR: no header row in {year} sheet '{ws.title}'.")
        col = {}
        for field, (suffix, required) in COLUMNS.items():
            hits = [i for i, h in enumerate(hdr) if h.endswith(suffix) and "through ice" not in h]
            if hits:
                col[field] = hits[0]
            elif required:
                sys.exit(f"ERROR: {year} sheet '{ws.title}' has no column ending '{suffix}'.")
        for r in rows:
            if not r or not r[IMO]:
                continue
            imo = str(r[IMO]).strip().split(".")[0]
            if imo not in imos:
                continue
            period = str(r[PERIOD]).strip()
            period = period[:-2] if period.endswith(".0") else period   # 2025.0 -> "2025"
            rec = {
                "imo": imo,
                "period": period,
                "reporting_year": year,
                "partial": period != str(year),
                "ship_name": str(r[NAME] or "").strip() or None,
                "ship_type": str(r[TYPE] or "").strip() or None,
                "technical_efficiency": str(r[EFFICIENCY] or "").strip() or None,
                "source_version": f"{year}-v{version}",
            }
            for field in COLUMNS:
                rec[field] = number(r[col[field]]) if field in col else None
            out.append(rec)
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--years", help="comma-separated, e.g. 2024,2025 (default: every published year)")
    ap.add_argument("--cache", help="folder to keep the downloads in (default: a temp folder)")
    ap.add_argument("--env", default=os.path.join(APP, ".env.local"))
    ap.add_argument("--dry-run", action="store_true", help="download and match, write nothing")
    a = ap.parse_args()

    rest, hdr = load_env(a.env)
    imos = fleet_imos(rest, hdr)
    print(f"{len(imos)} vessels with an IMO number in Supabase")

    files = published_files()
    years = sorted(int(y) for y in a.years.split(",")) if a.years else sorted(files)
    missing = [y for y in years if y not in files]
    if missing:
        sys.exit(f"ERROR: not published: {missing}. Published: {sorted(files)}")
    cache = a.cache or tempfile.mkdtemp(prefix="mrv_")
    os.makedirs(cache, exist_ok=True)

    reports = []
    for y in years:
        got = read_reports(download(files[y], cache), y, files[y]["version"], imos)
        ships = {r["imo"] for r in got}
        print(f"  {y}: {len(got)} reports, {len(ships)} of our ships")
        reports += got
    if not reports:
        sys.exit("ERROR: no reports matched any fleet IMO. Something is off; nothing written.")

    # Name check: a report filed under a different name is usually a rename
    # (the IMO number stays with the hull), but can mean a wrong IMO in the
    # workbook. Printed for a person to look at; nothing is changed.
    def norm(s):    # "Canopée" = "CANOPEE", "Ostro 1" = "OSTRO I"
        s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().upper()
        s = re.sub(r"\bIII\b", "3", re.sub(r"\bII\b", "2", re.sub(r"\bI\b", "1", s)))
        return re.sub(r"[^A-Z0-9]", "", s)
    seen = {}
    for r in reports:
        seen.setdefault(r["imo"], set()).add(r["ship_name"])
    odd = [(imo, imos[imo], sorted(n for n in names if n)) for imo, names in seen.items()
           if norm(imos[imo]) not in {norm(n) for n in names}]
    if odd:
        print("\nReported under another name (rename, or a wrong IMO in the workbook?):")
        for imo, ours, theirs in sorted(odd, key=lambda t: t[1]):
            print(f"  {ours} ({imo}): {', '.join(theirs)}")

    print(f"\n{len(reports)} reports for {len(seen)} ships, {years[0]}-{years[-1]}")
    if a.dry_run:
        print("Dry run: nothing written.")
        return

    write = {**hdr, "Content-Type": "application/json",
             "Prefer": "resolution=merge-duplicates,return=minimal"}
    for i in range(0, len(reports), 500):
        r = requests.post(f"{rest}/mrv_reports", headers=write, params={"on_conflict": "imo,period"},
                          json=reports[i:i + 500], timeout=60)
        if not r.ok:
            sys.exit(f"ERROR: upsert failed ({r.status_code}): {r.text[:300]}")

    # Rows that this import no longer produces for the years it covered: a ship
    # that left the fleet or changed IMO, or a partial report that was replaced.
    keep = {(r["imo"], r["period"]) for r in reports}
    r = requests.get(f"{rest}/mrv_reports", headers=hdr, timeout=60, params={
        "select": "imo,period", "reporting_year": f"in.({','.join(map(str, years))})"})
    r.raise_for_status()
    stale = [x for x in r.json() if (x["imo"], x["period"]) not in keep]
    for x in stale:
        requests.delete(f"{rest}/mrv_reports", headers=hdr, timeout=30, params={
            "imo": f"eq.{x['imo']}", "period": f"eq.{x['period']}"}).raise_for_status()
    print(f"Upserted {len(reports)} rows, removed {len(stale)} stale.")


if __name__ == "__main__":
    main()
