import { NextResponse } from "next/server";

// EU MRV data for the app, in one response: our ships' reports (`mrv_reports`,
// filled by scripts/import_mrv.py, schema supabase/mrv.sql) plus the benchmarks
// (`mrv_control` and `mrv_peers`, filled by scripts/import_mrv_benchmarks.py,
// schema supabase/mrv_benchmarks.sql). Shape: { reports, control, peers }. Same pattern
// as /api/vessels: the table has no public read policy, so this route reads it
// with the service key and the browser only ever sees this response.
//
// The data is public EU data and changes about once a year, so the CDN keeps
// it for a day. The service key stays in route files only (see CLAUDE.md).

export const dynamic = "force-dynamic";

const CACHED = { "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800" };
const UNCACHED = { "Cache-Control": "no-store" };

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_KEY;
const headers = serviceKey && {
  apikey: serviceKey,
  ...(serviceKey.startsWith("sb_") ? {} : { Authorization: `Bearer ${serviceKey}` }),
};

const TABLES = {
  reports: "mrv_reports?order=imo,period&select=" + [
    "imo", "period", "reporting_year", "partial", "ship_name", "ship_type",
    "fuel_t", "co2_t", "time_at_sea_h", "fuel_per_nm_kg", "technical_efficiency",
  ].join(","),
  control: "mrv_control?order=ship_type,base_year,year&select=ship_type,base_year,year,n,p25,median,p75",
  peers: "mrv_peers?order=imo,reporting_year&select=imo,reporting_year,ship_type,metric,value,cargo,band,n_peers,percentile,peer_p25,peer_median,peer_p75",
};

// Supabase returns at most 1000 rows per request, and mrv_control grows by
// a few hundred rows a year, so read in pages until a short one comes back.
const PAGE = 1000;
async function read(path) {
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    const res = await fetch(`${url.replace(/\/$/, "")}/rest/v1/${path}`, {
      headers: { ...headers, Range: `${from}-${from + PAGE - 1}` },
      cache: "no-store",
    });
    const data = res.ok ? await res.json() : null;
    if (!Array.isArray(data)) throw new Error(path);
    rows.push(...data);
    if (data.length < PAGE) break;
  }
  // An unauthorised key gets an empty list, not an error.
  if (rows.length === 0) throw new Error(path);
  return rows;
}

export async function GET(request) {
  // One cached response for everyone: a query string would bypass the cache.
  if (new URL(request.url).search) {
    return NextResponse.json({ error: "No query parameters accepted" }, { status: 400, headers: UNCACHED });
  }
  if (!url || !serviceKey) {
    return NextResponse.json({ error: "Supabase is not configured" }, { status: 503, headers: UNCACHED });
  }
  try {
    const [reports, control, peers] = await Promise.all(Object.values(TABLES).map(read));
    return NextResponse.json({ reports, control, peers }, { headers: CACHED });
  } catch {
    return NextResponse.json({ error: "MRV data unavailable" }, { status: 502, headers: UNCACHED });
  }
}
