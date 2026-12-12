"use client";

import { useId, useState, type KeyboardEvent } from "react";

import { discussionQuestion } from "../navigator/skills/patient-onboarding/discussion.ts";
import { SourceText, sourcePreview, plainSource } from "./SourceText.tsx";
import { CopyQuestion, StudyPurpose } from "./StudyPurpose.tsx";
import { FlightSearch } from "./FlightSearch.tsx";
import { Icon } from "./Artwork.tsx";
import { amount, Citation, duration, money, place, readable } from "./common.tsx";
import type {
  BenefitSummary,
  ClinicalFinding,
  ProposalKind,
  SiteCandidate,
  SupportResource,
  TravelQuote,
  TrialBridgeAppProps,
  Visit,
} from "./types.ts";

const tabs = ["Overview", "Criteria & Questions", "Costs & Coverage", "Travel & Replan", "Visit Schedule"];
const proposalLabels: Record<ProposalKind, string> = {
  coordinator: "Ask the coordinator",
  oncologist: "Ask my doctor",
  insurer: "Check benefits",
  reservation: "Plan a trip",
};

export function Items({ values, fallback }: { values?: string[]; fallback?: string }) {
  return values?.length ? (
    <ul>
      {Array.from(new Set(values), (item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  ) : fallback ? (
    <p>{fallback}</p>
  ) : null;
}
function Contacts({ name, contacts }: { name: string; contacts: SiteCandidate["contacts"] }) {
  const entries = new Set(
    contacts?.map(
      (contact) => [contact.name, contact.email, contact.phone].filter(Boolean).join(" · ") || "Unknown",
    ),
  );
  return (
    <div>
      <strong>{name}</strong>
      {entries.size ? Array.from(entries, (text) => <p key={text}>{text}</p>) : <p>Unknown</p>}
    </div>
  );
}
function Resources({ resources, site }: { resources?: SupportResource[]; site?: SiteCandidate }) {
  const current = resources?.filter(
    (item) =>
      !item.stale &&
      (!site || !item.siteId || item.siteId === site.id) &&
      item.mode !== "unavailable" &&
      item.excerpt.trim() &&
      item.url,
  );
  if (!current?.length)
    return <p>Support is unknown. Ask about navigation, lodging and transport assistance.</p>;
  return (
    <>
      {current.map((item) => (
        <article className="tb-entry" key={item.url + item.title}>
          <h3>{sourcePreview(item.title, 110)}</h3>
          <Citation url={item.url} label={"Source · " + readable(item.mode)} at={item.retrievedAt} />
          {item.claim && !plainSource(item.excerpt).includes(plainSource(item.claim)) && (
            <p>{sourcePreview(item.claim)}</p>
          )}
          <SourceText text={item.excerpt} />
          <Items values={item.restrictions?.map((value) => sourcePreview(value))} />
        </article>
      ))}
    </>
  );
}
function StayOptions({
  site,
  stays,
  choice,
  onSelect,
}: {
  site: SiteCandidate;
  stays: SupportResource[];
  choice?: SupportResource;
  onSelect(id: string): void;
}) {
  return (
    <section aria-label="Travel Concierge" className="tb-entry">
      <div className="tb-eyebrow">
        <Icon name="pin" />
        Travel Concierge
      </div>
      <h2>Stays near {site.facility}</h2>
      <p>Check dates and restrictions directly with each provider. Prices and availability can change.</p>
      {!stays.length && (
        <p>No lodging source is available for this site. Ask the coordinator about nearby options.</p>
      )}
      <div className="tb-columns">
        {stays.map((stay) => (
          <article className="tb-stay" key={stay.id}>
            <span className="tb-tag">{readable(stay.mode)}</span>
            <h3>{sourcePreview(stay.title, 110)}</h3>
            {stay.claim && <p>{sourcePreview(stay.claim)}</p>}
            <dl className="tb-costs">
              <div>
                <dt>Listed cost</dt>
                <dd>{money(stay.priceCents)}</dd>
              </div>
              <div>
                <dt>Travel to site</dt>
                <dd>{duration(stay.travelMinutes)}</dd>
              </div>
              <div>
                <dt>Availability</dt>
                <dd>{stay.availability ?? "Unknown"}</dd>
              </div>
              <div>
                <dt>Caregiver</dt>
                <dd>{stay.caregiver ?? "Unknown"}</dd>
              </div>
              <div>
                <dt>Accessibility</dt>
                <dd>{stay.accessibility ?? "Unknown"}</dd>
              </div>
              <div>
                <dt>Cancellation</dt>
                <dd>{stay.cancellationTerms ?? "Unknown"}</dd>
              </div>
            </dl>
            <Items values={stay.restrictions} />
            <Citation url={stay.url} label="Lodging source" at={stay.retrievedAt} />
            <SourceText text={stay.excerpt} />

            <button
              type="button"
              aria-pressed={choice?.id === stay.id}
              onClick={() => onSelect(choice?.id === stay.id ? "" : (stay.id ?? ""))}
            >
              {choice?.id === stay.id ? "Remove stay" : "Choose stay"}
              <span className="tb-sr"> · {stay.title}</span>
            </button>
          </article>
        ))}
      </div>
    </section>
  );
}
export function Criteria({ findings, discussion }: { findings?: ClinicalFinding[]; discussion?: string }) {
  const groups = new Map<string, ClinicalFinding[]>();
  for (const finding of findings ?? []) {
    const key = JSON.stringify([
      finding.state,
      finding.explanation,
      finding.question,
      Boolean(finding.factRef),
      Boolean(finding.evidenceIds.length && finding.sourcePassage.trim()),
    ]);
    const group = groups.get(key) ?? [];
    if (
      !group.some(
        (previous) =>
          previous.sourcePassage === finding.sourcePassage && previous.sourceUrl === finding.sourceUrl,
      )
    )
      group.push(finding);
    groups.set(key, group);
  }
  return (
    <section aria-label="Clinical evidence">
      <h2>What the study asks for</h2>
      <p>The trial team decides who can join. Take these questions to your care team.</p>
      {groups.size ? (
        Array.from(groups, ([key, group]) => {
          const finding = group[0];
          const cited = finding.evidenceIds.length > 0 && Boolean(finding.sourcePassage.trim());
          const sources = group.map((item) => (
            <div key={JSON.stringify([item.criterionId, item.sourcePassage, item.sourceUrl])}>
              <SourceText text={item.sourcePassage} limit={300} />
              <Citation
                url={item.sourceUrl}
                label={item.mode ? "Study criteria · " + readable(item.mode) : "Study criteria"}
                at={item.retrievedAt}
              />
            </div>
          ));
          return (
            <article key={key} className="tb-entry">
              <span className="tb-tag">{readable(cited ? finding.state : "needs_review")}</span>
              <h3>
                {!cited
                  ? "A source is needed for this comparison."
                  : finding.explanation.startsWith("This criterion needs review")
                    ? "Items for the study team"
                    : finding.explanation}
              </h3>
              <small>
                {finding.factRef ? "Compared with your profile" : "Profile information is missing"}
              </small>
              {cited &&
                (group.length > 1 ? (
                  <details className="tb-source">
                    <summary>Read {group.length} study criteria</summary>
                    {sources}
                  </details>
                ) : (
                  sources
                ))}
              {(finding.question || !cited) && (
                <CopyQuestion
                  text={
                    discussion && finding.question?.includes("review this criterion")
                      ? discussion
                      : finding.question || "Which records does the study team need to review?"
                  }
                />
              )}
            </article>
          );
        })
      ) : (
        <div className="tb-note">
          No criteria have been verified. Ask which tests, prior treatments and dates the coordinator needs.
        </div>
      )}
    </section>
  );
}

function Benefits({ summary, quote }: { summary?: BenefitSummary; quote?: TravelQuote }) {
  const [plan, setPlan] = useState("");
  return (
    <section>
      <h2 tabIndex={-1} data-focus="tb-coverage">
        Costs and coverage
      </h2>
      <label>
        Example plan (optional)
        <select value={plan} onChange={(event) => setPlan(event.target.value)}>
          <option value="">No plan selected</option>
          <option value="network">Sample network plan</option>
          <option value="referral">Sample referral plan</option>
        </select>
      </label>
      {plan && (
        <p>
          {plan === "network"
            ? "Ask whether this site is in your network."
            : "Ask whether your doctor needs to send a referral."}{" "}
          No insurer has been contacted.
        </p>
      )}
      <p>Example coverage · {readable(summary?.overallState ?? "pending_verification")}</p>
      <small>
        {summary?.source ?? "Source unknown"} · {summary?.observedAt ?? "Date unknown"}
      </small>
      <div className="tb-grid">
        <div>
          <h3>Plan and routine care</h3>
          <Items values={summary?.benefitInfo} fallback="Plan activity and network status are unknown." />
          <p>Routine care share · {money(summary?.patientShareCents)}</p>
        </div>
        <div>
          <h3>Study-specific questions</h3>
          <Items values={summary?.trialQuestions} fallback="Which tests count as routine care?" />
        </div>
        <div>
          <h3>Sponsor responsibilities</h3>
          <Items values={summary?.sponsorObligations} fallback="Ask which research costs the sponsor pays." />
          <p>Your share for a fully sponsor-paid test is {money(0)}.</p>
        </div>
        <div>
          <h3>Prior authorization</h3>
          <Items
            values={summary?.outstandingAuthorization}
            fallback="Unknown. Ask the insurer or your doctor what needs approval."
          />
          {summary?.denialReason && (
            <p>Reason for denial · {summary.denialReason}. Use Check benefits to draft a review request.</p>
          )}
        </div>
      </div>
      <p>Later travel reimbursement · {money(quote?.reimbursementCents)}</p>
      <div className="tb-note">An active plan alone does not confirm coverage for this study.</div>
    </section>
  );
}

export function Schedule({ visits }: { visits?: Visit[] }) {
  return visits?.length ? (
    <ol className="tb-list">
      {visits.map((visit) => (
        <li key={visit.id}>
          <strong>
            {visit.date} · {visit.zone}
          </strong>
          <p>
            {visit.confirmed ? "Confirmed in sample only" : "Proposed date"} · {visit.source}
          </p>
          <small>Required attendees · {visit.requiredAttendees.join(", ") || "Unknown"}</small>
        </li>
      ))}
    </ol>
  ) : (
    <p>Visit dates are unknown. Ask how often you would travel and who needs to come.</p>
  );
}

function Travel({ quote, budget }: { quote?: TravelQuote; budget: number }) {
  if (!quote)
    return (
      <section aria-label="Practical fit">
        <h2>Travel estimate unavailable</h2>
        <p>Ask the site for visit dates and accessibility details before making plans.</p>
      </section>
    );
  const limit = quote.budgetCents ?? budget;
  const gap = quote.upfrontCents - limit;
  return (
    <section aria-label="Practical fit">
      <div className="tb-between">
        <h2>Travel estimate</h2>
        <span className="tb-tag">{quote.mode === "live" ? "Live estimate" : "Example costs"}</span>
      </div>
      <div className="tb-grid">
        <div>
          <small>Estimated upfront cost before pending aid</small>
          <h2>{amount(quote)}</h2>
        </div>
        <div>
          <small>Budget · {quote.budgetPeriod ?? "per trip"}</small>
          <h2>{limit ? money(limit) : "Not set"}</h2>
        </div>
      </div>
      <div className="tb-note">
        {!limit
          ? "Set a trip budget to compare costs."
          : gap > 0
            ? (quote.partial ? "At least " : "") + money(gap) + " over budget"
            : quote.partial || quote.budgetFit === "undetermined"
              ? "Budget fit is undetermined until all costs are known."
              : readable(quote.budgetFit) + " budget"}
      </div>
      {quote.options?.length ? (
        <div className="tb-grid">
          {quote.options.map((option) => (
            <div key={option.label}>
              <h3>{option.label}</h3>
              <p>
                {money(option.cents)} · {duration(option.minutes)} · {option.nights ?? "Unknown"} nights
              </p>
            </div>
          ))}
        </div>
      ) : (
        <p>For flight options, open Search for flights above. Compare prices directly on Google Flights.</p>
      )}
      <h3>Costs by visit and period</h3>
      <p>These are planning estimates. Confirm prices and visit dates before making travel arrangements.</p>
      {quote.lines?.length ? (
        <dl className="tb-costs">
          {quote.lines.map((line) => (
            <div key={line.id + (line.visitId ?? "")}>
              <dt>
                {line.label}{" "}
                <small>
                  {quote.visits?.find((visit) => visit.id === line.visitId)?.date ?? readable(line.basis)} ·{" "}
                  {readable(line.kind)} · {line.quantity} × {money(line.unitCents)}
                </small>
              </dt>
              <dd>{money(line.unitCents == null ? null : line.unitCents * line.quantity)}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p>Itemized prices are unknown.</p>
      )}
      <p>Confirmed discounts · {money(quote.discountCents)}</p>
      <p>Reimbursement later · {money(quote.reimbursementCents)}</p>
      <p>Pending aid excluded · {money(quote.pendingAidCents)}</p>
      <h3>Before you travel</h3>
      <Items values={quote.missingItems?.map((item) => "Missing price · " + item)} />
      <Items values={quote.remainingConstraints} />
      <p>
        {quote.accessibilityVerified
          ? "Accessibility verified"
          : "Accessibility unverified. Confirm mobility, equipment and room needs with the provider."}
      </p>
      <p>Confirm arrival time, caregiver availability and time to rest.</p>
      <p>
        Cancellation · {quote.cancellationTerms ?? "Unknown"}
        <br />
        Expires · {quote.expiresAt ?? "Unknown"}
      </p>
      <Schedule visits={quote.visits} />
    </section>
  );
}

export function SiteDetailTabs({
  state,
  actions,
  onProposal,
  onReplan,
  onStudyQuestion,
}: TrialBridgeAppProps & {
  onProposal?(): void;
  onReplan?(): void;
  onStudyQuestion?(): void;
}) {
  const site = state.sites.find((item) => item.id === state.selectedSiteId);
  const panelId = useId();
  const [tab, setTab] = useState(0);
  const [stay, setStay] = useState<{ id: string; context: string } | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const [error, setError] = useState(false);
  if (!site) return null;
  const quote = state.travelBySite[site.id];
  const prefs = state.profile.preferences;
  const stays = (state.supportResourcesBySite[site.id] ?? []).filter(
    (stay) =>
      stay.id &&
      stay.category === "lodging" &&
      stay.siteId === site.id &&
      !stay.stale &&
      stay.mode !== "unavailable" &&
      stay.excerpt.trim() &&
      stay.retrievedAt &&
      /^https:\/\//i.test(stay.url),
  );
  const context = JSON.stringify([
    site.id,
    quote?.visits?.map((v) => [v.id, v.date, v.zone]),
    state.proposals.filter((p) => p.kind === "reservation").map((p) => [p.id, p.digest]),
  ]);
  const choice = stay?.context === context ? stays.find((item) => item.id === stay.id) : undefined;
  async function search(siteId: string) {
    if (searching || !actions.onFindLodging) return;
    setStay(null);
    setSearching(true);
    setSearchError(false);
    try {
      await actions.onFindLodging(siteId);
    } catch {
      setSearchError(true);
    } finally {
      setSearching(false);
    }
  }
  function move(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "Tab" && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const panel = document.getElementById(panelId);
      if (panel) {
        event.preventDefault();
        panel.focus();
      }
      return;
    }
    const next: Record<string, number> = {
      ArrowRight: (tab + 1) % tabs.length,
      ArrowLeft: (tab + tabs.length - 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    };
    if (next[event.key] === undefined) return;
    event.preventDefault();
    setTab(next[event.key]);
    document.getElementById(panelId + "-" + next[event.key])?.focus();
  }
  async function draft(kind: ProposalKind, siteId: string) {
    if (drafting) return;
    setDrafting(true);
    setError(false);
    try {
      if (kind === "reservation" && choice?.id) await actions.onCreateProposal(kind, siteId, choice.id);
      else await actions.onCreateProposal(kind, siteId);
      onProposal?.();
    } catch {
      setError(true);
    } finally {
      setDrafting(false);
    }
  }
  return (
    <section className="tb-card tb-detail" aria-label="Selected site">
      <div className="tb-eyebrow">
        <Icon name="pin" />
        {place(site)} · {site.nctId}
      </div>
      <h2 data-focus="tb-selected" tabIndex={-1}>
        {site.facility}
      </h2>

      <div role="tablist" aria-label="Site details" className="tb-tabs">
        {tabs.map((name, index) => (
          <button
            key={name}
            id={panelId + "-" + index}
            type="button"
            role="tab"
            data-study-tab={index}
            aria-controls={panelId}
            tabIndex={index === tab ? 0 : -1}
            aria-selected={index === tab}
            onClick={() => setTab(index)}
            onKeyDown={move}
          >
            {name}
          </button>
        ))}
      </div>
      <div id={panelId} tabIndex={-1} role="tabpanel" aria-labelledby={panelId + "-" + tab}>
        {tab <= 1 && (
          <div className="tb-note tb-doctor">
            <div>
              <h3 tabIndex={-1} data-focus="tb-doctor">
                Email your doctor
              </h3>
              <p>Prepare a draft for your oncologist. You can edit and copy it in your inbox.</p>
              <small>Demo only. Nothing is sent or booked.</small>
            </div>
            <button
              type="button"
              className="tb-primary"
              disabled={state.busy || drafting}
              onClick={() => draft("oncologist", site.id)}
            >
              {proposalLabels.oncologist}
            </button>
          </div>
        )}
        {tab === 0 && (
          <>
            <StudyPurpose site={site} state={state} />
            <div className="tb-grid">
              <div>
                <h3>Study information</h3>
                <p>
                  {site.phase || "Phase unknown"} · Study status {readable(site.overallStatus)}
                </p>
                <p>Site status · {readable(site.localStatus)}</p>
                <p>Last updated · {site.lastUpdated ?? "Unknown"}</p>
              </div>
              <div>
                <h3>Public contacts</h3>
                <Contacts name="Site coordinator" contacts={site.contacts} />
                <Contacts name="Central study team" contacts={site.centralContacts} />
              </div>
            </div>
            <div className="tb-note">
              <Icon name="chat" />
              Ask if this location has an opening for your study group and which records to bring. A
              recruiting study may have no openings here.
            </div>
            <h3>Support in {site.city}</h3>
            <Resources resources={state.supportResourcesBySite[site.id]} site={site} />
            <h3>Support near {state.profile.origin}</h3>
            <Resources resources={state.localResources} />
            <h3>Meal and lodging needs</h3>
            <p>
              {prefs.diet || "Meal preference unknown"} · Allergies{" "}
              {prefs.foodAllergies?.length === 0
                ? "none reported"
                : (prefs.foodAllergies?.join(", ") ?? "unknown")}{" "}
              · {prefs.accessibleRoomRequested ? "Accessible room requested" : "No accessible room requested"}
            </p>
          </>
        )}
        {tab === 1 && (
          <>
            {onStudyQuestion && (
              <button className="tb-primary" type="button" onClick={onStudyQuestion}>
                Answer a study question <Icon name="arrow" />
              </button>
            )}
            <Criteria
              findings={state.findingsBySite[site.id]}
              discussion={discussionQuestion(state.profile, site.title)}
            />
          </>
        )}
        {tab === 2 && <Benefits summary={state.benefitsBySite[site.id]} quote={quote} />}
        {tab === 3 && (
          <>
            <FlightSearch
              key={site.id + ":" + state.profile.origin}
              origin={state.profile.origin}
              city={site.city}
            />
            {actions.onFindLodging && (
              <button type="button" disabled={searching || state.busy} onClick={() => search(site.id)}>
                {searching ? "Searching…" : "Find lodging"}
              </button>
            )}
            {searchError && <p role="alert">Lodging search unavailable. Try again later.</p>}
            <StayOptions
              site={site}
              stays={stays}
              choice={choice}
              onSelect={(id) => setStay({ id, context })}
            />
            <Travel quote={quote} budget={prefs.budgetPerTripCents} />
          </>
        )}
        {tab === 4 && (
          <>
            <h2>Visit schedule</h2>
            <Schedule visits={quote?.visits} />
          </>
        )}
        {tab >= 3 && onReplan && (
          <button type="button" onClick={onReplan}>
            <Icon name="edit" />
            Change trip details
          </button>
        )}
      </div>
      <div className="tb-actions">
        <div className="tb-grid">
          <section aria-label="Care Coordinator">
            <div className="tb-eyebrow">
              <Icon name="chat" />
              Care Coordinator
            </div>
            <h3>Ask about this study</h3>
            <p>Prepare questions for the site or your insurer. Review what each draft shares.</p>
            <div className="tb-inline">
              {(["coordinator", "insurer"] as const).map((kind) => (
                <button
                  type="button"
                  className={kind === "coordinator" ? "tb-primary" : ""}
                  disabled={state.busy || drafting}
                  key={kind}
                  onClick={() => draft(kind, site.id)}
                >
                  {proposalLabels[kind]}
                </button>
              ))}
            </div>
          </section>
          <section aria-label="Booking Assistant">
            <div className="tb-eyebrow">
              <Icon name="map" />
              Booking Assistant
            </div>
            <h3>{choice?.title ?? "Plan around your visits"}</h3>
            {choice ? (
              <p>
                Planning dates · {quote?.visits?.map((v) => v.date + " · " + v.zone).join(", ") || "Unknown"}
                <br />
                Cancellation · {choice.cancellationTerms ?? "Unknown"}
              </p>
            ) : (
              <p>Choose a stay with Travel Concierge or prepare a trip draft without lodging.</p>
            )}
            <p>No reservation will be made.</p>
            <div className="tb-inline">
              {tab !== 3 && (
                <button
                  type="button"
                  onClick={() => {
                    setTab(3);
                    document.getElementById(panelId + "-3")?.focus();
                  }}
                >
                  Travel Concierge
                </button>
              )}
              <button
                type="button"
                disabled={state.busy || drafting}
                onClick={() => draft("reservation", site.id)}
              >
                {choice ? "Review reservation request" : proposalLabels.reservation}
              </button>
            </div>
          </section>
        </div>
        {error && <p role="alert">Could not prepare this draft. Please try again.</p>}
      </div>
    </section>
  );
}
