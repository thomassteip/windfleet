"use client";

import { techColor } from "@/lib/theme";
import { hasMaker } from "@/lib/analytics";
import { systemsOf, techLabel } from "@/lib/systems";
import { Fragment, useState } from "react";
import { useMrvShip } from "@/lib/mrv";
import { fitFor } from "@/lib/mrvFit";
import { MrvShipChart, MrvShipSummary } from "./MrvShipChart";

function Row({ label, value, mono }) {
  if (value === null || value === undefined || value === "" || value === "None")
    return null;
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5 border-b border-edge/40 last:border-0">
      <span className="text-[11px] uppercase tracking-wider text-muted">
        {label}
      </span>
      <span
        className={`text-right text-sm text-fg/90 ${
          mono ? "font-mono tabular-nums" : ""
        }`}
      >
        {value}
      </span>
    </div>
  );
}

// "3 h ago" / "12 days ago" from an ISO timestamp. positionUpdated is the time
// the AIS message was HEARD (Open Waters' `seen`), not when our job ran, so an
// old value genuinely means the ship hasn't been picked up since.
function ago(iso) {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  const h = (Date.now() - t) / 36e5;
  if (h < 1) return "under an hour ago";
  if (h < 48) return `${Math.round(h)} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

// Curated photos carry a credit from the workbook. Older scraped ones don't,
// so name the site they're served from rather than show them uncredited.
function photoCredit(v) {
  if (v.photoCredit) return v.photoCredit;
  if (/myshiptracking\.com/.test(v.photoUrl || "")) return "via MyShipTracking";
  if (/vesselfinder\.(com|net)/.test(v.photoUrl || "")) return "via VesselFinder";
  return null;
}

// "Canopée" = "CANOPEE", "Ostro 1" = "OSTRO I": the same name, written two ways.
const plain = (s) =>
  String(s || "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/\bIII\b/g, "3")
    .replace(/\bII\b/g, "2")
    .replace(/\bI\b/g, "1")
    .replace(/[^A-Z0-9]/g, "");

const fmt = (v, digits = 0) =>
  v === null || v === undefined || Number.isNaN(v)
    ? "–"
    : Number(v).toLocaleString(undefined, { maximumFractionDigits: digits, minimumFractionDigits: digits });

// EU MRV: what the ship reported for its voyages to, from and between EU/EEA
// ports, one row per year (lib/mrv.js). Years before the wind system went on
// are dimmed and the fitting year is marked, so before and after read at a
// glance. Raw reported figures only: nothing here is adjusted for speed, route
// or cargo, so the card claims no saving.
function MrvBlock({ vessel, color }) {
  const m = useMrvShip(vessel.imo);
  const [view, setView] = useState("chart");
  if (!m || m.years.length === 0) return null;
  const { years, control, peers } = m;
  const fitted = Number(vessel.installedYear) || null;
  const fit = fitFor(years, fitted, control);
  const canChart = years.filter((y) => !y.partial && y.fuelPerNm > 0).length >= 2;
  const show = canChart ? view : "years";
  // A report filed under another name is usually the ship's former name.
  const others = [...new Set(years.flatMap((y) => y.names))].filter(
    (n) => plain(n) !== plain(vessel.name),
  );
  // The design rating from the newest report that has one (EEXI since 2023 for
  // most ships; EEDI for newer builds; EIV is the older, cruder estimate).
  const rated = years.find((y) => y.efficiency);

  return (
    <div className="mt-4 rounded-xl border border-edge/50 bg-ink/40 px-3 py-2.5">
      <div className="mb-1.5 flex items-center justify-between">
        <span className="text-[10px] uppercase tracking-widest text-muted/70">EU MRV emissions</span>
        {canChart && (
          <span className="flex rounded-md border border-edge/60 p-0.5 text-[10px]">
            {["chart", "years"].map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setView(k)}
                aria-pressed={show === k}
                className={`rounded px-1.5 py-0.5 capitalize transition ${
                  show === k ? "bg-edge/60 text-fg" : "text-muted hover:text-fg"
                }`}
              >
                {k}
              </button>
            ))}
          </span>
        )}
      </div>
      {show === "chart" && <MrvShipChart years={years} fit={fit} fitted={fitted} color={color} />}
      <MrvShipSummary years={years} fit={fit} fitted={fitted} peers={peers} />
      {show === "years" && (
      <table className="mt-2 w-full text-right text-xs">
        <thead>
          <tr className="text-[10px] uppercase tracking-wider text-muted">
            <th className="pb-1 text-left font-normal">Year</th>
            <th className="pb-1 font-normal">CO₂ t</th>
            <th className="pb-1 font-normal" title="Fuel per nautical mile">kg/nm</th>
            <th className="pb-1 font-normal">h at sea</th>
          </tr>
        </thead>
        <tbody className="font-mono tabular-nums">
          {years.map((y) => {
            const before = fitted && y.year < fitted;
            const isFit = fitted && y.year === fitted;
            return (
              <tr key={y.year} className={`border-t border-edge/30 ${before ? "text-fg/45" : "text-fg/90"}`}>
                <td className="py-1 text-left">
                  <span className="inline-flex items-center gap-1.5">
                    {y.year}
                    {y.partial && (
                      <span className="font-sans text-[9px] text-muted" title="Part of the year only (the ship changed company)">
                        part
                      </span>
                    )}
                    {isFit && (
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ background: color }}
                        title={`Wind system fitted in ${fitted}`}
                      />
                    )}
                  </span>
                </td>
                <td className="py-1">{fmt(y.co2T)}</td>
                <td className="py-1">{fmt(y.fuelPerNm, 1)}</td>
                <td className="py-1">{fmt(y.hoursAtSea)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      )}
      {rated && (
        <div
          className="mt-2 flex items-baseline justify-between border-t border-edge/30 pt-1.5 text-xs"
          title="A design rating filed by the operator, not measured performance. IMO rules let it subtract the wind system's power, but that's optional, and the report doesn't say whether it did."
        >
          <span className="text-muted">
            {rated.efficiency.kind}
            <span className="ml-1 text-[10px] text-muted/60">({rated.year})</span>
          </span>
          <span className="font-mono tabular-nums text-fg/90">
            {fmt(rated.efficiency.value, 2)}{" "}
            <span className="font-sans text-[10px] text-muted">g CO₂/t·nm</span>
          </span>
        </div>
      )}
      {others.length > 0 && (
        <p className="mt-1.5 text-[10px] text-muted/80">
          Reported as {others.join(", ")}
        </p>
      )}
      <p className="mt-1.5 text-[10px] leading-snug text-muted/60">
        {fitted ? (
          <>
            {show === "years" ? <>Dot: year fitted ({fitted}); dimmed: before. </> : null}
            {show === "chart" && fit ? (
              <>Comparable ships: every MRV {String(fit.mrvType).toLowerCase()}, started from this ship&apos;s {fit.F - 1} figure. </>
            ) : null}
          </>
        ) : null}
        EU/EEA voyages only, as reported. Not adjusted for speed, route or cargo.{" "}
        {rated && <>{rated.efficiency.kind} is a design rating and may not count the wind system. </>}
        <a
          href="https://mrv.emsa.europa.eu/#public/emission-report"
          target="_blank"
          rel="noopener noreferrer"
          className="underline decoration-dotted underline-offset-2 hover:text-fg"
        >
          EMSA THETIS-MRV ↗
        </a>
      </p>
    </div>
  );
}

export default function VesselCard({ vessel, onClose, onOpenMaker }) {
  if (!vessel) return null;
  const color = techColor(vessel.technology);
  const num = (v, suffix = "") =>
    v === null || v === undefined || v === "None"
      ? null
      : `${Number(v).toLocaleString()}${suffix}`;

  return (
    <div className="fade-up scroll-thin pointer-events-auto max-h-[70vh] w-full overflow-y-auto rounded-2xl border border-edge/60 bg-panel/90 p-5 backdrop-blur-md md:max-h-[calc(100vh-7.5rem)] md:w-80">
      <div className="flex items-start justify-between">
        <div>
          <div className="flex items-center gap-2">
            <span
              className="h-3 w-3 rounded-full"
              style={{ background: color, boxShadow: `0 0 10px ${color}` }}
            />
            <h2 className="text-lg font-semibold leading-tight">
              {vessel.name}
            </h2>
          </div>
          <p className="mt-1 text-xs text-muted">
            {techLabel(vessel)} · {vessel.type}
            {vessel.vesselClass ? ` · ${vessel.vesselClass}` : ""}
          </p>
          {/* Subtype on its own quieter line: it's optional, and three
              segments plus technology overflow the card on one line. */}
          {vessel.vesselSubtype && (
            <p className="mt-0.5 text-[11px] text-muted">{vessel.vesselSubtype}</p>
          )}
        </div>
        <button
          onClick={onClose}
          className="text-muted hover:text-fg"
          aria-label="Close"
        >
          ✕
        </button>
      </div>

      {/* Ship photo — workbook "Photo URL" / "Photo Credit"; hidden if it fails to load */}
      {vessel.photoUrl && (
        <figure className="mt-4 overflow-hidden rounded-xl border border-edge/50">
          <img
            src={vessel.photoUrl}
            alt={vessel.name}
            loading="lazy"
            referrerPolicy="no-referrer"
            className="h-36 w-full object-cover"
            onError={(e) => {
              e.currentTarget.parentElement.style.display = "none";
            }}
          />
          {photoCredit(vessel) && (
            <figcaption className="px-2 py-1 text-right text-[10px] text-muted/70">
              Photo: {photoCredit(vessel)}
            </figcaption>
          )}
        </figure>
      )}

      {/* Live position block */}
      {vessel.lat != null && (
        <div className="mt-4 rounded-xl border border-edge/50 bg-ink/40 px-3 py-2.5">
          <div className="mb-1.5 text-[10px] uppercase tracking-widest text-muted/70">
            Live position
          </div>
          <Row
            label="Status"
            value={vessel.navStatus}
          />
          <Row
            label="Speed"
            value={vessel.speed != null ? `${vessel.speed} kn` : null}
            mono
          />
          <Row
            label="Course"
            value={vessel.course != null ? `${Math.round(vessel.course)}°` : null}
            mono
          />
          <Row
            label="Destination"
            value={vessel.destination}
            mono
          />
          <Row
            label="Last port"
            value={vessel.lastPort}
          />
          {vessel.positionUpdated && ago(vessel.positionUpdated) && (
            <p
              className="mt-1.5 text-[10px] text-muted/60"
              title={vessel.positionUpdated}
            >
              Last seen{" "}
              <span className="font-mono tabular-nums">
                {ago(vessel.positionUpdated)}
              </span>
            </p>
          )}
        </div>
      )}

      <div className="mt-3">
        {/* One Maker / Units / Size group per wind system; nearly always one. */}
        {systemsOf(vessel).map((s, i, all) => (
          <Fragment key={i}>
            {all.length > 1 && <Row label={`System ${i + 1}`} value={s.technology} />}
            <Row
              label="Maker"
              value={
                hasMaker(s.oem) ? (
                  onOpenMaker ? (
                    <button
                      onClick={() => onOpenMaker(s.oem)}
                      className="text-accent underline decoration-dotted underline-offset-2 transition hover:text-fg"
                    >
                      {s.oem}
                    </button>
                  ) : (
                    s.oem
                  )
                ) : null
              }
            />
            <Row label="Units" value={s.units} mono />
            <Row
              label="System size"
              value={s.systemSize ? `${s.systemSize} ${s.systemSizeUnit || ""}`.trim() : null}
              mono
            />
          </Fragment>
        ))}
        <Row label="Installed" value={vessel.installedYear} mono />
        <Row label="Install type" value={vessel.installType} />
        <Row label="Built" value={vessel.builtYear} mono />
        <Row label="DWT" value={num(vessel.dwt, " t")} mono />
        <Row label="GT" value={num(vessel.gt)} mono />
        <Row
          label="Dimensions"
          value={vessel.loa ? `${vessel.loa} × ${vessel.beam || "?"} m` : null}
          mono
        />
        <Row label="Shipowner" value={vessel.shipowner !== "None" ? vessel.shipowner : null} />
        <Row label="Operator" value={vessel.operator !== "None" ? vessel.operator : null} />
        <Row label="Status" value={vessel.status} />
      </div>

      <MrvBlock vessel={vessel} color={color} />

      {/* External links */}
      <div className="mt-4 flex gap-2">
        {vessel.vfUrl && (
          <a
            href={vessel.vfUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex-1 rounded-lg border border-edge/60 py-1.5 text-center text-[11px] text-muted transition hover:border-accent hover:text-fg"
          >
            VesselFinder ↗
          </a>
        )}
        {vessel.mstUrl && (
          <a
            href={vessel.mstUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex-1 rounded-lg border border-edge/60 py-1.5 text-center text-[11px] text-muted transition hover:border-accent hover:text-fg"
          >
            MyShipTracking ↗
          </a>
        )}
      </div>
    </div>
  );
}
