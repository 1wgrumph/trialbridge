"use client";

import { useEffect, useId, useRef, useState } from "react";
import { answerPatch, type nextQuestion } from "../navigator/skills/index.ts";
import { Icon } from "./Artwork.tsx";
import { Citation, readable } from "./common.tsx";
import {
  conditionSuggestions,
  oncologyConditions,
  originOptions,
  publicOrigin,
  isSupportedZip,
  publicStage,
  stageOptions,
} from "../navigator/skills/patient-onboarding/conditions.ts";
import type { ClinicalFinding, CustomProfileInput, TrialBridgeAppProps } from "./types.ts";

const steps = ["About this sample", "Tests and results", "Treatment history", "Travel and meals"];

export function CancerType({ value, onChange }: { value: string; onChange(value: string): void }) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState(value);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const matches = conditionSuggestions(query);
  const needsLocation = /squamous/i.test(query) && matches.length === 0;
  function choose(condition: string) {
    if (!oncologyConditions.includes(condition)) return;
    input.current?.setCustomValidity("");
    setQuery(condition);
    setOpen(false);
    setActive(-1);
    onChange(condition);
  }
  function move(direction: number) {
    if (!matches.length) return;
    const next =
      active === -1 && direction < 0
        ? matches.length - 1
        : (active + direction + matches.length) % matches.length;
    setOpen(true);
    setActive(next);
    document.getElementById(`${id}-option-${next}`)?.scrollIntoView({ block: "nearest" });
  }
  return (
    <div className="tb-combo">
      <label htmlFor={id}>Cancer type</label>
      <input
        id={id}
        ref={input}
        role="combobox"
        autoComplete="off"
        required
        maxLength={100}
        aria-autocomplete="list"
        aria-expanded={open && matches.length > 0}
        aria-controls={id + "-choices"}
        aria-activedescendant={open && active >= 0 ? `${id}-option-${active}` : undefined}
        aria-describedby={id + "-hint"}
        placeholder="Choose a cancer type"
        value={query}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={() => {
          setOpen(false);
          setActive(-1);
        }}
        onChange={(event) => {
          setQuery(event.target.value);
          event.target.setCustomValidity("Choose a cancer type from the list.");
          onChange("");
          setActive(-1);
          setOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            move(event.key === "ArrowDown" ? 1 : -1);
          } else if (event.key === "Enter" && open) {
            event.preventDefault();
            if (active >= 0) choose(matches[active]);
          } else if (event.key === "Escape") {
            event.preventDefault();
            setOpen(false);
            setActive(-1);
          }
        }}
      />
      <div
        id={id + "-choices"}
        role="listbox"
        aria-label="Cancer type suggestions"
        hidden={!open || !matches.length}
      >
        {matches.map((name, index) => (
          <button
            type="button"
            key={name}
            role="option"
            tabIndex={-1}
            aria-selected={index === active}
            id={`${id}-option-${index}`}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => choose(name)}
          >
            {name}
          </button>
        ))}
      </div>
      <small id={id + "-hint"} role="status">
        {needsLocation
          ? "Where did the cancer start? Add the part of the body your care team mentioned."
          : !matches.length
            ? "Try a shorter word or ask the care team for the cancer type."
            : value && query === value
              ? "Selected from the list."
              : "Type a few letters or use your keyboard’s dictation, then choose a match."}
      </small>
    </div>
  );
}

function Stage({ value, onChange }: { value: string; onChange(value: string): void }) {
  return (
    <label>
      What stage were you told?
      <select value={publicStage(value) ?? ""} onChange={(event) => onChange(event.target.value)}>
        <option value="">I don't know / Skip</option>
        {stageOptions.map((stage) => (
          <option key={stage}>{stage}</option>
        ))}
      </select>
    </label>
  );
}

function Origin({ value, onChange }: { value: string; onChange(value: string): void }) {
  const [zip, setZip] = useState(isSupportedZip(value));
  const invalid = value.length === 5 && !isSupportedZip(value);
  return (
    <div>
      {zip ? (
        <>
          <label>
            ZIP code
            <input
              required
              inputMode="numeric"
              pattern="[0-9]{5}"
              maxLength={5}
              autoComplete="off"
              value={value}
              aria-invalid={invalid}
              onChange={(event) => {
                const digits = event.target.value.replace(/[^0-9]/g, "");
                event.target.setCustomValidity(
                  isSupportedZip(digits) ? "" : "Choose a supported ZIP code or use a city.",
                );
                onChange(digits);
              }}
            />
          </label>
          {invalid && <p role="alert">We couldn't find that ZIP code. Choose a city instead.</p>}
          <small>Your ZIP stays in this app.</small>
        </>
      ) : (
        <label>
          Starting location
          <select required value={value} onChange={(event) => onChange(event.target.value)}>
            <option value="">Choose a starting city</option>
            {originOptions.map((origin) => (
              <option key={origin}>{origin}</option>
            ))}
          </select>
        </label>
      )}
      <button
        type="button"
        className="tb-link"
        onClick={() => {
          onChange("");
          setZip(!zip);
        }}
      >
        {zip ? "Use a city instead" : "Use a ZIP code"}
      </button>
    </div>
  );
}

export function Radius({ miles, onChange }: { miles?: number; onChange(miles?: number): void }) {
  return (
    <label>
      How far could you travel?
      <select value={miles ?? ""} onChange={(event) => onChange(Number(event.target.value) || undefined)}>
        <option value="">Nationwide</option>
        {[25, 50, 100, 150, 250].map((distance) => (
          <option key={distance} value={distance}>
            Within {distance} miles
          </option>
        ))}
      </select>
    </label>
  );
}

function Age({ value, onChange }: { value: string; onChange(value: string): void }) {
  return (
    <label>
      Age in years
      <input
        type="number"
        required
        min="1"
        max="120"
        step="1"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

export function CustomProfileStart({
  initial = {},
  busy,
  onSearch,
  onBack,
}: {
  initial?: Partial<CustomProfileInput>;
  busy?: boolean;
  onSearch?: (input: CustomProfileInput) => void | Promise<void>;
  onBack(): void;
}) {
  const [condition, setCondition] = useState(initial.condition ?? "");
  const [age, setAge] = useState(initial.ageYears?.toString() ?? "");
  const [stage, setStage] = useState(initial.stage ?? "");
  const [origin, setOrigin] = useState(initial.origin ?? "");
  const [radiusMiles, setRadiusMiles] = useState(initial.radiusMiles);
  const [starting, setStarting] = useState(false);
  const [failed, setFailed] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);
  async function search() {
    if (!onSearch || starting || busy || !oncologyConditions.includes(condition) || !publicOrigin(origin))
      return;
    setStarting(true);
    setFailed(false);
    try {
      await onSearch({
        condition,
        ageYears: Number(age),
        origin,
        stage,
        ...(radiusMiles ? { radiusMiles } : {}),
      });
    } catch {
      setFailed(true);
    } finally {
      setStarting(false);
    }
  }
  return (
    <form
      className="tb-card tb-guide"
      onSubmit={(event) => {
        event.preventDefault();
        void search();
      }}
    >
      <span className="tb-eyebrow">
        <Icon name="profile" />
        Fictional profile
      </span>
      <h1 tabIndex={-1} ref={heading}>
        Who are we searching for?
      </h1>
      <p>
        Choose a cancer type and a starting city or ZIP for a sample patient. Use a fictional age and leave
        personal details out.
      </p>
      <CancerType value={condition} onChange={setCondition} />
      <div className="tb-grid">
        <Age value={age} onChange={setAge} />
        <Stage value={stage} onChange={setStage} />
      </div>
      <div className="tb-grid">
        <Origin value={origin} onChange={setOrigin} />
        <Radius miles={radiusMiles} onChange={setRadiusMiles} />
      </div>
      <div className="tb-fine tb-inline">
        <Icon name="map" />
        Distances are straight-line estimates from the center of the area.
      </div>
      {!onSearch && <p role="status">Custom search is unavailable in this session.</p>}
      {failed && <p role="alert">We couldn't open this profile. Check the selections and try again.</p>}
      <div className="tb-actions tb-between">
        <button type="button" onClick={onBack} disabled={busy || starting}>
          Back
        </button>
        <button
          className="tb-primary"
          type="submit"
          disabled={busy || starting || !onSearch || !condition || !age || !publicOrigin(origin)}
        >
          Search for trials <Icon name="arrow" />
        </button>
      </div>
    </form>
  );
}

function Optional({
  label,
  value,
  onChange,
  type = "text",
}: {
  label: string;
  value: string | null;
  onChange(value: string | null): void;
  type?: string;
}) {
  const [skip, setSkip] = useState(false);
  return (
    <div className="tb-field">
      <label>
        {label}
        <input
          maxLength={80}
          type={type}
          value={value ?? ""}
          placeholder="Unknown"
          onChange={(event) => {
            setSkip(false);
            onChange(event.target.value || null);
          }}
        />
      </label>
      <div className="tb-inline">
        <button
          type="button"
          className="tb-link"
          onClick={() => {
            setSkip(true);
            onChange(null);
          }}
        >
          Skip
        </button>
        <button
          type="button"
          className="tb-link"
          onClick={() => {
            setSkip(false);
            onChange(null);
          }}
        >
          I don't know
        </button>
        {skip && !value && <small>Skipped</small>}
      </div>
    </div>
  );
}

export function ProfileSetup({ state, actions, onClose }: TrialBridgeAppProps & { onClose(): void }) {
  const heading = useId();
  const [step, setStep] = useState(0);
  // Stable local keys follow each editable row and never enter the saved profile.
  const nextRow = useRef(0);
  const [draft, setDraft] = useState(() => ({
    ...state.profile,
    priorTreatment: state.profile.priorTreatment.map((row, index) => ({
      ...row,
      rowKey: `treatment-${index}`,
    })),
    medications: state.profile.medications.map((row, index) => ({ ...row, rowKey: `medicine-${index}` })),
  }));
  function patch(data: Partial<typeof draft>) {
    setDraft((previous) => ({ ...previous, ...data }));
  }
  const prefs = draft.preferences;
  function preferences(data: Partial<typeof prefs>) {
    patch({ preferences: { ...prefs, ...data } });
  }
  const [budget, setBudget] = useState(
    prefs.budgetPerTripCents ? String(prefs.budgetPerTripCents / 100) : "",
  );
  const [age, setAge] = useState(String(draft.ageYears));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const finalStep = step === steps.length - 1;
  function go(index: number) {
    setStep(index);
    document.getElementById(heading)?.focus();
  }
  async function save() {
    setSaving(true);
    setError(false);
    try {
      await actions.onUpdateProfile({
        ...draft,
        priorTreatment: draft.priorTreatment.map(({ agent, lastDose, line, reasonStopped }) => ({
          agent,
          lastDose,
          line,
          reasonStopped,
        })),
        medications: draft.medications.map(({ name, frequency, lastDose }) => ({
          name,
          frequency,
          lastDose,
        })),
        ageYears: Number(age),
        preferences: { ...prefs, budgetPerTripCents: Math.round(Number(budget) * 100) },
      });
      onClose();
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  }
  return (
    <form
      className="tb-profile tb-card"
      onSubmit={(event) => {
        event.preventDefault();
        if (finalStep) void save();
        else go(step + 1);
      }}
    >
      <div className="tb-between">
        <span className="tb-eyebrow">
          Sample profile · Step {step + 1} of {steps.length}
        </span>
        <button className="tb-link" type="button" onClick={onClose}>
          Cancel
        </button>
      </div>
      <h1 tabIndex={-1} id={heading}>
        {steps[step]}
      </h1>
      <p>Use fictional details only. You can leave optional answers unknown.</p>
      <div className="tb-progress" aria-hidden="true">
        {steps.map((name, index) => (
          <span key={name} data-filled={index <= step} />
        ))}
      </div>
      {step === 0 && (
        <div className="tb-grid">
          <CancerType
            value={draft.condition}
            onChange={(condition) => {
              if (!condition || condition === draft.condition) return;
              patch({
                condition,
                stage: "",
                biomarkers: {},
                priorTreatment: [],
                medications: [],
                currentTherapy: null,
                supplements: null,
                imagingDate: { status: "unknown" },
                performanceStatus: null,
                labResults: null,
                visitConfirmed: false,
              });
            }}
          />
          <Age value={age} onChange={setAge} />
          <Stage value={draft.stage} onChange={(stage) => patch({ stage })} />
          <Origin value={draft.origin} onChange={(origin) => patch({ origin })} />
          {draft.condition !== state.profile.condition && (
            <p role="status">
              Changing the cancer type clears the previous sample's clinical history. You can review these
              fields before saving.
            </p>
          )}
        </div>
      )}
      {step === 1 && (
        <>
          <p>
            Use results reported by the sample patient's care team. The trial team reviews any unanswered
            questions.
          </p>
          <div className="tb-grid">
            <Optional
              label="Most recent imaging date"
              type="date"
              value={draft.imagingDate.status === "known" ? draft.imagingDate.value : null}
              onChange={(value) =>
                patch({ imagingDate: value ? { status: "known", value } : { status: "unknown" } })
              }
            />
            <Optional
              label="Reported performance status"
              value={draft.performanceStatus}
              onChange={(performanceStatus) => patch({ performanceStatus })}
            />
            {Object.entries(draft.biomarkers).map(([name, value]) => (
              <Optional
                key={name}
                label={name + " result"}
                value={value}
                onChange={(result) => patch({ biomarkers: { ...draft.biomarkers, [name]: result } })}
              />
            ))}
            {Object.entries(draft.labResults ?? {}).map(([name, value]) => (
              <Optional
                key={name}
                type="number"
                label={name}
                value={String(value)}
                onChange={(result) => {
                  const labResults = { ...draft.labResults };
                  if (result) labResults[name] = Number(result);
                  else delete labResults[name];
                  patch({ labResults });
                }}
              />
            ))}
          </div>
          {!draft.labResults && <p>Lab results are unknown. Ask the team which tests they need.</p>}
        </>
      )}
      {step === 2 && (
        <>
          {draft.priorTreatment.map((row, index) => {
            function edit(change: Partial<typeof row>) {
              patch({
                priorTreatment: draft.priorTreatment.map((item, i) =>
                  i === index ? { ...item, ...change } : item,
                ),
              });
            }
            return (
              <fieldset key={row.rowKey}>
                <legend>Previous treatment {index + 1}</legend>
                <div className="tb-grid">
                  <label>
                    Treatment, surgery or radiation
                    <input
                      maxLength={80}
                      required
                      value={row.agent}
                      onChange={(e) => edit({ agent: e.target.value })}
                    />
                  </label>
                  <label>
                    Last dose or procedure date
                    <input
                      type="date"
                      required
                      value={row.lastDose}
                      onChange={(e) => edit({ lastDose: e.target.value })}
                    />
                  </label>
                  <Optional
                    label="Line of therapy"
                    type="number"
                    value={row.line?.toString() ?? null}
                    onChange={(v) => edit({ line: v ? Number(v) : null })}
                  />
                  <Optional
                    label="Why did it end?"
                    value={row.reasonStopped}
                    onChange={(reasonStopped) => edit({ reasonStopped })}
                  />
                </div>
                <button
                  className="tb-link"
                  type="button"
                  onClick={() =>
                    patch({ priorTreatment: draft.priorTreatment.filter((_, i) => i !== index) })
                  }
                >
                  Remove treatment
                </button>
              </fieldset>
            );
          })}
          <button
            type="button"
            onClick={() =>
              patch({
                priorTreatment: [
                  ...draft.priorTreatment,
                  {
                    rowKey: `new-${nextRow.current++}`,
                    agent: "",
                    lastDose: "",
                    line: null,
                    reasonStopped: null,
                  },
                ],
              })
            }
          >
            Add treatment
          </button>
          <div className="tb-grid">
            <Optional
              label="Current therapy"
              value={draft.currentTherapy}
              onChange={(currentTherapy) => patch({ currentTherapy })}
            />
            <Optional
              label={
                draft.supplements?.length === 0
                  ? "Supplements · None reported"
                  : "Supplements, separated by commas"
              }
              value={draft.supplements?.join(",") ?? null}
              onChange={(value) => patch({ supplements: value?.split(",") ?? null })}
            />
          </div>
          {draft.medications.map((row, index) => {
            function edit(change: Partial<typeof row>) {
              patch({
                medications: draft.medications.map((item, i) =>
                  i === index ? { ...item, ...change } : item,
                ),
              });
            }
            return (
              <fieldset key={row.rowKey}>
                <legend>Medicine {index + 1}</legend>
                <div className="tb-grid">
                  <label>
                    Name
                    <input
                      maxLength={80}
                      required
                      value={row.name}
                      onChange={(e) => edit({ name: e.target.value })}
                    />
                  </label>
                  <label>
                    How often?
                    <input
                      maxLength={80}
                      value={row.frequency}
                      onChange={(e) => edit({ frequency: e.target.value })}
                    />
                  </label>
                  <Optional
                    label="Most recent dose"
                    type="date"
                    value={row.lastDose}
                    onChange={(lastDose) => edit({ lastDose })}
                  />
                </div>
                <button
                  className="tb-link"
                  type="button"
                  onClick={() => patch({ medications: draft.medications.filter((_, i) => i !== index) })}
                >
                  Remove medicine
                </button>
              </fieldset>
            );
          })}
          <button
            type="button"
            onClick={() =>
              patch({
                medications: [
                  ...draft.medications,
                  { rowKey: `new-${nextRow.current++}`, name: "", frequency: "", lastDose: null },
                ],
              })
            }
          >
            Add medicine
          </button>
        </>
      )}
      {step === 3 && (
        <div className="tb-grid">
          <label>
            Budget per trip in USD
            <input
              type="number"
              min="0"
              max="10000000"
              step="0.01"
              placeholder="Not set"
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
            />
          </label>
          <Optional
            label="Meal preference"
            value={prefs.diet}
            onChange={(diet) => preferences({ diet: diet ?? "" })}
          />
          <Optional
            label={
              prefs.foodAllergies?.length === 0
                ? "Food allergies · None reported"
                : "Food allergies, separated by commas"
            }
            value={prefs.foodAllergies?.join(",") ?? null}
            onChange={(value) => preferences({ foodAllergies: value?.split(",") ?? null })}
          />
          <Optional
            label="Preferred language"
            value={prefs.language}
            onChange={(language) => preferences({ language: language ?? "" })}
          />
          <label className="tb-check">
            <input
              type="checkbox"
              checked={prefs.caregiver}
              onChange={(e) => preferences({ caregiver: e.target.checked })}
            />
            A caregiver can come with me
          </label>
          <label className="tb-check">
            <input
              type="checkbox"
              checked={prefs.accessibleRoomRequested}
              onChange={(e) => preferences({ accessibleRoomRequested: e.target.checked })}
            />
            Request an accessible room
          </label>
        </div>
      )}
      {(error || state.error) && (
        <p role="alert">{state.error ?? "Could not save this sample. Please try again."}</p>
      )}
      <div className="tb-between tb-actions">
        <button type="button" disabled={saving} onClick={() => (step === 0 ? onClose() : go(step - 1))}>
          Back
        </button>
        <button className="tb-primary" disabled={state.busy || saving} type="submit">
          {finalStep ? "Save profile" : "Continue"}
        </button>
      </div>
    </form>
  );
}

interface GuidedProfileProps extends TrialBridgeAppProps {
  question: ReturnType<typeof nextQuestion>;
  evidence?: ClinicalFinding;
  onStep(key: string, outcome: "answered" | "skipped" | "unknown"): void;
  onPause(): void;
}

const unknownHelp =
  "This leaves the question unanswered. Your saved details stay the same. You can ask your care team later.";
export function GuidedProfile({ state, actions, question, evidence, onStep, onPause }: GuidedProfileProps) {
  const hint = useId();
  const [choice, setChoice] = useState<string | null | undefined>(undefined);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);
  async function confirm() {
    if (!question || choice === undefined || pending) return;
    const patch = answerPatch(state.profile, question.key, choice);
    if (choice !== null && !Object.keys(patch).length) {
      setFailed(true);
      return;
    }
    setPending(true);
    setFailed(false);
    try {
      if (Object.keys(patch).length) await actions.onUpdateProfile(patch);
      onStep(question.key, choice === null ? "unknown" : "answered");
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }
  const blocked = state.busy || pending;
  return (
    <section className="tb-card tb-guide" aria-label="Guided sample profile">
      <div className="tb-between">
        <span className="tb-eyebrow">
          <Icon name="profile" />
          Sample profile
        </span>
        {question && (
          <button className="tb-link" type="button" disabled={pending} onClick={onPause}>
            Pause for now
          </button>
        )}
      </div>
      <p>
        {state.profile.condition} · {state.profile.stage || "Stage unknown"} · {state.profile.origin}
      </p>
      <h1 tabIndex={-1} ref={heading}>
        {question?.prompt ?? "You can explore sites now."}
      </h1>
      {question ? (
        <>
          <details>
            <summary>Why we ask</summary>
            <p>{question.why}</p>
            {evidence && (
              <>
                <blockquote>{evidence.sourcePassage}</blockquote>
                <Citation
                  url={evidence.sourceUrl}
                  label={`Study criteria · ${readable(evidence.mode ?? state.providerModes.registry)}`}
                  at={evidence.retrievedAt}
                />
              </>
            )}
          </details>
          {choice === undefined ? (
            <>
              <p>Choose a fictional answer. You can skip this question.</p>
              <div className="tb-choices">
                {question.options?.map((option) => (
                  <button key={option} type="button" onClick={() => setChoice(option)}>
                    {option}
                    <Icon name="arrow" />
                  </button>
                ))}
              </div>
              <div className="tb-inline tb-actions">
                <div className="tb-unknown">
                  <button
                    type="button"
                    aria-describedby={hint}
                    className="tb-link"
                    onClick={() => setChoice(null)}
                  >
                    I don't know
                  </button>
                  <span role="tooltip" id={hint}>
                    {unknownHelp}
                  </span>
                </div>
                <button type="button" className="tb-link" onClick={() => onStep(question.key, "skipped")}>
                  Skip
                </button>
              </div>
            </>
          ) : (
            <div aria-live="polite">
              <div className="tb-note">
                <Icon name="edit" />
                <div>
                  <strong>{choice ?? "Unknown"}</strong>
                  <p>{choice === null ? unknownHelp : "Confirm this answer to update the sample profile."}</p>
                </div>
              </div>
              <div className="tb-inline tb-actions">
                <button className="tb-primary" type="button" disabled={blocked} onClick={confirm}>
                  Confirm answer
                </button>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => {
                    setChoice(undefined);
                    setFailed(false);
                  }}
                >
                  Change answer
                </button>
              </div>
              {failed && <p role="alert">We couldn't confirm that answer. Please try again.</p>}
            </div>
          )}
        </>
      ) : (
        <>
          <p>
            The next step is to compare sites. Any unanswered details stay unknown until you choose to edit
            the profile.
          </p>
          <button type="button" className="tb-primary" onClick={onPause}>
            Explore trial sites <Icon name="arrow" />
          </button>
        </>
      )}
      <div className="tb-fine tb-inline" role="status">
        <Icon name="map" />
        {pending ? (
          "Saving your answer…"
        ) : state.busy ? (
          "Checking for trial sites…"
        ) : state.providerModes.registry === "unavailable" ? (
          "Registry unavailable. You can retry from the site list."
        ) : question ? (
          <button type="button" className="tb-primary" onClick={onPause}>
            View results · {state.sites.length} sites shown <Icon name="arrow" />
          </button>
        ) : (
          state.sites.length + " sites shown · " + state.studyCount + " studies"
        )}
      </div>
    </section>
  );
}
