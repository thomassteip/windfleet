"use client";

import { useEffect, useState } from "react";
import { imoKey } from "./imo";

export { imoKey };

// EU MRV emission reports, read through /api/mrv. Keyed by IMO number, never by
// vessel id (ids shift when a workbook row is deleted; an IMO stays with the
// hull through renames).
//
// Fetched once per page load, the first time a card asks, and shared by every
// card after that. If the route fails the cards simply show no MRV block:
// there's no bundled fallback, since this is supplementary yearly data.

let request = null;

function loadAll() {
  if (!request) {
    request = fetch("/api/mrv")
      .then((r) => (r.ok ? r.json() : []))
      .then((rows) => byImo(Array.isArray(rows) ? rows : []))
      .catch(() => new Map());
  }
  return request;
}

const num = (v) => (v === null || v === undefined || v === "" ? null : Number(v));
// "EEXI (5.34 gCO₂/t·nm)" -> { kind: "EEXI", value: 5.34 }. "Not Applicable",
// blanks and zeros (a placeholder some operators file) give null.
export function parseEfficiency(text) {
  const m = /^\s*(EEDI|EEXI|EIV)\s*\(\s*([\d.]+)/i.exec(String(text ?? ""));
  const value = m ? Number(m[2]) : 0;
  return value > 0 ? { kind: m[1].toUpperCase(), value } : null;
}


// One entry per ship per year, newest first. A ship that changed company during
// a year has two or more partial reports for it: totals add up, and fuel per
// nautical mile is recomputed over the combined distance (each report's
// distance = its fuel / its fuel per nm), not averaged.
export function byImo(rows) {
  const groups = new Map();
  for (const r of rows) {
    const key = `${r.imo}|${r.reporting_year}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  const out = new Map();
  for (const reports of groups.values()) {
    // A full-year report, when there is one, is the whole story.
    const full = reports.find((r) => !r.partial);
    const use = full ? [full] : reports;
    const sum = (f) =>
      use.every((r) => num(r[f]) === null) ? null : use.reduce((s, r) => s + (num(r[f]) || 0), 0);
    const fuel = sum("fuel_t");
    let nm = 0;
    for (const r of use) {
      const f = num(r.fuel_t), k = num(r.fuel_per_nm_kg);
      if (f > 0 && k > 0) nm += (f * 1000) / k;
    }
    const entry = {
      year: Number(use[0].reporting_year),
      partial: !full,
      names: [...new Set(use.map((r) => r.ship_name).filter(Boolean))],
      fuelT: fuel,
      co2T: sum("co2_t"),
      hoursAtSea: sum("time_at_sea_h"),
      fuelPerNm: nm > 0 ? (fuel * 1000) / nm : null,
      efficiency: use.map((r) => parseEfficiency(r.technical_efficiency)).find(Boolean) || null,
    };
    const imo = imoKey(use[0].imo);
    if (!out.has(imo)) out.set(imo, []);
    out.get(imo).push(entry);
  }
  for (const list of out.values()) list.sort((a, b) => b.year - a.year);
  return out;
}

// Every ship's years (Map of IMO -> years, as byImo gives), or null while
// loading. Same single request as useMrv: the dashboard and the cards share it.
// An empty Map means the route failed; the dashboard then hides its MRV chart.
export function useMrvAll() {
  const [all, setAll] = useState(null);
  useEffect(() => {
    let live = true;
    loadAll().then((m) => live && setAll(m));
    return () => {
      live = false;
    };
  }, []);
  return all;
}

// The years reported for one ship (newest first), [] when it has none, or null
// while loading.
export function useMrv(imo) {
  const [years, setYears] = useState(null);
  useEffect(() => {
    let live = true;
    setYears(null);
    loadAll().then((m) => live && setYears(m.get(imoKey(imo)) || []));
    return () => {
      live = false;
    };
  }, [imo]);
  return years;
}
