"use client";
import { useState, useRef } from "react";
import type { IntakeDraft } from "../navigator/skills/patient-onboarding/conversation.ts";
import {
  publicCondition,
  publicOrigin,
  publicStage,
} from "../navigator/skills/patient-onboarding/conditions.ts";
import { Radius } from "./ProfileSetup.tsx";
import { ConversationConsent, useAssistant, type Consent } from "./ConversationConsent.tsx";
import { Dictate } from "./Dictate.tsx";
import { Icon } from "./Artwork.tsx";
import type { CustomProfileInput } from "./types.ts";

function followUp(draft: IntakeDraft) {
  if (draft.suggestions?.length) return "Which cancer type did you mean?";
  if (draft.ambiguous || !publicCondition(draft.condition ?? ""))
    return "Where did the cancer start? For example, lung or skin.";
  if (!publicOrigin(draft.origin ?? "")) return "What starting city or five-digit ZIP should I use?";
  if (!draft.ageYears) return "How old is the person looking for a trial?";
  return "";
}
export function approved(draft: IntakeDraft): CustomProfileInput | null {
  const condition = publicCondition(draft.condition ?? "");
  const origin = publicOrigin(draft.origin ?? "");
  const stage = publicStage(draft.stage ?? "");
  const { ageYears, radiusMiles } = draft;
  if (
    !condition ||
    draft.ambiguous ||
    !origin ||
    !ageYears ||
    !Number.isInteger(ageYears) ||
    ageYears < 1 ||
    ageYears > 120 ||
    stage === null
  )
    return null;
  return {
    condition,
    origin: origin.label,
    ageYears,
    stage,
    ...(radiusMiles && [25, 50, 100, 150, 250].includes(radiusMiles) ? { radiusMiles } : {}),
  };
}

interface Props {
  consent: Consent;
  busy?: boolean;
  onSearch?(input: CustomProfileInput): Promise<void>;
  onExample(): void;
  onForm(draft: IntakeDraft): void;
}
export function IntakeChat({ busy: working, consent, onSearch, onExample, onForm }: Props) {
  const assistant = useAssistant(consent);
  const busy = assistant.thinking || working;
  const [text, setText] = useState("");
  const [turns, setTurns] = useState<{ id: number; text: string; reply: string }[]>([]);
  const [draft, setDraft] = useState<IntakeDraft>({});
  const [error, setError] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const profile = approved(draft);
  async function submit(input: string, selected?: string) {
    if (!input.trim() || busy) return;
    const next = selected
      ? { ...draft, condition: selected, ambiguous: false, suggestions: [] }
      : (await assistant.ask(input.trim(), draft))?.draft;
    if (!next) return;
    setDraft(next);
    setTurns([...turns, { id: turns.length + 1, text: input.trim(), reply: followUp(next) }]);
    setText("");
    setError(false);
    field.current?.focus();
  }
  return (
    <section className="tb-intake" aria-label="Find a trial">
      <h1>
        <Icon name="bridge" size={38} /> What can I help you find?
      </h1>
      <div aria-live="polite" className="tb-dialogue">
        {turns.map((turn) => (
          <div key={turn.id}>
            <p className="tb-user-message">{turn.text}</p>
            {turn.reply && <p>{turn.reply}</p>}
          </div>
        ))}
        {!profile && draft.suggestions?.length ? (
          <div className="tb-inline">
            {draft.suggestions
              .filter((item) => publicCondition(item))
              .map((item) => (
                <button key={item} type="button" onClick={() => submit(item, item)}>
                  {item}
                </button>
              ))}
          </div>
        ) : null}
        {profile && (
          <div className="tb-confirm-profile">
            <p>
              <strong>{profile.condition}</strong>
              {profile.stage && " · " + profile.stage} · Age {profile.ageYears} · {profile.origin}
            </p>
            <Radius
              miles={profile.radiusMiles}
              onChange={(radiusMiles) => setDraft({ ...draft, radiusMiles })}
            />
            <small>
              Distances are straight-line estimates from the center of the area. Your ZIP stays in this app.
            </small>
            <button
              type="button"
              className="tb-primary"
              disabled={busy || !onSearch || Boolean(text.trim())}
              onClick={async () => {
                setError(false);
                try {
                  await onSearch?.(profile);
                } catch {
                  setError(true);
                }
              }}
            >
              {busy ? "Opening your search…" : "Search for trials"} <Icon name="arrow" />
            </button>
          </div>
        )}
        {error && <p role="alert">We couldn't start this search. Check the details and try again.</p>}
      </div>
      {assistant.thinking && (
        <p role="status" className="tb-active">
          Thinking…
        </p>
      )}
      {assistant.warning && <p role="alert">{assistant.warning}</p>}
      <form
        className="tb-composer"
        onSubmit={(event) => {
          event.preventDefault();
          submit(text);
        }}
      >
        <textarea
          aria-label="Ask TrialBridge"
          ref={field}
          maxLength={480}
          rows={2}
          value={text}
          readOnly={busy}
          onChange={(event) => {
            assistant.clearWarning();
            setText(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              submit(text);
            }
          }}
          placeholder={
            profile
              ? "Type a correction or search above"
              : turns.length
                ? "Add a detail…"
                : "My dad has lung cancer. Is there a trial near Denver?"
          }
        />
        <div className="tb-between">
          <small>Type or dictate a question.</small>
          <div className="tb-inline">
            <Dictate
              key={turns.length}
              disabled={busy}
              onText={(value) => {
                setText((current) => (current + " " + value).trim().slice(0, 480));
                field.current?.focus();
              }}
            />
            <button aria-label="Send" type="submit" className="tb-primary" disabled={!text.trim() || busy}>
              <Icon name="arrow" />
            </button>
          </div>
        </div>
      </form>
      <ConversationConsent consent={consent} disabled={busy} />
      <div className="tb-between">
        <button type="button" className="tb-link" disabled={busy} onClick={() => onForm(draft)}>
          Enter details instead
        </button>
        <button type="button" className="tb-link" disabled={busy} onClick={onExample}>
          Try an Austin example
        </button>
      </div>
    </section>
  );
}
