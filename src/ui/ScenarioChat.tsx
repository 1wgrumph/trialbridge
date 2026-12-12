"use client";

import { useId, useEffect, useRef, useState } from "react";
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
}: TrialBridgeAppProps & {
  onClose?(): void;
  onReview?(): void;
  structured?: boolean;
}) {
  const titleId = useId();
  const site = state.sites.find((item) => item.id === state.selectedSiteId);
  const quote = site && state.travelBySite[site.id];
  const visits = quote?.visits ?? [];
  const prefs = state.profile.preferences;
  const [form, setForm] = useState(structured);
  const [message, setMessage] = useState("");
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
  function propose() {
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
  const busy = working || state.busy;
  return (
    <dialog className="tb-chat" aria-labelledby={titleId} ref={dialog} onCancel={onClose}>
      <div className="tb-between">
        <span className="tb-eyebrow">
          <Icon name="chat" />
          Scenario preview
        </span>
        <button type="button" className="tb-link" aria-label="Close chat" onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>
      <h2 id={titleId}>Ask TrialBridge</h2>
      <p>{site ? site.facility + " · " + place(site) : "Select a site to preview its trip."}</p>
      <small>
        {prefs.budgetPerTripCents
          ? `Saved budget · ${money(prefs.budgetPerTripCents)} per trip`
          : "Trip budget not set"}{" "}
        · {prefs.caregiver ? "With a caregiver" : "Without a caregiver"}
      </small>
      {!preview && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            propose();
          }}
        >
          <div className="tb-segment">
            <button type="button" aria-pressed={!form} onClick={() => setForm(false)}>
              Ask a question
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
              What would you like to change?
              <textarea
                maxLength={400}
                rows={5}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="What if I move my first visit three days later and travel without a caregiver?"
              />
            </label>
          )}
          <p>Use fictional details only. A preview leaves your saved preferences unchanged.</p>
          <button type="submit" className="tb-primary" disabled={busy || !site || (!form && !message.trim())}>
            Preview scenario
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
