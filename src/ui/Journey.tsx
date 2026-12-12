"use client";
import { useCallback, useEffect, useState, useRef, useId } from "react";
import { useNavigator } from "./Navigator.tsx";
import { BridgeLandscape, Icon } from "./Artwork.tsx";
import { money } from "./common.tsx";
import { SiteDetailTabs } from "./SiteDetailTabs.tsx";
import { ScenarioChat } from "./ScenarioChat.tsx";
import { ApprovalInboxTimeline, SkillImprovementPanel } from "./Activity.tsx";
import { SiteExplorer } from "./SiteExplorer.tsx";
import { nextQuestion, recallSteps, rememberStep, type JourneyMemory } from "../navigator/skills/index.ts";
import { GuidedProfile, ProfileSetup, CustomProfileStart } from "./ProfileSetup.tsx";
import type { ClinicalFinding, CustomProfileInput, TrialBridgeAppProps } from "./types.ts";

const studyFields: [string, RegExp][] = [
  ["BRCA", /\bBRCA\b/i],
  ["PD-L1", /\bPD-L1\b/i],
  ["currentTherapy", /\bcurrent (?:therapy|treatment)\b/i],
  ["medicationLastDose", /\blast dose of (?:a |the )?(?:medicine|medication)\b/i],
  ["supplements", /\bsupplements?\b/i],
];

function studyQuestions(findings: ClinicalFinding[]) {
  const evidence = new Map<string, ClinicalFinding>();
  for (const finding of findings) {
    if (
      !finding.evidenceIds.length ||
      finding.mode === "unavailable" ||
      !["unknown", "needs_review"].includes(finding.state)
    )
      continue;
    for (const [field, pattern] of studyFields) {
      if (pattern.test(finding.sourcePassage) && !evidence.has(field)) evidence.set(field, finding);
    }
  }
  return evidence;
}

type GuideMode = "guided" | "study";
export function Journey(props: TrialBridgeAppProps) {
  const { state, actions } = props;
  const { profile, caseId } = state;
  const navigator = useNavigator(props);
  const mainId = useId();
  const root = useRef<HTMLDivElement>(null);
  const [home, setHome] = useState(false);
  const [editing, setEditing] = useState(false);
  const [starter, setStarter] = useState<"guided" | "profile" | null>(null);
  const [memory, setMemory] = useState<JourneyMemory | null>(null);
  const [guide, setGuide] = useState<GuideMode | null>(null);
  const [pause, setPause] = useState<{ mode: GuideMode; caseId: string; siteId: string | null } | null>(null);
  const seen = recallSteps(memory, caseId);
  const evidence = studyQuestions(
    state.selectedSiteId ? (state.findingsBySite[state.selectedSiteId] ?? []) : [],
  );
  const studyQuestion = nextQuestion(profile, seen, [...evidence.keys()]);
  const initialQuestion = nextQuestion(profile, seen);
  const question = guide === "study" ? studyQuestion : initialQuestion;
  const resume =
    pause?.caseId === caseId &&
    (pause.mode === "guided" ? initialQuestion : pause.siteId === state.selectedSiteId && studyQuestion);
  function leaveGuide() {
    if (guide && caseId) {
      setPause(question ? { caseId, siteId: state.selectedSiteId, mode: guide } : null);
      setGuide(null);
    }
  }
  const [error, setError] = useState(false);
  const [chat, setChat] = useState<"chat" | "form" | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  useEffect(() => {
    if (!focus || editing) return;
    const inbox = focus === "tb-inbox";
    if (!inbox && focus !== state.selectedSiteId) return;
    const target = root.current?.querySelector<HTMLElement>(
      inbox ? '[data-focus="tb-inbox"]' : '[data-focus="tb-selected"]',
    );
    if (target) {
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: "start" });
      setFocus(null);
    }
  }, [focus, editing, state.selectedSiteId]);
  const resetViews = useCallback(() => {
    setHome(false);
    setStarter(null);
    setGuide(null);
    setPause(null);
    setMemory(null);
    setEditing(false);
    setChat(null);
    setFocus(null);
    setError(false);
  }, []);
  const priorCase = useRef(caseId);
  useEffect(() => {
    if (priorCase.current && priorCase.current !== caseId) resetViews();
    priorCase.current = caseId;
  }, [caseId, resetViews]);
  async function startCustom(input: CustomProfileInput) {
    if (!actions.onOpenCustomProfile) return;
    setGuide(starter === "guided" ? "guided" : null);
    setEditing(starter === "profile");
    await actions.onOpenCustomProfile(input);
  }
  async function openExample() {
    resetViews();
    try {
      await actions.onOpenAustinExample();
    } catch {
      resetViews();
      setError(true);
    }
  }
  return (
    <div className="tb" ref={root}>
      <a className="tb-skip" href={"#" + mainId}>
        Skip to content
      </a>
      <header className="tb-header">
        <div className="tb-wrap tb-between">
          <div className="tb-inline tb-identity">
            <button
              type="button"
              className="tb-brand"
              aria-label="TrialBridge home"
              onClick={() => {
                setChat(null);
                setFocus(null);
                setStarter(null);
                setHome(Boolean(caseId));
                window.scrollTo(0, 0);
              }}
            >
              <span>
                <Icon name="bridge" size={30} />
              </span>
              TrialBridge
            </button>
          </div>
          <div className="tb-inline tb-controls">
            {caseId && !home && (
              <>
                <button
                  className="tb-link"
                  onClick={() => {
                    leaveGuide();
                    setEditing(false);
                    setFocus("tb-inbox");
                  }}
                  type="button"
                >
                  <Icon name="inbox" />
                  Inbox
                </button>
                <button
                  aria-label="Edit profile"
                  className="tb-link"
                  onClick={() => {
                    leaveGuide();
                    setEditing(true);
                  }}
                  type="button"
                >
                  <Icon name="profile" />
                  <span>Edit profile</span>
                </button>
                <button
                  className="tb-link"
                  disabled={state.busy}
                  aria-label="Reset demo"
                  onClick={async () => {
                    await actions.onResetDemo();
                    resetViews();
                  }}
                  type="button"
                >
                  <Icon name="reset" />
                  <span>Reset demo</span>
                </button>
                {!editing && !guide && (
                  <button
                    type="button"
                    aria-label="Ask TrialBridge"
                    className="tb-primary tb-ask"
                    onClick={() => setChat("chat")}
                  >
                    <Icon name="chat" />
                    <span>Ask TrialBridge</span>
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </header>
      <main id={mainId} className="tb-wrap" aria-busy={state.busy}>
        {!home && (state.error || error) && (
          <p className="tb-note" role="alert">
            {state.error ?? "We couldn't open the example. Please try again."}
          </p>
        )}
        {!caseId && starter ? (
          <CustomProfileStart
            busy={state.busy}
            onSearch={actions.onOpenCustomProfile ? startCustom : undefined}
            onBack={resetViews}
          />
        ) : !caseId || home ? (
          <div className="tb-welcome">
            <div>
              <div className="tb-eyebrow">
                <span />
                Clinical trial navigator
              </div>
              <h1>
                Find a trial that <em>fits your life.</em>
              </h1>
              <p>
                Explore cancer trial sites, see what a visit could cost and prepare questions for the care
                team.
              </p>
              {caseId ? (
                <div className="tb-inline">
                  <button type="button" className="tb-primary" onClick={() => setHome(false)}>
                    Resume my journey <Icon name="arrow" />
                  </button>
                  <button
                    type="button"
                    disabled={state.busy}
                    onClick={async () => {
                      await actions.onResetDemo();
                      resetViews();
                    }}
                  >
                    Reset demo
                  </button>
                </div>
              ) : (
                <>
                  <div className="tb-inline">
                    <button
                      type="button"
                      disabled={state.busy}
                      className="tb-primary"
                      onClick={() => setStarter("guided")}
                    >
                      Start my journey <Icon name="arrow" />
                    </button>
                    <button type="button" disabled={state.busy} onClick={openExample}>
                      Try an Austin example
                    </button>
                  </div>
                  <button
                    type="button"
                    className="tb-link tb-full-profile"
                    disabled={state.busy}
                    onClick={() => setStarter("profile")}
                  >
                    Build a sample profile
                  </button>
                </>
              )}
              <div className="tb-inline tb-fine">
                <Icon name="shield" />
                Fictional profiles only. No account or medical records needed.
              </div>
            </div>
            <BridgeLandscape />
          </div>
        ) : null}
        {caseId && (
          <div hidden={home}>
            {guide ? (
              <GuidedProfile
                {...props}
                key={caseId + ":" + (question?.key ?? "complete")}
                question={question}
                evidence={question && guide === "study" ? evidence.get(question.key) : undefined}
                onStep={(key, outcome) => setMemory((current) => rememberStep(current, caseId, key, outcome))}
                onPause={leaveGuide}
              />
            ) : editing ? (
              <ProfileSetup {...props} onClose={() => setEditing(false)} />
            ) : (
              <>
                <div className="tb-intro">
                  {resume && pause && (
                    <button type="button" className="tb-resume" onClick={() => setGuide(pause.mode)}>
                      Continue my journey <Icon name="arrow" />
                    </button>
                  )}
                  <div className="tb-eyebrow">
                    <Icon name="pin" />
                    {profile.origin} · Starting point
                  </div>
                  <h1>Explore trial sites</h1>
                  <p>
                    {profile.condition} · {profile.stage || "Stage unknown"} · Age {profile.ageYears} ·{" "}
                    {profile.preferences.budgetPerTripCents
                      ? `${money(profile.preferences.budgetPerTripCents)} per trip`
                      : "Trip budget not set"}
                  </p>
                </div>
                {!state.selectedSiteId && state.sites.length > 0 && (
                  <p className="tb-location tb-prompt">
                    <Icon name="chat" />
                    Select a site to ask TrialBridge about the study, your next steps or travel help.
                  </p>
                )}
                <SiteExplorer {...props} onInspect={setFocus} />
                <SiteDetailTabs
                  {...props}
                  key={`details-${state.selectedSiteId}`}
                  asking={navigator.pending}
                  onAsk={(topic) => {
                    setChat("chat");
                    void navigator.ask(topic);
                  }}
                  onStudyQuestion={studyQuestion ? () => setGuide("study") : undefined}
                  onProposal={() => setFocus("tb-inbox")}
                  onReplan={() => setChat("form")}
                />
                <ApprovalInboxTimeline {...props} />
                <SkillImprovementPanel {...props} />
                {chat && (
                  <ScenarioChat
                    {...props}
                    key={`chat-${state.selectedSiteId}`}
                    conversation={navigator}
                    structured={chat === "form"}
                    onClose={() => setChat(null)}
                    onReview={() => {
                      setChat(null);
                      setEditing(true);
                    }}
                  />
                )}
              </>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
export { Journey as TrialBridgeApp };
