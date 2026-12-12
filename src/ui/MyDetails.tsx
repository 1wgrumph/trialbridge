"use client";
import { useEffect, useRef, useState, useId } from "react";
import type { TrialBridgeViewState } from "./types.ts";
import { money } from "./common.tsx";
import { Icon } from "./Artwork.tsx";

interface Props {
  state: TrialBridgeViewState;
  forget: boolean;
  onEdit(): void;
  onClose(): void;
  onForget(): Promise<void>;
}

export function MyDetails({ state, forget, onEdit, onClose, onForget }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [confirm, setConfirm] = useState(forget);
  const [error, setError] = useState(false);
  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);
  const { profile } = state;
  const prefs = profile.preferences;
  const areas = {
    US: "Nationwide",
    TX: "Texas",
    AUSTIN_RADIUS: "Within " + state.radiusMiles + " miles of " + profile.origin,
    REGIONAL: "Texas and neighboring states",
  };
  const facts = [
    ["Cancer type", profile.condition],
    ["Stage", profile.stage],
    ["Age", String(profile.ageYears)],
    ["Starting point", profile.origin],
    ["Search area", areas[state.geographyScope]],
    ["Most recent scan", profile.imagingDate.status === "known" ? profile.imagingDate.value : null],
    [
      "Test results",
      Object.entries(profile.biomarkers)
        .map(([name, result]) => name + " · " + (result || "Unknown"))
        .join(", "),
    ],
    ["Current treatment", profile.currentTherapy],
    [
      "Prior treatment",
      profile.priorTreatment
        .map((item) =>
          [item.agent, item.lastDose, item.line && "Line " + item.line, item.reasonStopped]
            .filter(Boolean)
            .join(" · "),
        )
        .join(", "),
    ],
    [
      "Medicines",
      profile.medications
        .map((item) => [item.name, item.frequency, item.lastDose].filter(Boolean).join(" · "))
        .join(", "),
    ],
    ["Supplements", profile.supplements?.join(", ")],
    ["Food allergies", prefs.foodAllergies?.length === 0 ? "None reported" : prefs.foodAllergies?.join(", ")],
    ["Meals", prefs.diet],
    ["Trip budget", prefs.budgetPerTripCents ? money(prefs.budgetPerTripCents) : null],
    ["Caregiver", prefs.caregiver ? "Traveling together" : null],
    ["Room accessibility", prefs.accessibleRoomRequested ? "Accessible room requested" : null],
  ];
  return (
    <dialog ref={dialog} aria-labelledby={title} onCancel={onClose} className="tb-chat tb-memory">
      <div className="tb-between">
        <h2 id={title}>{confirm ? "Forget this journey?" : "What I remember"}</h2>
        <button type="button" className="tb-link" aria-label="Close details" onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>
      {confirm ? (
        <>
          <p>
            This clears the current profile, search, drafts and conversation preferences. You can’t undo it.
          </p>
          <div className="tb-inline tb-actions">
            <button type="button" onClick={onClose}>
              Keep my journey
            </button>
            <button
              type="button"
              className="tb-primary"
              disabled={state.busy}
              onClick={async () => {
                try {
                  await onForget();
                } catch {
                  setError(true);
                }
              }}
            >
              Forget this journey
            </button>
          </div>
          {(error || state.error) && (
            <p role="alert">Check the current journey. We couldn't confirm the reset.</p>
          )}
        </>
      ) : (
        <>
          <p>These details belong to this session. Only confirmed changes appear here.</p>
          <dl className="tb-costs">
            {facts
              .filter(([, value]) => value)
              .map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
          </dl>
          <details>
            <summary>Details still unknown</summary>
            <p>
              {facts
                .filter(([, value]) => !value)
                .map(([label]) => label)
                .join(", ") || "No missing details."}
            </p>
          </details>
          <div className="tb-inline tb-actions">
            <button type="button" className="tb-primary" onClick={onEdit}>
              Edit profile
            </button>
            <button type="button" onClick={() => setConfirm(true)}>
              Forget my details
            </button>
          </div>
        </>
      )}
    </dialog>
  );
}
