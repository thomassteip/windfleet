import ExplorerEntry from "@/components/ExplorerEntry";

export const metadata = {
  title: "WindFleet — Fleet Forecast",
  description:
    "The wind-assisted shipping fleet plus every publicly announced installation, year by year, each with its source, next to published outlooks.",
};

// /forecast opens the explorer with the Forecast panel showing.
export default function ForecastPage() {
  return <ExplorerEntry initialPanel="forecast" />;
}
