"use client";
import { useState, useId } from "react";
import { ConversationConsent, useAssistant, type Consent } from "./ConversationConsent.tsx";
import { approved } from "./IntakeChat.tsx";
import { Dictate } from "./Dictate.tsx";
import { Icon } from "./Artwork.tsx";
import { money, place } from "./common.tsx";
import {
  ConversationLog,
  type NavigatorConversation,
  NavigatorQuestions,
  questionIntent,
} from "./Navigator.tsx";
import type { CustomProfileInput, NavigatorTopic, SiteCandidate, TrialBridgeViewState } from "./types.ts";

interface ComposerProps {
  consent: Consent;
  onSearch?(input: CustomProfileInput): Promise<void>;
  onSection(name: "doctor" | "coverage"): void;
  state: TrialBridgeViewState;
  site?: SiteCandidate;
  conversation: NavigatorConversation;
  checking: boolean;
  discovering: boolean;
  resume: boolean;
  onGuide?: () => void;
  onTrip(message: string): void;
  onResults(): void;
}

function searchAnswer(text: string, state: TrialBridgeViewState) {
  const summary =
    state.sites.length +
    " sites across " +
    state.studyCount +
    " studies in these results." +
    (state.sitesPartial ? " More sites may be available." : "");
  if (/\b(?:closest|nearest|near|nearby|far|distance|miles?)\b/i.test(text)) {
    const nearest = state.sites
      .filter((item) => item.distanceMiles != null)
      .sort((a, b) => (a.distanceMiles ?? Infinity) - (b.distanceMiles ?? Infinity))[0];
    return nearest
      ? "The closest site with a distance estimate is " +
          nearest.facility +
          " in " +
          place(nearest) +
          ", about " +
          nearest.distanceMiles +
          " miles from " +
          state.profile.origin +
          "."
      : "No distance estimates are available for these sites.";
  }
  if (/\b(?:many|count|total|number)\b/i.test(text)) return summary;
  return summary + " Choose a site below for details about that study.";
}
export function Composer({
  state,
  consent,
  onSearch,
  onSection,
  site,
  conversation,
  checking,
  discovering,
  resume,
  onGuide,
  onTrip,
  onResults,
}: ComposerProps) {
  const { profile } = state;
  const assistant = useAssistant(consent);
  const [proposal, setProposal] = useState<CustomProfileInput | null>(null);
  const [answer, setAnswer] = useState("");
  const [section, setSection] = useState<"doctor" | "coverage" | null>(null);
  const [text, setText] = useState("");
  const [clarify, setClarify] = useState(false);
  const [needsSite, setNeedsSite] = useState(false);
  const hint = useId();
  const busy = assistant.thinking || conversation.pending || state.busy;
  const activity = checking
    ? state.activityStage === "support"
      ? "Looking for support near this site"
      : state.activityStage === "assessment"
        ? "Checking the study criteria"
        : "Opening this site"
    : discovering
      ? "Searching ClinicalTrials.gov for " + profile.condition
      : "";
  function ask(topic: NavigatorTopic) {
    setClarify(false);
    setNeedsSite(false);
    setText("");
    void conversation.ask(topic);
  }
  async function submit() {
    if (busy || !text.trim()) return;
    setProposal(null);
    setAnswer("");
    setSection(null);
    setClarify(false);
    setNeedsSite(false);
    const prior = {
      condition: profile.condition,
      ageYears: profile.ageYears,
      stage: profile.stage,
      origin: profile.origin,
      ...(state.geographyScope === "AUSTIN_RADIUS" ? { radiusMiles: state.radiusMiles } : {}),
    };
    const result = await assistant.ask(text, prior);
    if (!result) return;
    const local = questionIntent(text);
    if (local === "preview" && site) {
      onTrip(text);
      return;
    }
    const next = approved(result.draft);
    const changed =
      next &&
      (next.condition !== prior.condition ||
        next.ageYears !== prior.ageYears ||
        next.origin !== prior.origin ||
        next.stage?.toLowerCase() !== prior.stage.toLowerCase() ||
        next.radiusMiles !== prior.radiusMiles);
    if (result.intent === "update" || (result.mode === "local" && changed)) {
      if (next && changed) setProposal(next);
      else setAnswer("Check the cancer type, age and starting location, then try again.");
      return;
    }
    if (
      result.intent === "nearest" ||
      result.intent === "count" ||
      /\b(?:closest|nearest|how many|total)\b/i.test(text)
    ) {
      setAnswer(
        searchAnswer(
          result.intent === "nearest" ? "nearest" : result.intent === "count" ? "count" : text,
          state,
        ),
      );
      return;
    }
    if (!site) {
      setNeedsSite(true);
      return;
    }
    if (
      String(result.intent) === "coverage" ||
      (result.mode === "local" && /\b(?:coverage|benefits)\b/i.test(text))
    ) {
      setSection("coverage");
      return;
    }
    if (result.intent === "doctor" || (result.mode === "local" && /\b(?:doctor|oncologist)\b/i.test(text))) {
      setSection("doctor");
      return;
    }
    const intent = result.intent === "local" ? local : result.intent;
    if (intent === "trial" || intent === "care" || intent === "travel") ask(intent);
    else setClarify(true);
  }
  return (
    <section className="tb-conversation" aria-label="Trial navigator">
      <h1 data-focus="tb-navigator" tabIndex={-1}>
        <Icon name="bridge" size={34} /> Ask TrialBridge
      </h1>
      <div className="tb-profile-line">
        <span>
          {profile.condition} · {profile.stage || "Stage unknown"} · Age {profile.ageYears} · {profile.origin}
        </span>
        <small>
          {profile.preferences.budgetPerTripCents
            ? money(profile.preferences.budgetPerTripCents) + " per trip"
            : "Trip budget not set"}
        </small>
        {onGuide && (
          <button className="tb-link" type="button" onClick={onGuide}>
            {resume ? "Continue my journey" : "Optional questions"}
          </button>
        )}
      </div>
      <div role="status" aria-live="polite">
        {activity && <p className="tb-active">{activity}…</p>}
      </div>
      {site && (
        <p className="tb-current-site">
          <strong>{site.facility}</strong> · {site.nctId}
        </p>
      )}
      {needsSite && !site && (
        <p role="status" className="tb-note">
          {searchAnswer(text, state)}
        </p>
      )}
      {assistant.thinking && (
        <p role="status" className="tb-active">
          Thinking…
        </p>
      )}
      {assistant.warning && <p role="alert">{assistant.warning}</p>}
      {answer && (
        <p role="status" className="tb-note">
          {answer}
        </p>
      )}
      {section && (
        <button type="button" onClick={() => onSection(section)}>
          {section === "doctor" ? "Email your doctor" : "View costs and coverage"}
        </button>
      )}
      {proposal && (
        <section className="tb-card">
          <h2>Start a new search?</h2>
          <p>
            {proposal.condition} · {proposal.stage || "Stage unknown"} · Age {proposal.ageYears} ·{" "}
            {proposal.origin} ·{" "}
            {proposal.radiusMiles ? "Within " + proposal.radiusMiles + " miles" : "Nationwide"}
          </p>
          <p>This replaces the current journey. Past answers and drafts won’t carry over.</p>
          <div className="tb-inline">
            <button
              type="button"
              className="tb-primary"
              disabled={!onSearch || busy}
              onClick={async () => {
                try {
                  await onSearch?.(proposal);
                  setText("");
                  setProposal(null);
                } catch {
                  setAnswer("I couldn't open the new search. Please try again.");
                }
              }}
            >
              Confirm new search
            </button>
            <button type="button" onClick={() => setProposal(null)}>
              Keep this journey
            </button>
          </div>
        </section>
      )}
      {site && !checking && <ConversationLog turns={conversation.turns} />}
      <form
        className="tb-composer"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <input
          maxLength={400}
          autoComplete="off"
          readOnly={assistant.thinking}
          value={text}
          aria-label="Ask TrialBridge"
          aria-describedby={hint}
          placeholder={
            site ? "Ask about the study, care team or travel…" : "Which trial site is closest to me?"
          }
          onChange={(event) => {
            assistant.clearWarning();
            setAnswer("");
            setProposal(null);
            setSection(null);
            setText(event.target.value);
            setClarify(false);
            setNeedsSite(false);
          }}
        />
        <div className="tb-between">
          <small id={hint}>
            {!site
              ? needsSite
                ? "Choose a site below, then ask your question."
                : "Ask about distance or how many sites are listed."
              : clarify
                ? "Choose a topic below to help me understand."
                : "Study · Care team · Travel"}
          </small>
          <div className="tb-inline">
            <Dictate
              disabled={busy}
              onText={(value) => setText((current) => (current + " " + value).trim().slice(0, 400))}
            />
            <button
              type="submit"
              aria-label={site ? "Ask about this site" : "Ask about these results"}
              className="tb-primary"
              disabled={busy || !text.trim()}
            >
              <Icon name="arrow" />
            </button>
          </div>
        </div>
      </form>
      <ConversationConsent consent={consent} disabled={busy} />
      {site && !checking && <NavigatorQuestions inline onAsk={ask} busy={busy} />}
      {((needsSite && !site) || site) && state.sites.length > 0 && (
        <button type="button" className="tb-link" onClick={onResults}>
          View all {state.sites.length} sites <Icon name="arrow" />
        </button>
      )}
    </section>
  );
}
