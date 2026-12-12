"use client";
import { useCallback, useEffect, useState, useRef, useId } from "react";
import { useNavigator } from "./Navigator.tsx";
import { Icon } from "./Artwork.tsx";
import { MyDetails } from "./MyDetails.tsx";
import { Composer } from "./Composer.tsx";
import { StudyPurpose } from "./StudyPurpose.tsx";
import { SiteDetailTabs } from "./SiteDetailTabs.tsx";
import { ScenarioChat } from "./ScenarioChat.tsx";
import { ApprovalInboxTimeline, SkillImprovementPanel } from "./Activity.tsx";
import { SiteExplorer } from "./SiteExplorer.tsx";
import { nextQuestion, recallSteps, rememberStep, type JourneyMemory } from "../navigator/skills/index.ts";
import { IntakeChat } from "./IntakeChat.tsx";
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
  const [allowChat, setAllowChat] = useState(false);
  const consent = { enabled: allowChat, onChange: setAllowChat };
  const [details, setDetails] = useState<"details" | "forget" | null>(null);
  const [home, setHome] = useState(false);
  const [tripMessage, setTripMessage] = useState("");
  const [searching, setSearching] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const pendingSite = state.pendingSiteId ?? pendingId;
  const checking = Boolean(state.busy && pendingSite);
  const selected = state.sites.find((item) => item.id === (checking ? pendingSite : state.selectedSiteId));
  useEffect(() => {
    if (pendingId && !state.busy) setPendingId(null);
  }, [state.busy, pendingId]);
  const [editing, setEditing] = useState(false);
  const [starter, setStarter] = useState(false);
  const [formDraft, setFormDraft] = useState<Partial<CustomProfileInput>>({});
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
    const results = focus === "tb-results";
    if (!inbox && !results && focus !== selected?.id) return;
    const target = root.current?.querySelector<HTMLElement>(
      inbox
        ? '[data-focus="tb-inbox"]'
        : results
          ? '[data-focus="tb-results"]'
          : '[data-focus="tb-selected"]',
    );
    if (target) {
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: "start" });
      setFocus(null);
    }
  }, [focus, editing, selected?.id]);
  const resetViews = useCallback(() => {
    setDetails(null);
    setAllowChat(false);
    setHome(false);
    setTripMessage("");
    setPendingId(null);
    setStarter(false);
    setFormDraft({});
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
    setEditing(false);
    setSearching(true);
    try {
      await actions.onOpenCustomProfile(input);
    } finally {
      setSearching(false);
    }
  }
  async function openExample() {
    resetViews();
    setSearching(true);
    try {
      await actions.onOpenAustinExample();
    } catch {
      resetViews();
      setError(true);
    } finally {
      setSearching(false);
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
                setStarter(false);
                setFormDraft({});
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
                <button type="button" className="tb-link" onClick={() => setDetails("details")}>
                  <Icon name="profile" />
                  My details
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
                  onClick={() => setDetails("forget")}
                  type="button"
                >
                  <Icon name="reset" />
                  <span>Reset demo</span>
                </button>
                {!editing && !guide && state.selectedSiteId && !checking && (
                  <button
                    type="button"
                    aria-label="Ask TrialBridge"
                    className="tb-primary tb-ask"
                    onClick={() => {
                      setTripMessage("");
                      setChat("chat");
                    }}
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
      <main id={mainId} className="tb-wrap">
        {!home && (state.error || error) && (
          <p className="tb-note" role="alert">
            {state.error ?? "We couldn't open the example. Please try again."}
          </p>
        )}
        {!caseId && starter ? (
          <CustomProfileStart
            initial={formDraft}
            busy={state.busy}
            onSearch={actions.onOpenCustomProfile ? startCustom : undefined}
            onBack={resetViews}
          />
        ) : !caseId ? (
          <IntakeChat
            consent={consent}
            busy={state.busy}
            onSearch={actions.onOpenCustomProfile ? startCustom : undefined}
            onExample={openExample}
            onForm={(draft) => {
              setFormDraft(draft);
              setStarter(true);
            }}
          />
        ) : home ? (
          <section className="tb-intake">
            <h1>Welcome back</h1>
            <div className="tb-inline tb-return">
              <button type="button" className="tb-primary" onClick={() => setHome(false)}>
                Resume my journey <Icon name="arrow" />
              </button>
              <button type="button" disabled={state.busy} onClick={() => setDetails("forget")}>
                Reset demo
              </button>
            </div>
          </section>
        ) : null}
        {caseId && details && (
          <MyDetails
            state={state}
            forget={details === "forget"}
            onClose={() => setDetails(null)}
            onEdit={() => {
              leaveGuide();
              setDetails(null);
              setEditing(true);
            }}
            onForget={async () => {
              await actions.onResetDemo();
            }}
          />
        )}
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
                <Composer
                  key={caseId}
                  consent={consent}
                  onSearch={actions.onOpenCustomProfile ? startCustom : undefined}
                  onSection={(name) => {
                    root.current
                      ?.querySelector<HTMLButtonElement>(
                        name === "doctor" ? '[data-study-tab="0"]' : '[data-study-tab="2"]',
                      )
                      ?.click();
                    requestAnimationFrame(() =>
                      root.current
                        ?.querySelector<HTMLElement>(
                          name === "doctor" ? '[data-focus="tb-doctor"]' : '[data-focus="tb-coverage"]',
                        )
                        ?.focus(),
                    );
                  }}
                  state={state}
                  site={selected}
                  conversation={navigator}
                  checking={checking}
                  discovering={Boolean(state.busy && (searching || state.activityStage === "discovering"))}
                  resume={Boolean(resume)}
                  onGuide={
                    resume && pause
                      ? () => setGuide(pause.mode)
                      : initialQuestion
                        ? () => setGuide("guided")
                        : undefined
                  }
                  onTrip={(message) => {
                    setTripMessage(message);
                    setChat("chat");
                  }}
                  onResults={() => setFocus("tb-results")}
                />
                {checking && selected ? (
                  <section className="tb-card tb-detail" aria-label="Selected site">
                    <h2 data-focus="tb-selected" tabIndex={-1}>
                      {selected.facility}
                    </h2>
                    <StudyPurpose site={selected} state={state} />
                  </section>
                ) : (
                  <SiteDetailTabs
                    {...props}
                    key={`details-${state.selectedSiteId}`}
                    onStudyQuestion={studyQuestion ? () => setGuide("study") : undefined}
                    onProposal={() => setFocus("tb-inbox")}
                    onReplan={() => {
                      setTripMessage("");
                      setChat("form");
                    }}
                  />
                )}
                <h2 tabIndex={-1} data-focus="tb-results">
                  Explore trial sites
                </h2>
                <SiteExplorer
                  state={state}
                  actions={{
                    ...actions,
                    onSelectSite(id) {
                      if (state.busy) return;
                      setPendingId(id);
                      actions.onSelectSite(id);
                    },
                  }}
                  onInspect={setFocus}
                />
                <ApprovalInboxTimeline {...props} />
                <SkillImprovementPanel {...props} />
                {chat && (
                  <ScenarioChat
                    {...props}
                    key={`chat-${state.selectedSiteId}`}
                    initialMessage={tripMessage}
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
