// A ship can carry two different wind systems: Harmony Winds has a MOL Wind
// Challenger AND two Anemoi rotor sails. The second one lives in the optional
// *2 fields (technology2, oem2, units2…), blank on almost every ship.
//
// Anything that asks "which technology / maker is this ship?" must go through
// these helpers, so such a ship counts for both, while fleet totals (which
// count vessels, not systems) still count it once.

export function systemsOf(v) {
  const out = [
    {
      technology: v.technology,
      oem: v.oem,
      oemCountry: v.oemCountry,
      units: v.units,
      systemSize: v.systemSize,
      systemSizeUnit: v.systemSizeUnit,
    },
  ];
  if (v.technology2 || v.oem2)
    out.push({
      technology: v.technology2,
      oem: v.oem2,
      oemCountry: v.oemCountry2,
      units: v.units2,
      systemSize: v.systemSize2,
      systemSizeUnit: v.systemSizeUnit2,
    });
  return out;
}

export const techsOf = (v) => [...new Set(systemsOf(v).map((s) => s.technology).filter(Boolean))];
export const hasTech = (v, t) => v.technology === t || v.technology2 === t;

// "Wing Sail", or "Wing Sail + Rotor Sail" for a ship with both.
export const techLabel = (v) => techsOf(v).join(" + ");
