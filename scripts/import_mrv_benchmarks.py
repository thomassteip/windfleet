#!/usr/bin/env python3
"""Build the EU MRV benchmarks: the control and the peer percentiles.

import_mrv.py keeps only OUR ships' reports. This script reads the same EU
files for EVERY ship in them (12,000-19,000 a year) and boils them down into
two small tables (schema: supabase/mrv_benchmarks.sql):

- mrv_control: per MRV ship type and pair of years, how fuel per nautical
  mile changed, ship by ship, across ships that reported in both years. It's
  the yardstick for "did the wind ship improve more than comparable ships?".
- mrv_peers: per one of our ships and year, its percentile for fuel per
  transport work among ships of the same type carrying a similar load.

Our own wind ships (every IMO in `vessels`) are left out of both, so a
benchmark never contains the ships it judges.

Run it after import_mrv.py, about once a year:

    python3 scripts/import_mrv_benchmarks.py --cache ../mrv_cache --dry-run
    python3 scripts/import_mrv_benchmarks.py --cache ../mrv_cache

Same credentials as import_mrv.py. --cache keeps the ~45 MB of downloads
between runs; both scripts accept it.

What these numbers are NOT: the files cover EU/EEA voyages only, and nothing
is adjusted for speed, route, weather or cargo. The control is a median of
whole ship types, not a matched twin. Say so wherever they're shown.
"""
import argparse
import bisect
import math
import os
import statistics
import sys
import tempfile
import warnings
from collections import defaultdict

import openpyxl
import requests

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from import_mrv import APP, download, fleet_imos, load_env, number, published_files  # noqa: E402

# By the end of the header text, as in import_mrv.py: 2018-2023 prefix some
# with "Annual average". "…on laden voyages" headers end differently, so the
# suffixes can't hit them.
COLS = {
    "per_nm": "Fuel consumption per distance [kg / n mile]",
    "mass": "Fuel consumption per transport work (mass) [g / m tonnes · n miles]",
    "volume": "Fuel consumption per transport work (volume) [g / m³ · n miles]",
    "dwt": "Fuel consumption per transport work (dwt) [g / dwt carried · n miles]",
}
METRICS = ("mass", "volume", "dwt")   # first one a ship reports is used
IMO, TYPE, PERIOD = 0, 2, 3

# A ratio outside this between two years is a reporting error or a ship that
# changed role (a new trade, a long lay-up), not efficiency. Left out.
RATIO_OK = (1 / 3, 3)
BANDS = (0.3, 0.6)       # peer window: cargo within ±30%, widened to ±60%
MIN_PEERS = 20
MIN_CONTROL = 20         # fewer ships than this: no control row for that type


def read_year(path, year):
    """{imo: {type, per_nm, mass, volume, dwt}} for full-year reports only."""
    warnings.filterwarnings("ignore", module="openpyxl")
    out, dup = {}, set()
    for ws in openpyxl.load_workbook(path, read_only=True).worksheets:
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
        for k, suffix in COLS.items():
            hits = [i for i, h in enumerate(hdr) if h.endswith(suffix)]
            if not hits:
                sys.exit(f"ERROR: {year} sheet '{ws.title}' has no column ending '{suffix}'.")
            col[k] = hits[0]
        for r in rows:
            if not r or not r[IMO]:
                continue
            period = str(r[PERIOD]).strip().removesuffix(".0")
            if period != str(year):          # partial reports: a part-year, skip
                continue
            imo = str(r[IMO]).strip().split(".")[0]
            if imo in out:
                dup.add(imo)
            rec = {"type": str(r[TYPE] or "").strip()}
            for k, i in col.items():
                v = number(r[i])
                rec[k] = v if v and v > 0 else None
            out[imo] = rec
    for imo in dup:          # two full reports for one ship-year: can't tell which is right
        out.pop(imo)
    return out


def quantile(sorted_vals, q):
    i = (len(sorted_vals) - 1) * q
    lo, hi = math.floor(i), math.ceil(i)
    return sorted_vals[lo] + (sorted_vals[hi] - sorted_vals[lo]) * (i - lo)


def control_rows(data, ours, source):
    years = sorted(data)
    out = []
    for b in years:
        for y in years:
            if y == b:
                continue
            by_type = defaultdict(list)
            for imo, rb in data[b].items():
                ry = data[y].get(imo)
                if imo in ours or not ry or not rb["per_nm"] or not ry["per_nm"]:
                    continue
                if rb["type"] != ry["type"]:     # reclassified: not like for like
                    continue
                ratio = ry["per_nm"] / rb["per_nm"]
                if RATIO_OK[0] <= ratio <= RATIO_OK[1]:
                    by_type[rb["type"]].append(ratio)
            for t, vals in by_type.items():
                if len(vals) < MIN_CONTROL:
                    continue
                vals.sort()
                out.append({
                    "ship_type": t, "base_year": b, "year": y, "n": len(vals),
                    "p25": round(quantile(vals, .25), 4),
                    "median": round(quantile(vals, .5), 4),
                    "p75": round(quantile(vals, .75), 4),
                    "source": source,
                })
    return out


def peer_rows(data, ours, versions):
    out = []
    for y, ships in data.items():
        # Pool per (type, metric): every non-wind ship's cargo and value.
        pools = defaultdict(list)
        for imo, s in ships.items():
            if imo in ours or not s["per_nm"]:
                continue
            for m in METRICS:
                if s[m]:
                    pools[(s["type"], m)].append((1000 * s["per_nm"] / s[m], s[m]))
                    break
        for k in pools:
            pools[k].sort()
        for imo in ours:
            s = ships.get(imo)
            if not s or not s["per_nm"]:
                continue
            m = next((m for m in METRICS if s[m]), None)
            if not m:
                continue
            cargo = 1000 * s["per_nm"] / s[m]
            pool = pools.get((s["type"], m), [])
            cargos = [c for c, _ in pool]
            for band in BANDS:
                lo = bisect.bisect_left(cargos, cargo * (1 - band))
                hi = bisect.bisect_right(cargos, cargo * (1 + band))
                peers = sorted(v for _, v in pool[lo:hi])
                if len(peers) >= MIN_PEERS:
                    break
            else:
                continue
            below = bisect.bisect_left(peers, s[m])
            out.append({
                "imo": imo, "reporting_year": y, "ship_type": s["type"], "metric": m,
                "value": round(s[m], 3), "cargo": round(cargo), "band": band,
                "n_peers": len(peers), "percentile": round(100 * below / len(peers), 1),
                "peer_p25": round(quantile(peers, .25), 3),
                "peer_median": round(quantile(peers, .5), 3),
                "peer_p75": round(quantile(peers, .75), 3),
                "source_version": versions[y],
            })
    return out


def replace(rest, hdr, table, rows, conflict):
    """Upsert every row, then delete rows this run no longer produces."""
    write = {**hdr, "Content-Type": "application/json",
             "Prefer": "resolution=merge-duplicates,return=minimal"}
    for i in range(0, len(rows), 500):
        r = requests.post(f"{rest}/{table}", headers=write, params={"on_conflict": conflict},
                          json=rows[i:i + 500], timeout=120)
        if not r.ok:
            sys.exit(f"ERROR: {table} upsert failed ({r.status_code}): {r.text[:300]}")
    keys = conflict.split(",")
    keep = {tuple(str(x[k]) for k in keys) for x in rows}
    have = requests.get(f"{rest}/{table}", headers={**hdr, "Range": "0-99999"},
                        params={"select": conflict}, timeout=120)
    have.raise_for_status()
    stale = [x for x in have.json() if tuple(str(x[k]) for k in keys) not in keep]
    for x in stale:
        requests.delete(f"{rest}/{table}", headers=hdr, timeout=30,
                        params={k: f"eq.{x[k]}" for k in keys}).raise_for_status()
    print(f"  {table}: upserted {len(rows)}, removed {len(stale)} stale")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", help="folder to keep the downloads in (default: a temp folder)")
    ap.add_argument("--env", default=os.path.join(APP, ".env.local"))
    ap.add_argument("--dry-run", action="store_true", help="compute and print, write nothing")
    a = ap.parse_args()

    rest, hdr = load_env(a.env)
    ours = set(fleet_imos(rest, hdr))
    print(f"{len(ours)} of our ships to leave out of the benchmarks")

    files = published_files()
    cache = a.cache or tempfile.mkdtemp(prefix="mrv_")
    os.makedirs(cache, exist_ok=True)
    data, versions = {}, {}
    for y in sorted(files):
        data[y] = read_year(download(files[y], cache), y)
        versions[y] = f"{y}-v{files[y]['version']}"
        print(f"  {y}: {len(data[y])} full-year reports")
    years = sorted(data)
    source = f"{versions[years[0]]}..{versions[years[-1]]}"

    control = control_rows(data, ours, source)
    peers = peer_rows(data, ours, versions)
    if not control or not peers:
        sys.exit("ERROR: empty control or peer table. Something is off; nothing written.")

    # A printed check a person can eyeball: the one-year change for the big types.
    print(f"\n{len(control)} control rows. One-year change in fuel/nm, median (ships):")
    big = sorted({c["ship_type"] for c in control if c["n"] >= 500})
    for t in big:
        cells = [f"{c['year']}: {100 * (c['median'] - 1):+.1f}% ({c['n']})" for c in control
                 if c["ship_type"] == t and c["year"] == c["base_year"] + 1]
        print(f"  {t}: " + ", ".join(cells))
    print(f"\n{len(peers)} peer rows for {len({p['imo'] for p in peers})} of our ships")
    if a.dry_run:
        print("Dry run: nothing written.")
        return
    replace(rest, hdr, "mrv_control", control, "ship_type,base_year,year")
    replace(rest, hdr, "mrv_peers", peers, "imo,reporting_year")


if __name__ == "__main__":
    main()
