import { NextResponse } from "next/server";

// EU MRV emission reports for the fleet, from Supabase's `mrv_reports` table
// (filled by scripts/import_mrv.py, schema in supabase/mrv.sql). Same pattern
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

const COLUMNS = [
  "imo", "period", "reporting_year", "partial", "ship_name",
  "fuel_t", "co2_t", "time_at_sea_h", "fuel_per_nm_kg", "technical_efficiency",
].join(",");

export async function GET(request) {
  // One cached response for everyone: a query string would bypass the cache.
  if (new URL(request.url).search) {
    return NextResponse.json({ error: "No query parameters accepted" }, { status: 400, headers: UNCACHED });
  }
  if (!url || !serviceKey) {
    return NextResponse.json({ error: "Supabase is not configured" }, { status: 503, headers: UNCACHED });
  }
  try {
    const res = await fetch(
      `${url.replace(/\/$/, "")}/rest/v1/mrv_reports?select=${COLUMNS}&order=imo,period`,
      { headers, cache: "no-store" },
    );
    const data = res.ok ? await res.json() : null;
    // An unauthorised key gets an empty list, not an error.
    if (!Array.isArray(data) || data.length === 0) {
      return NextResponse.json({ error: "MRV data unavailable" }, { status: 502, headers: UNCACHED });
    }
    return NextResponse.json(data, { headers: CACHED });
  } catch {
    return NextResponse.json({ error: "MRV data unavailable" }, { status: 502, headers: UNCACHED });
  }
}
