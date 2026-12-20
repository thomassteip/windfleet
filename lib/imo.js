// IMO numbers arrive as "9708617", 9708617, "9708617.0" or "IMO 9708617"
// depending on the source. Join on this key, never on the raw value. A plain
// module (no "use client") so server pages that import lib/analytics.js can
// load it too.
export const imoKey = (imo) => String(imo ?? "").split(".")[0].replace(/\D/g, "");

// Key into the MRV control map: MRV ship type, base year, year.
export const controlKey = (type, base, year) => `${type}|${base}|${year}`;
