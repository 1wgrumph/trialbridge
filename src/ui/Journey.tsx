"use client";
import { useEffect, useState, useRef, useId } from "react";
import { BridgeLandscape, Icon } from "./Artwork.tsx";
import { money, readable } from "./common.tsx";
import { SiteDetailTabs } from "./SiteDetailTabs.tsx";
import { ScenarioChat } from "./ScenarioChat.tsx";
import { ApprovalInboxTimeline, SkillImprovementPanel } from "./Activity.tsx";
import { SiteExplorer } from "./SiteExplorer.tsx";
import { ProfileSetup } from "./ProfileSetup.tsx";
import type { ProviderKey, TrialBridgeAppProps } from "./types.ts";

const providers: Record<ProviderKey, string> = {
  registry: "ClinicalTrials.gov",
  tavily: "Tavily",
  claude: "Claude",
  outreach: "Outreach",
  benefits: "Benefits",
  travel: "Travel",
};
export function ProviderModeBar({ state, actions }: TrialBridgeAppProps) {
  return (
    <section aria-label="Provider modes" className="tb-providers">
      {(Object.keys(providers) as ProviderKey[]).map((key) => (
        <div key={key} data-mode={state.providerModes[key]}>
          <span>
            {providers[key]} · {readable(state.providerModes[key])}
          </span>
          {state.caseId &&
            (state.providerModes[key] === "unavailable" || state.providerModes[key] === "snapshot") && (
              <button type="button" className="tb-link" onClick={() => actions.onRetryProvider(key)}>
                Retry {providers[key]}
              </button>
            )}
        </div>
      ))}
    </section>
  );
}

export function Journey(props: TrialBridgeAppProps) {
  const { state, actions } = props;
  const { profile, caseId } = state;
  const mainId = useId();
  const root = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState(false);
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
  function resetViews() {
    setEditing(false);
    setChat(null);
    setFocus(null);
    setError(false);
  }
  async function start(edit: boolean) {
    setError(false);
    try {
      await actions.onOpenAustinExample();
      setEditing(edit);
    } catch {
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
            <div className="tb-brand">
              <span>
                <Icon name="bridge" size={30} />
              </span>
              TrialBridge
            </div>
            <span className="tb-demo">Synthetic demo</span>
          </div>
          <div className="tb-inline tb-controls">
            {caseId && (
              <>
                <button
                  className="tb-link"
                  onClick={() => {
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
                  onClick={() => setEditing(true)}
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
                {!editing && (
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
        {(state.error || error) && (
          <p className="tb-note" role="alert">
            {state.error ?? "We couldn't open the example. Please try again."}
          </p>
        )}
        {!caseId ? (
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
              <div className="tb-inline">
                <button
                  type="button"
                  disabled={state.busy}
                  className="tb-primary"
                  onClick={() => start(false)}
                >
                  Try an Austin example <Icon name="arrow" />
                </button>
                <button type="button" disabled={state.busy} onClick={() => start(true)}>
                  Build a sample profile
                </button>
              </div>
              <div className="tb-inline tb-fine">
                <Icon name="shield" />
                Fictional profiles only. No account or medical records needed.
              </div>
            </div>
            <BridgeLandscape />
          </div>
        ) : editing ? (
          <ProfileSetup {...props} onClose={() => setEditing(false)} />
        ) : (
          <>
            <div className="tb-intro">
              <div className="tb-eyebrow">
                <Icon name="pin" />
                {profile.origin} · Starting point
              </div>
              <h1>Explore trial sites</h1>
              <p>
                {profile.condition} · Age {profile.ageYears} · {money(profile.preferences.budgetPerTripCents)}{" "}
                per trip
              </p>
            </div>
            <SiteExplorer {...props} onInspect={setFocus} />
            <SiteDetailTabs
              {...props}
              key={state.selectedSiteId}
              onProposal={() => setFocus("tb-inbox")}
              onReplan={() => setChat("form")}
            />
            <ApprovalInboxTimeline {...props} />
            <SkillImprovementPanel {...props} />
            {chat && (
              <ScenarioChat
                {...props}
                key={state.selectedSiteId}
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
      </main>
      <footer className="tb-wrap">
        <ProviderModeBar {...props} />
        <p>
          For demonstration only. Messages, benefit checks and reservations are simulated. No bookings or
          payments.
        </p>
      </footer>
    </div>
  );
}
export { Journey as TrialBridgeApp };
