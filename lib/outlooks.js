// Published outlooks for the wind-assisted fleet, shown beside the announced
// order book on the Forecast panel. Curated by hand: every figure here was read
// at its source (Oct 2026). Provenance matters more than the number: say whose
// figure it is, what it counts, and what it assumes. Leave an outlook out
// rather than quote it second-hand.
//
//   metric  "vessels" or "devices" (installed systems: a ship can carry several)
//   year    the year the figure is for; `when` is how to say it
//   value   a single figure, or low/high for a range

export const OUTLOOKS = [
  {
    id: "iwsa-2026",
    source: "International Windship Association (IWSA)",
    published: "June 2026",
    url: "https://www.engine.online/news/wind-assisted-propulsion-fleet-crosses-100-vessel-mark-iwsa-7c37",
    metric: "vessels",
    year: 2027.5,
    when: "mid-2027",
    value: 200,
    note: "After counting 100+ large vessels with wind propulsion on 1 June 2026, IWSA expected the number to double within 12 months. Reported by Engine Online.",
  },
  {
    id: "cedelft-2017",
    source: "CE Delft for the European Commission (DG Climate Action)",
    published: "January 2017",
    url: "https://cedelft.eu/publications/study-on-the-analysis-of-market-potentials-and-market-barriers-for-wind-propulsion-technologies-for-ships/",
    metric: "devices",
    year: 2030,
    when: "2030",
    low: 3700,
    high: 10700,
    note: "Market potential for installed systems on bulk carriers, tankers and container ships only, depending on fuel price, ship speed and discount rate. A potential, not a forecast of what would be built.",
  },
];
