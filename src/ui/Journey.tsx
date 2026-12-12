"use client";
import { useState } from "react";
import { BridgeLandscape, Icon } from "./Artwork";
import { money, readable } from "./common";
import { SiteExplorer } from "./SiteExplorer";
import { ProfileSetup } from "./ProfileSetup";
import type { ProviderKey, TrialBridgeAppProps } from "./types";

const providers: Record<ProviderKey, string> = {
  registry:"ClinicalTrials.gov", tavily:"Tavily", claude:"Claude",
  outreach:"Outreach", benefits:"Benefits", travel:"Travel",
};
export function ProviderModeBar({state,actions}:TrialBridgeAppProps) {
  return <section aria-label="Provider modes" className="tb-providers">
    {(Object.keys(providers) as ProviderKey[]).map(key=><div key={key} data-mode={state.providerModes[key]}>
      <span>{providers[key]} · {readable(state.providerModes[key])}</span>
      {(state.providerModes[key]==="unavailable"||state.providerModes[key]==="snapshot") && <button type="button" className="tb-link" onClick={()=>actions.onRetryProvider(key)}>Retry {providers[key]}</button>}
    </div>)}
  </section>;
}

export function Journey(props:TrialBridgeAppProps) {
  const {state,actions}=props;
  const {profile,caseId}=state;
  const [editing,setEditing]=useState(false);
  const [error,setError]=useState(false);
  async function start(edit:boolean) {
    setError(false);
    try {
      await actions.onOpenAustinExample();
      setEditing(edit);
    } catch { setError(true); }
  }
  return <div className="tb">
    <a className="tb-skip" href="#tb-content">Skip to content</a>
    <header className="tb-header"><div className="tb-wrap tb-between">
      <div className="tb-brand"><span><Icon name="bridge" size={30}/></span>TrialBridge</div>
      <div className="tb-inline">
        <span className="tb-demo">Synthetic demo</span>
        {caseId && <>
          <button className="tb-link" onClick={()=>setEditing(true)} type="button"><Icon name="profile"/>Edit profile</button>
          <button className="tb-link" onClick={async()=>{await actions.onResetDemo();setEditing(false);}} type="button"><Icon name="reset"/>Reset demo</button>
        </>}
      </div>
    </div></header>
    <main id="tb-content" className="tb-wrap" aria-busy={state.busy}>
      {(state.error||error)&&<p className="tb-note" role="alert">{state.error??"We couldn't open the example. Please try again."}</p>}
      {!caseId ? <div className="tb-welcome">
        <div>
          <div className="tb-eyebrow"><span/>Clinical trial navigator</div>
          <h1>Find a trial that <em>fits your life.</em></h1>
          <p>Explore cancer trial sites, see what a visit could cost and prepare questions for the care team.</p>
          <div className="tb-inline">
            <button type="button" disabled={state.busy} className="tb-primary" onClick={()=>start(false)}>Try an Austin example <Icon name="arrow"/></button>
            <button type="button" disabled={state.busy} onClick={()=>start(true)}>Build a sample profile</button>
          </div>
          <div className="tb-inline tb-fine"><Icon name="shield"/>Fictional profiles only. No account or medical records needed.</div>
        </div>
        <BridgeLandscape/>
      </div> : editing ? <ProfileSetup {...props} onClose={()=>setEditing(false)}/> : <>
        <div className="tb-intro">
          <div className="tb-eyebrow"><Icon name="pin"/>{profile.origin} · Starting point</div>
          <h1>Explore trial sites</h1>
          <p>{profile.condition} · Age {profile.ageYears} · {money(profile.preferences.budgetPerTripCents)} per trip</p>
        </div>
        <SiteExplorer {...props}/>
      </>}
    </main>
    <footer className="tb-wrap">
      <ProviderModeBar {...props}/>
      <p>For demonstration only. Messages, benefit checks and reservations are simulated. No bookings or payments.</p>
    </footer>
  </div>;
}
export { Journey as TrialBridgeApp };
