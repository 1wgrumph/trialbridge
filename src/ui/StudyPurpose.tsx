import { useState } from "react";
import { discussionQuestion } from "../navigator/skills/patient-onboarding/discussion.ts";
import { Icon } from "./Artwork.tsx";
import { SourceText } from "./SourceText.tsx";
import { Citation, readable } from "./common.tsx";
import type { SiteCandidate, TrialBridgeViewState } from "./types.ts";

export function CopyQuestion({ text }: { text: string }) {
  const [message, setMessage] = useState("");
  return (
    <div className="tb-note tb-question">
      <Icon name="chat" />
      <div>
        <p>{text}</p>
        <button
          type="button"
          className="tb-link"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(text);
              setMessage("Question copied.");
            } catch {
              setMessage("Select the question above and use Copy on your device.");
            }
          }}
        >
          Copy question
        </button>
        <small role="status">{message}</small>
      </div>
    </div>
  );
}

export function StudyPurpose({ site, state }: { site: SiteCandidate; state: TrialBridgeViewState }) {
  const findings = (state.findingsBySite[site.id] ?? []).filter(
    (f) => f.mode !== "unavailable" && f.evidenceIds.length && f.sourcePassage.trim(),
  );
  const concern = findings.find((f) => f.state === "possible_conflict");
  const support = findings.find((f) => f.state === "supports");
  const discussion = discussionQuestion(state.profile, site.title);
  const question = findings.find(
    (f) =>
      f.state !== "supports" &&
      f.question &&
      f.question !== discussion &&
      !f.question.includes("review this criterion"),
  );
  const relevant = new Set([concern, support, question]);
  return (
    <div className="tb-grid">
      <section>
        <h3>What this study is testing</h3>
        {site.title && (
          <p>
            <strong>{site.title}</strong>
          </p>
        )}
        {site.briefSummary?.trim() ? (
          <SourceText text={site.briefSummary} limit={440} />
        ) : (
          <p>The listing gives no summary. Ask the study team what they are comparing.</p>
        )}
        {Boolean(site.interventions?.length) && (
          <p>Study treatments or procedures · {site.interventions?.join(", ")}</p>
        )}
        <Citation
          url={site.sourceUrl}
          label={site.nctId + " · " + readable(site.mode ?? state.providerModes.registry)}
          at={site.retrievedAt}
        />
      </section>
      <section>
        <h3>Why it came up</h3>
        <CopyQuestion text={discussion} />
        <p>
          This site appeared in the search for {state.profile.condition}. The study team needs to confirm who
          can join.
        </p>
        {(site.minimumAge || site.maximumAge) && (
          <p>
            Age in your profile · {state.profile.ageYears} years
            <br />
            Study minimum · {site.minimumAge || "Unknown"}
            <br />
            Study maximum · {site.maximumAge || "Unknown"}
          </p>
        )}
        {Array.from(
          relevant,
          (f) =>
            f && (
              <div className="tb-study-fact" key={f.criterionId + f.state}>
                <strong>
                  {f === concern
                    ? "Possible conflict"
                    : f === support
                      ? "What lines up"
                      : "Ask the study team"}
                </strong>
                <p>{f === question ? f.question : f.explanation}</p>
                <Citation url={f.sourceUrl || site.sourceUrl} label="Study criteria" at={f.retrievedAt} />
              </div>
            ),
        )}
      </section>
    </div>
  );
}
