"use client";

import { useEffect, useState } from "react";
import { controlKey, imoKey } from "./imo";

export { controlKey, imoKey };

// EU MRV emission reports, read through /api/mrv. Keyed by IMO number, never by
// vessel id (ids shift when a workbook row is deleted; an IMO stays with the
// hull through renames).
//
// Fetched once per page load, the first time a card asks, and shared by every
// card after that. If the route fails the cards simply show no MRV block:
// there's no bundled fallback, since this is supplementary yearly data.

let request = null;

const EMPTY = { byImo: new Map(), control: new Map(), peers: new Map() };

// Everything /api/mrv returns, indexed:
//   byImo:   IMO -> years (see byImo below)
//   control: "MRV type|base year|year" -> { n, p25, median, p75 }, the ratio of
//            fuel per nm between the two years for comparable ships
//   peers:   IMO -> { year -> peer row }
function loadAll() {
  if (!request) {
    request = fetch("/api/mrv")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d || !Array.isArray(d.reports)) return EMPTY;
        const control = new Map();
        for (const c of d.control || []) {
          control.set(controlKey(c.ship_type, c.base_year, c.year), {
            n: c.n, p25: num(c.p25), median: num(c.median), p75: num(c.p75),
          });
        }
        const peers = new Map();
        for (const p of d.peers || []) {
          const k = imoKey(p.imo);
          if (!peers.has(k)) peers.set(k, {});
          peers.get(k)[p.reporting_year] = p;
        }
        return { byImo: byImo(d.reports), control, peers };
      })
      .catch(() => EMPTY);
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
    const hours = sum("time_at_sea_h");
    const entry = {
      year: Number(use[0].reporting_year),
      partial: !full,
      // MRV's own ship type: the key into the control. Can differ from ours.
      type: use[0].ship_type || null,
      names: [...new Set(use.map((r) => r.ship_name).filter(Boolean))],
      nm: nm > 0 ? nm : null,
      // Average speed at sea, knots: distance / hours. Speed drives fuel per
      // mile, so a ship that slowed down "improves" without any wind.
      knots: nm > 0 && hours > 0 ? nm / hours : null,
      fuelT: fuel,
      co2T: sum("co2_t"),
      hoursAtSea: hours,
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

// Everything loadAll gives ({ byImo, control, peers }), or null while loading.
// Same single request as useMrv: the dashboard and the cards share it. Empty
// maps mean the route failed; the dashboard then hides its MRV section.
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

// One ship's years plus the benchmarks the card judges them by:
// { years, control, peers: { year -> peer row } }, or null while loading.
export function useMrvShip(imo) {
  const [out, setOut] = useState(null);
  useEffect(() => {
    let live = true;
    setOut(null);
    loadAll().then((m) => {
      const k = imoKey(imo);
      if (live) setOut({ years: m.byImo.get(k) || [], control: m.control, peers: m.peers.get(k) || {} });
    });
    return () => {
      live = false;
    };
  }, [imo]);
  return out;
}

// The years reported for one ship (newest first), [] when it has none, or null
// while loading.
export function useMrv(imo) {
  const [years, setYears] = useState(null);
  useEffect(() => {
    let live = true;
    setYears(null);
    loadAll().then((m) => live && setYears(m.byImo.get(imoKey(imo)) || []));
    return () => {
      live = false;
    };
  }, [imo]);
  return years;
}
