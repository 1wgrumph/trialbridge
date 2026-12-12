"use client";

import { useId, useEffect, useRef, useState } from "react";
import {
  questionIntent,
  NavigatorQuestions,
  ConversationLog,
  type NavigatorConversation,
} from "./Navigator.tsx";
import { Icon } from "./Artwork.tsx";
import { Items, Schedule } from "./SiteDetailTabs.tsx";
import { money, place } from "./common.tsx";
import type { ScenarioPatchInput, TrialBridgeAppProps } from "./types.ts";

export function ScenarioChat({
  state,
  actions,
  onClose,
  onReview,
  structured = false,
  conversation,
  initialMessage = "",
}: TrialBridgeAppProps & {
  onClose?(): void;
  onReview?(): void;
  structured?: boolean;
  initialMessage?: string;
  conversation?: NavigatorConversation;
}) {
  const titleId = useId();
  const site = state.sites.find((item) => item.id === state.selectedSiteId);
  const quote = site && state.travelBySite[site.id];
  const visits = quote?.visits ?? [];
  const prefs = state.profile.preferences;
  const [form, setForm] = useState(structured);
  const [message, setMessage] = useState(initialMessage);
  const [submitted, setSubmitted] = useState("");
  const [budget, setBudget] = useState("");
  const [caregiver, setCaregiver] = useState("");
  const [visitId, setVisitId] = useState("");
  const [days, setDays] = useState("");
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const preview = state.scenarioPreview;
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  async function run(operation: () => void | Promise<void>) {
    setWorking(true);
    setError("");
    try {
      await operation();
    } catch {
      setError("We couldn't update the scenario. Check the changes and try again.");
    } finally {
      setWorking(false);
    }
  }
  const intent = form || !message.trim() ? "preview" : questionIntent(message);
  const [chooseTopic, setChooseTopic] = useState(false);
  function propose() {
    if (intent === "choose") {
      setChooseTopic(true);
      return;
    }
    if (intent !== "preview") {
      setMessage("");
      setChooseTopic(false);
      void conversation?.ask(intent);
      return;
    }
    const patch: ScenarioPatchInput = {};
    if (budget) patch.budgetCents = Math.round(Number(budget) * 100);
    if (caregiver) patch.caregiver = caregiver === "yes";
    if (visitId && Number(days)) patch.moveVisit = { visitId, days: Number(days) };
    if (form && !Object.keys(patch).length) {
      setError("Choose a change to preview.");
      return;
    }
    setSubmitted(form ? "Trip details" : message.trim());
    void run(() => actions.onPreviewScenario(form ? patch : message.trim()));
  }
  const busy = working || state.busy || conversation?.pending;
  return (
    <dialog className="tb-chat" aria-labelledby={titleId} ref={dialog} onCancel={onClose}>
      <div className="tb-between">
        <span className="tb-eyebrow">
          <Icon name="chat" />
          Your trial navigator
        </span>
        <button type="button" className="tb-link" aria-label="Close chat" onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>
      <h2 id={titleId}>Ask TrialBridge</h2>
      <p>
        {site
          ? site.facility + " · " + place(site)
          : "Select a site to ask about that trial or preview a trip."}
      </p>
      {site && conversation && (
        <>
          <ConversationLog turns={conversation.turns} />
          <NavigatorQuestions
            onAsk={(topic) => {
              setChooseTopic(false);
              setMessage("");
              void conversation.ask(topic);
            }}
            busy={busy}
          />
        </>
      )}
      {site && (
        <h3>{form || preview ? "Preview a trip change" : "Ask about this site or change your trip"}</h3>
      )}
      <small>
        {prefs.budgetPerTripCents
          ? `Saved budget · ${money(prefs.budgetPerTripCents)} per trip`
          : "Trip budget not set"}{" "}
        · {prefs.caregiver ? "With a caregiver" : "Without a caregiver"}
      </small>
      {!preview && site && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            propose();
          }}
        >
          <div className="tb-segment">
            <button type="button" aria-pressed={!form} onClick={() => setForm(false)}>
              Ask or replan
            </button>
            <button type="button" aria-pressed={form} onClick={() => setForm(true)}>
              Edit trip details
            </button>
          </div>
          {form ? (
            <>
              <label>
                New budget per trip in USD
                <input
                  type="number"
                  min="0"
                  max="10000000"
                  step="0.01"
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                  placeholder="Unchanged"
                />
              </label>
              <label>
                Can a caregiver come?
                <select value={caregiver} onChange={(e) => setCaregiver(e.target.value)}>
                  <option value="">Unchanged</option>
                  <option value="yes">Yes</option>
                  <option value="no">No</option>
                </select>
              </label>
              <label>
                Visit to move
                <select value={visitId} onChange={(e) => setVisitId(e.target.value)}>
                  <option value="">Keep dates</option>
                  {visits.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.date} · {v.zone}
                    </option>
                  ))}
                </select>
              </label>
              {visitId && (
                <label>
                  Days to move, negative for earlier
                  <input
                    type="number"
                    required
                    min="-30"
                    max="30"
                    value={days}
                    onChange={(e) => setDays(e.target.value)}
                  />
                </label>
              )}
            </>
          ) : (
            <label>
              What would you like to know or change?
              <textarea
                maxLength={400}
                rows={3}
                value={message}
                onChange={(e) => {
                  setMessage(e.target.value);
                  setChooseTopic(false);
                }}
                placeholder="Why was this study picked? Can I move my visit three days later?"
              />
            </label>
          )}
          {chooseTopic && !form && (
            <p role="status" className="tb-note">
              Choose a topic above. TrialBridge can explain the listing, prepare questions for the coordinator
              or look for travel help.
            </p>
          )}
          <p>Use fictional details only. Trip changes stay in preview until you save.</p>
          <button type="submit" className="tb-primary" disabled={busy || !site || (!form && !message.trim())}>
            {intent === "preview"
              ? "Preview scenario"
              : intent === "choose"
                ? "Choose a topic"
                : intent === "trial"
                  ? "Ask about the study"
                  : intent === "care"
                    ? "Ask about coordination"
                    : "Ask about travel"}
          </button>
        </form>
      )}
      {preview && (
        <section aria-label="Proposed changes" className="tb-entry" aria-live="polite">
          {submitted && <p>{submitted}</p>}
          {preview.answer && <p>{preview.answer}</p>}
          {preview.sourceIds?.length && site ? (
            <small>
              Source · {site.facility} · {site.nctId}
            </small>
          ) : null}
          {!preview.clinicalReviewRequired && (
            <>
              <h3>What changes</h3>
              <Items
                values={preview.changedFields.map((field) =>
                  field === "moveVisit"
                    ? "Visit date"
                    : field === "budgetCents"
                      ? "Trip budget"
                      : field === "caregiver"
                        ? "Caregiver availability"
                        : field,
                )}
                fallback="No changes proposed."
              />
              <div className="tb-between">
                <div>
                  <small>Before · estimate</small>
                  <h3>
                    {preview.beforePartial && "At least "}
                    {money(preview.beforeCents)}
                  </h3>
                </div>
                <Icon name="arrow" />
                <div>
                  <small>After · estimate</small>
                  <h3>
                    {preview.afterPartial && "At least "}
                    {money(preview.afterCents)}
                  </h3>
                </div>
              </div>
              {preview.budgetCents != null && preview.budgetCents > 0 && (
                <p>
                  Revised budget · {money(preview.budgetCents)}
                  {preview.afterCents > preview.budgetCents &&
                    " · " + money(preview.afterCents - preview.budgetCents) + " over budget"}
                </p>
              )}
              <h3>Affected visits</h3>
              <Items
                values={preview.affectedVisits.map((id) => {
                  const oldVisit = visits.find((v) => v.id === id);
                  const newVisit = preview.visits?.find((v) => v.id === id);
                  return (
                    [oldVisit?.date, newVisit?.date].filter(Boolean).join(" → ") ||
                    "Visit date needs confirmation"
                  );
                })}
                fallback="No dates changed."
              />
              {preview.visits?.length ? <Schedule visits={preview.visits} /> : null}
              <h3>Still to confirm</h3>
              <Items
                values={[...preview.missingFacts, ...(preview.remainingConstraints ?? [])]}
                fallback="No open questions listed."
              />
              {preview.staleProposalIds?.length ? (
                <>
                  <h3>Needs fresh approval</h3>
                  <Items
                    values={preview.staleProposalIds.map(
                      (id) => state.proposals.find((item) => item.id === id)?.recipient ?? "Previous request",
                    )}
                  />
                  <p>Cancellation terms · {quote?.cancellationTerms ?? "Unknown"}</p>
                </>
              ) : null}
            </>
          )}
          {preview.clinicalReviewRequired ? (
            <>
              <p>Review clinical details in the sample profile before making this change.</p>
              <button type="button" onClick={onReview}>
                Review profile fields
              </button>
            </>
          ) : (
            <button
              type="button"
              className="tb-primary"
              disabled={busy || !preview.changedFields.length}
              onClick={() => run(actions.onSaveScenario)}
            >
              Save preferences
            </button>
          )}
        </section>
      )}
      {(preview || state.canUndo) && (
        <button type="button" className="tb-link" disabled={busy} onClick={() => run(actions.onUndoScenario)}>
          <Icon name="reset" />
          Undo
        </button>
      )}
      {busy && <p role="status">Updating scenario…</p>}
      {(error || state.error) && <p role="alert">{error || state.error}</p>}
    </dialog>
  );
}
