import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { FlightSearch, flightSearchUrl } from "../../src/ui/FlightSearch.tsx";

const dates = { departure: "2099-03-14", returning: "2099-03-19" };
const trip = { ...dates, from: "Austin, TX", to: "Seattle, WA" };

describe("optional Google Flights search", () => {
  it("suggests the public destination and never copies a ZIP or guesses travel dates", () => {
    const markup = renderToStaticMarkup(<FlightSearch origin="02115" city="Rochester" />);
    expect(markup).toContain('value="Rochester"');
    expect(markup).not.toContain("02115");
    expect(markup).not.toContain("https://");
    expect(markup).toContain("Departure date");
    expect(markup).toContain("Return date");
  });

  it("only includes a canonical public route and round-trip dates", () => {
    const url = new URL(flightSearchUrl({ ...trip, from: "  aus ", to: "Rochester" }, "Rochester") ?? "");
    expect(url.origin + url.pathname).toBe("https://www.google.com/travel/flights");
    expect([...url.searchParams.entries()]).toEqual([
      ["q", "Flights from AUS to Rochester on 2099-03-14 returning 2099-03-19"],
    ]);
    expect(flightSearchUrl({ ...trip, from: "austin", to: "SEA" }, "Rochester")).toContain(
      "Austin%2C+TX+to+SEA",
    );
  });

  it("does not infer a different state from the starting-city list", () => {
    expect(flightSearchUrl({ ...trip, to: "Portland" }, "Portland")).toContain("to+Portland+on");
    expect(flightSearchUrl({ ...trip, to: "Austin" }, "Austin")).toBeNull();
  });
  it("compares with the departure calendar day in the browser's local time", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2099, 2, 14, 23, 59));
      expect(flightSearchUrl(trip, "Rochester")).not.toBeNull();
      vi.setSystemTime(new Date(2099, 2, 15, 0, 1));
      expect(flightSearchUrl(trip, "Rochester")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("withholds the link for invalid dates, duplicate locations or unrecognized text", () => {
    for (const invalid of [
      "",
      "02115",
      "Austin, TX 78701",
      "Name@example.org",
      "Jane Doe",
      "Melanoma",
      "NCT06743126",
      "Stage III",
      "AUS&x=other",
    ]) {
      expect(flightSearchUrl({ ...trip, from: invalid }, "Rochester")).toBeNull();
      expect(flightSearchUrl({ ...trip, to: invalid }, "Rochester")).toBeNull();
    }
    for (const patch of [
      { to: "Austin" },
      { departure: "" },
      { returning: "" },
      { departure: "2099-02-30" },
      { returning: "2099-03-13" },
      { departure: "2099-03-14&x=1" },
    ]) {
      expect(flightSearchUrl({ ...trip, ...patch }, "Rochester")).toBeNull();
    }
  });
});
