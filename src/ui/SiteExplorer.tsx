"use client";
import { useEffect, useRef, useState } from "react";
import { publicOrigin } from "../navigator/skills/patient-onboarding/conditions.ts";
import { Icon } from "./Artwork.tsx";
import { amount, Citation, duration, place, readable } from "./common.tsx";
import type { GeographyScope, SiteCandidate, SiteSortKey, TrialBridgeAppProps } from "./types.ts";

const sorts = {
  travel_time: "Travel time",
  estimated_cost: "Estimated cost",
  distance: "Distance",
  availability: "Availability",
};
const scopes: [GeographyScope, string][] = [
  ["US", "Nationwide (US)"],
  ["TX", "Texas"],
  ["REGIONAL", "Regional"],
  ["AUSTIN_RADIUS", "Local area"],
];

function SiteMap({
  sites,
  selected,
  onSelect,
}: {
  sites: SiteCandidate[];
  selected: string | null;
  onSelect(site: SiteCandidate): void;
}) {
  const positioned = sites.filter((site) => site.coordinates);
  const grouped = new Map<string, SiteCandidate[]>();
  for (const site of positioned) {
    const key =
      Math.round((site.coordinates?.longitude ?? 0) / 4) +
      "," +
      Math.round((site.coordinates?.latitude ?? 0) / 3);
    grouped.set(key, [...(grouped.get(key) ?? []), site]);
  }
  return (
    <section aria-label="Site map" className="tb-map">
      <div className="tb-between">
        <strong>Site map</strong>
        <small>US schematic</small>
      </div>
      <div className="tb-terrain">
        <svg viewBox="0 0 620 305" aria-hidden="true">
          <path
            fill="#f9f6e9"
            stroke="#aac0b7"
            strokeWidth="2"
            d="M38 15L64 32 80 18 208 27 315 25 334 42 376 52 390 68 408 60 415 83 398 94 423 103 451 92 467 61 490 55 512 47 538 12 556 26 547 51 522 69 546 75 506 92 501 132 481 148 487 165 442 209 459 259 444 275 422 234 399 225 369 231 348 223 341 246 319 236 292 247 276 271 247 254 234 227 209 238 174 210 114 208 44 179 25 142 12 108 27 65Z"
          />
          <path
            d="M51 18l-9 128 60 58m-86-101 89 6 11-88m70 6-8 125-51-3-9 59m61-100 81 3v49h-81m82-134-3 165-57 0-10 31m67-92 71 1 24 73-7 22M307 26l12 65 50 3 7 77 70 10m-136-2 73 10-6 38m42-124 7 47 64-20M465 64l9 50 34-12m-177 31 134 2"
            fill="none"
            stroke="#d6ddcd"
            strokeWidth="1.5"
          />
          <path
            d="M74 69q32 47 48 106M93 42q15 47 39 86M164 38l-21 109M399 168l60-42"
            strokeWidth="12"
            stroke="#dfe7d5"
            fill="none"
            strokeLinecap="round"
          />
        </svg>
        {Array.from(grouped.values()).map((group) => {
          const point = group[0].coordinates;
          if (!point) return null;
          const active = group.findIndex((site) => site.id === selected);
          const clustered = group.length > 3;
          const visible = clustered ? [group[(active + 1) % group.length]] : group;
          return visible.map((site, index) => {
            const offset = (index - (visible.length - 1) / 2) * 38;
            const x = Math.min(94, Math.max(6, ((point.longitude + 126) * 100) / 62));
            return (
              <button
                type="button"
                key={site.id}
                className="tb-pin"
                aria-pressed={clustered ? active >= 0 : site.id === selected}
                style={{
                  left: "calc(clamp(56px, " + x + "%, 100% - 56px) + " + offset + "px)",
                  top: Math.min(91, Math.max(9, ((51 - point.latitude) * 100) / 30.5)) + "%",
                }}
                aria-label={"Select " + site.facility + ", " + place(site)}
                title={clustered ? group.map(place).join(" · ") : place(site)}
                onClick={() => onSelect(site)}
              >
                {clustered ? group.length + "+" : sites.indexOf(site) + 1}
              </button>
            );
          });
        })}
      </div>
      <small>
        {positioned.length
          ? "Choose a pin to focus its site. A + cycles through nearby sites."
          : "No coordinates available. Use the site list."}{" "}
        {sites.length - positioned.length || "No"} list-only sites.
      </small>
    </section>
  );
}

export function SiteExplorer({
  state,
  actions,
  onInspect,
}: TrialBridgeAppProps & { onInspect?(id: string): void }) {
  const [showMap, setMap] = useState(false);
  const [page, setPage] = useState(0);
  const [focus, setFocus] = useState<string | null>(null);
  const pageSize = 6;
  const refs = useRef(new Map<string, HTMLButtonElement>());
  const { sites, comparedSiteIds, sortBy, travelBySite } = state;
  const origin = publicOrigin(state.profile.origin);
  const availableScopes =
    origin?.state === "TX" ? scopes : scopes.filter(([scope]) => scope === "US" || scope === "AUSTIN_RADIUS");
  function value(site: SiteCandidate) {
    const quote = travelBySite[site.id];
    if (sortBy === "distance") return site.distanceMiles;
    if (sortBy === "estimated_cost")
      return quote?.partial && !quote.upfrontCents ? null : quote?.upfrontCents;
    if (sortBy === "availability")
      return site.localStatus?.toUpperCase() === "RECRUITING" ? 0 : site.localStatus ? 1 : 2;
    return site.travelMinutes;
  }
  const sorted = [...sites].sort((a, b) => (value(a) ?? Infinity) - (value(b) ?? Infinity));
  const compared = sorted.filter((site) => comparedSiteIds.includes(site.id));
  const currentPage = Math.max(0, Math.min(page, Math.ceil(sorted.length / pageSize) - 1));
  const offset = currentPage * pageSize;
  const visible = sorted.slice(offset, offset + pageSize);
  function goTo(index: number) {
    setPage(Math.floor(index / pageSize));
    setFocus(sorted[index]?.id ?? null);
  }
  function select(site: SiteCandidate) {
    if (state.busy) return;
    goTo(sorted.indexOf(site));
    actions.onSelectSite(site.id);
  }
  useEffect(() => {
    if (focus) {
      refs.current.get(focus)?.focus();
      setFocus(null);
    }
  }, [focus]);
  return (
    <section aria-label="Site results">
      <div className="tb-between tb-toolbar">
        <label className="tb-sort">
          Area
          <select
            value={state.geographyScope}
            disabled={state.busy}
            onChange={(e) => {
              setPage(0);
              actions.onChangeScope(e.target.value as GeographyScope, state.radiusMiles);
            }}
          >
            {availableScopes.map(([scope, label]) => (
              <option value={scope} key={scope}>
                {scope === "AUSTIN_RADIUS" && origin ? origin.city + " area" : label}
              </option>
            ))}
          </select>
        </label>
        <label className="tb-sort">
          Sort sites by
          <select
            value={sortBy}
            onChange={(e) => {
              setPage(0);
              actions.onChangeSort(e.target.value as SiteSortKey);
            }}
          >
            {Object.entries(sorts).map(([key, label]) => (
              <option value={key} key={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {state.geographyScope === "AUSTIN_RADIUS" && (
        <label>
          Search radius
          <select
            value={state.radiusMiles}
            onChange={(e) => actions.onChangeScope("AUSTIN_RADIUS", Number(e.target.value))}
          >
            {[...new Set([25, 50, 100, 150, 250, state.radiusMiles])].map((miles) => (
              <option key={miles} value={miles}>
                {miles} miles
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="tb-between tb-count">
        <div role="status">
          <b>
            {sites.length > pageSize
              ? offset + 1 + "–" + (offset + visible.length) + " of " + sites.length + " sites"
              : sites.length + " sites shown"}
          </b>{" "}
          · {state.studyCount} {state.studyCount === 1 ? "study" : "studies"}{" "}
          {state.sitesPartial && " · Partial results"}
        </div>
        {sites.length > 0 && (
          <button type="button" className="tb-link" aria-expanded={showMap} onClick={() => setMap(!showMap)}>
            <Icon name="map" />
            {showMap ? "Hide map" : "Show map"}
          </button>
        )}
      </div>
      {!sites.length && (
        <div className="tb-card">
          <h2>
            {state.busy
              ? "Looking for sites…"
              : state.providerModes.registry === "unavailable"
                ? "Registry unavailable"
                : "No sites found in this search"}
          </h2>
          {!state.busy && (
            <button
              type="button"
              onClick={() =>
                state.geographyScope === "US"
                  ? actions.onRetryProvider("registry")
                  : actions.onChangeScope("US")
              }
            >
              {state.geographyScope === "US" ? "Retry search" : "Search nationwide"}
            </button>
          )}
        </div>
      )}
      {sites.length > 0 && (
        <div className="tb-explorer" data-map={String(showMap)}>
          <div className="tb-sites">
            {visible.map((site, index) => {
              const checked = comparedSiteIds.includes(site.id);
              const selected = site.id === state.selectedSiteId;
              return (
                <article className="tb-site" key={site.id} data-selected={selected}>
                  <div className="tb-between">
                    <span className="tb-location">
                      <span className="tb-number">{offset + index + 1}</span>
                      {place(site)}
                    </span>
                    <span className="tb-tag">Site · {readable(site.localStatus)}</span>
                  </div>
                  <h3>
                    <button
                      className="tb-title"
                      type="button"
                      ref={(node) => {
                        if (node) refs.current.set(site.id, node);
                        else refs.current.delete(site.id);
                      }}
                      aria-disabled={state.busy}
                      aria-pressed={selected}
                      onClick={() => {
                        if (state.busy) return;
                        actions.onSelectSite(site.id);
                        onInspect?.(site.id);
                      }}
                    >
                      {site.facility || "Facility name unknown"}
                      <Icon name="arrow" />
                    </button>
                  </h3>
                  {site.title && <p className="tb-study-title">{site.title}</p>}
                  <small>
                    {site.nctId} · {site.phase || "Phase unknown"} ·{" "}
                    {site.contacts?.length ? "Site contact listed" : "Site contact unknown"}
                    {!site.coordinates && " · List only"}
                  </small>
                  {(site.distanceMiles != null || site.travelMinutes != null || travelBySite[site.id]) && (
                    <div className="tb-inline tb-measures">
                      {site.distanceMiles != null && <span>{site.distanceMiles} mi</span>}
                      {site.travelMinutes != null && <span>{duration(site.travelMinutes)} travel</span>}
                      {travelBySite[site.id] && amount(travelBySite[site.id]) !== "Price unknown" && (
                        <span>Estimated cost · {amount(travelBySite[site.id])}</span>
                      )}
                    </div>
                  )}
                  <div className="tb-between">
                    <Citation
                      url={site.sourceUrl}
                      label={readable(site.mode ?? state.providerModes.registry)}
                      at={site.retrievedAt}
                    />
                    <label className="tb-check">
                      <input
                        type="checkbox"
                        disabled={!checked && comparedSiteIds.length >= 3}
                        checked={checked}
                        onChange={() => actions.onToggleCompareSite(site.id)}
                      />
                      Compare
                    </label>
                  </div>
                </article>
              );
            })}
            {sites.length > pageSize && (
              <div className="tb-between tb-pages">
                <button type="button" disabled={!currentPage} onClick={() => goTo(offset - pageSize)}>
                  Previous
                </button>
                <small>
                  Page {currentPage + 1} of {Math.ceil(sites.length / pageSize)}
                </small>
                <button
                  type="button"
                  disabled={offset + pageSize >= sites.length}
                  onClick={() => goTo(offset + pageSize)}
                >
                  Show more
                </button>
              </div>
            )}
            {state.nextCursor && offset + visible.length >= sites.length && (
              <button disabled={state.busy} type="button" onClick={actions.onLoadMoreSites}>
                Load more
              </button>
            )}
          </div>
          {showMap && (
            <div className="tb-map-column">
              <SiteMap sites={sorted} selected={state.selectedSiteId} onSelect={select} />
              <div className="tb-note">
                <Icon name="info" />
                <div>
                  Ordered by {sorts[sortBy].toLowerCase()}. Ask each site if your study group has openings.
                  Only the trial team can confirm eligibility.
                </div>
              </div>
            </div>
          )}
        </div>
      )}
      {compared.length > 0 && (
        <section className="tb-card tb-comparison">
          <h2>Compare sites · {compared.length} of 3</h2>
          <div className="tb-columns">
            {compared.map((site) => (
              <div key={site.id}>
                <h3>{site.facility}</h3>
                <p>
                  {place(site)} · {readable(site.localStatus)}
                </p>
                <strong>Clinical evidence</strong>
                {state.findingsBySite[site.id]?.length ? (
                  state.findingsBySite[site.id].map((f) => (
                    <p key={f.criterionId}>
                      {readable(f.state)} · {f.explanation}
                    </p>
                  ))
                ) : (
                  <p>Awaiting review</p>
                )}
                <strong>Practical fit · Travel estimates</strong>
                <p>
                  {site.distanceMiles == null ? "Distance unknown" : site.distanceMiles + " mi"} ·{" "}
                  {duration(site.travelMinutes)} · {amount(travelBySite[site.id])}
                </p>
                <button type="button" onClick={() => actions.onToggleCompareSite(site.id)}>
                  Remove from comparison
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </section>
  );
}
