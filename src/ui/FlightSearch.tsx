"use client";
import { useId, useState } from "react";
import { originOptions } from "../navigator/skills/patient-onboarding/conditions.ts";

// Forward only canonical public places, never the text typed into either box.
const airports =
  "ABQ ATL AUS BNA BOS BWI CLE CLT CVG DAL DCA DEN DFW DTW EWR FLL HOU IAD IAH JFK LAS LAX LGA MCI MCO MDW MIA MSP MSY OAK ORD PDX PHL PHX PIT RDU ROC RST SAN SAT SEA SFO SJC SLC STL TPA".split(
    " ",
  );

function trialCity(city: string) {
  return /^[\p{L} .’'-]{1,64}$/u.test(city) ? city.trim() : "";
}

function location(value: string, city: string) {
  const key = value.trim().toLowerCase();
  if (!key) return "";
  // A public trial city can share its name with a different city on the departure list.
  const destination = trialCity(city);
  if (destination.toLowerCase() === key) return destination;
  const option = originOptions.find((name) =>
    [name, name.split(",")[0]].some((part) => part.toLowerCase() === key),
  );
  if (option) return option;
  return airports.includes(key.toUpperCase()) ? key.toUpperCase() : "";
}

function sameCity(first: string, second: string) {
  return first.split(",")[0].toLowerCase() === second.split(",")[0].toLowerCase();
}

interface FlightFields {
  from: string;
  to: string;
  departure: string;
  returning: string;
}
function localToday() {
  const now = new Date();
  const two = (part: number) => String(part).padStart(2, "0");
  return [now.getFullYear(), two(now.getMonth() + 1), two(now.getDate())].join("-");
}
function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value);
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}
export function flightSearchUrl(fields: FlightFields, city: string) {
  const from = location(fields.from, city);
  const to = location(fields.to, city);
  const { departure, returning } = fields;
  if (
    !from ||
    !to ||
    sameCity(from, to) ||
    !validDate(departure) ||
    !validDate(returning) ||
    departure < localToday() ||
    returning < departure
  )
    return null;
  const url = new URL("https://www.google.com/travel/flights");
  url.searchParams.set("q", `Flights from ${from} to ${to} on ${departure} returning ${returning}`);
  return url.href;
}

export function FlightSearch({ origin, city }: { origin: string; city: string }) {
  const id = useId();
  const [from, setFrom] = useState(() => (originOptions.includes(origin) ? origin : ""));
  const [to, setTo] = useState(() => trialCity(city));
  const [departure, setDeparture] = useState("");
  const [returning, setReturning] = useState("");
  const today = localToday();
  const source = location(from, city);
  const destination = location(to, city);
  const url = flightSearchUrl({ from, to, departure, returning }, city);
  const issue =
    (from && !source) || (to && !destination)
      ? "Choose a listed city or airport code. Leave out ZIP codes and personal details."
      : source && sameCity(source, destination)
        ? "Choose a different destination."
        : departure && departure < today
          ? "Choose today or a future departure date."
          : returning && returning < departure
            ? "Return on or after your departure date."
            : "";
  const options = new Set([...originOptions, trialCity(city), ...airports]);
  return (
    <details className="tb-flights">
      <summary>Search for flights</summary>
      <p>Choose a city or airport code from the list and enter your round-trip dates.</p>
      <datalist id={id}>
        {Array.from(options, (place) => place && <option key={place} value={place} />)}
      </datalist>
      <div className="tb-columns">
        <label>
          From city or airport
          <input
            list={id}
            autoComplete="off"
            value={from}
            onChange={(event) => setFrom(event.target.value)}
            aria-describedby={id + "-status"}
            placeholder="City or airport code"
          />
        </label>
        <label>
          To city or airport
          <input
            list={id}
            autoComplete="off"
            value={to}
            onChange={(event) => setTo(event.target.value)}
            aria-describedby={id + "-status"}
            placeholder="City or airport code"
          />
        </label>
        <label>
          Departure date
          <input
            type="date"
            min={today}
            value={departure}
            onChange={(event) => setDeparture(event.target.value)}
          />
        </label>
        <label>
          Return date
          <input
            type="date"
            value={returning}
            min={departure > today ? departure : today}
            onChange={(event) => setReturning(event.target.value)}
            aria-describedby={id + "-status"}
          />
        </label>
      </div>
      <div role="status" id={id + "-status"}>
        {issue ||
          (url && (
            <strong>
              {source} → {destination} ·{" "}
              <span>
                {departure} to {returning}
              </span>
            </strong>
          ))}
      </div>
      <p id={id + "-privacy"}>
        Only the two locations and dates go to Google when you open the link. TrialBridge won’t book a flight.
      </p>
      {url ? (
        <a
          href={url}
          onClick={(event) => {
            if (departure < localToday()) {
              event.preventDefault();
              setDeparture("");
            }
          }}
          target="_blank"
          rel="noopener noreferrer"
          referrerPolicy="no-referrer"
          aria-describedby={id + "-privacy"}
        >
          Search Google Flights ↗
        </a>
      ) : (
        <small>Complete the route and dates to get a Google Flights link.</small>
      )}
    </details>
  );
}
