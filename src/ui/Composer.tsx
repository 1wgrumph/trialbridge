"use client";
import { useState, useId } from "react";
import { Icon } from "./Artwork.tsx";
import { money } from "./common.tsx";
import {
  ConversationLog,
  type NavigatorConversation,
  NavigatorQuestions,
  questionIntent,
} from "./Navigator.tsx";
import type { NavigatorTopic, SiteCandidate, TrialBridgeViewState } from "./types.ts";

interface ComposerProps {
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

export function Composer({
  state,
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
  const [text, setText] = useState("");
  const [clarify, setClarify] = useState(false);
  const [needsSite, setNeedsSite] = useState(false);
  const hint = useId();
  const busy = conversation.pending || state.busy;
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
  function submit() {
    if (!site) {
      setNeedsSite(true);
      return;
    }
    const intent = questionIntent(text);
    if (intent === "choose") {
      setClarify(true);
      return;
    }
    if (intent === "preview") {
      onTrip(text);
      return;
    }
    ask(intent);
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
          value={text}
          aria-label="Ask TrialBridge"
          aria-describedby={hint}
          placeholder={
            site ? "Ask about the study, care team or travel…" : "What would you like to know about a trial?"
          }
          onChange={(event) => {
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
                : "Select a site to ask about the study, care team or travel."
              : clarify
                ? "Choose a topic below to help me understand."
                : "Study · Care team · Travel"}
          </small>
          <button
            type="submit"
            aria-label={site ? "Ask about this site" : "Choose a site for this question"}
            className="tb-primary"
            disabled={busy || !text.trim()}
          >
            <Icon name="arrow" />
          </button>
        </div>
      </form>
      {site && <NavigatorQuestions inline onAsk={ask} busy={busy} />}
      {((needsSite && !site) || site) && state.sites.length > 0 && (
        <button type="button" className="tb-link" onClick={onResults}>
          View all {state.sites.length} sites <Icon name="arrow" />
        </button>
      )}
    </section>
  );
}
