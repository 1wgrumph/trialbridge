"use client";
import { useEffect, useRef, useState } from "react";
import { money, readable } from "./common.tsx";
import { Items } from "./SiteDetailTabs.tsx";
import type { ActionProposal, TimelineEvent, TrialBridgeAppProps } from "./types.ts";

const groups = ["Needs you", "Waiting for others", "Completed"];
function group(proposal: ActionProposal) {
  if (["confirmed", "declined", "completed"].includes(proposal.status)) return 2;
  if (["approved", "executing", "waiting"].includes(proposal.status)) return 1;
  return 0;
}
function nextStep(status: string) {
  switch (status) {
    case "uncertain":
      return "Reconcile the result by reference before retrying. Do not repeat the request.";
    case "failed":
      return "Review the failure with the team before preparing another draft.";
    case "expired":
    case "stale":
      return "Return to the site and prepare a fresh draft for review.";
    case "approved":
    case "executing":
      return "Waiting for a reply. No further decision is needed.";
    case "confirmed":
      return "Review the example reply. A receipt does not confirm an appointment.";
    case "declined":
      return "Declined. Nothing was sent.";
    default:
      return "Check the details before approving this draft. Nothing will be sent.";
  }
}
function DoctorCopy({ original }: { original: string }) {
  const [text, setText] = useState(original);
  const callback = "Example callback: (202) 555-0142";
  const email = "Example email: patient@example.org";
  const [contact, setContact] = useState("");
  const [message, setMessage] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setMessage("Draft copied.");
    } catch {
      field.current?.focus();
      field.current?.select();
      setMessage("Use Copy on your device to copy the selected text.");
    }
  }
  return (
    <section className="tb-doctor-copy">
      <h3>Doctor draft</h3>
      <p>Edit this copy on your device. Nothing will be sent.</p>
      <label>
        Editable copy
        <textarea
          ref={field}
          rows={8}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setMessage("");
          }}
        />
      </label>
      <details>
        <summary>Add an example contact</summary>{" "}
        <label>
          Example contact (optional)
          <select
            value={contact}
            onChange={(event) => {
              const next = event.target.value;
              const body = contact ? text.replace(contact, "").trimEnd() : text;
              setText(next ? body + "\n\n" + next : body);
              setContact(next);
              setMessage("");
            }}
          >
            <option value="">Leave out contact details</option>
            <option value={callback}>Sample callback number</option>
            <option value={email}>Sample email address</option>
          </select>
        </label>
      </details>
      <div className="tb-inline">
        <button type="button" className="tb-primary" onClick={copy} disabled={!text.trim()}>
          Copy draft
        </button>
        <span role="status">{message}</span>
      </div>
    </section>
  );
}
function Review({ proposal, actions, state }: TrialBridgeAppProps & { proposal: ActionProposal }) {
  const [now, setNow] = useState<number | null>(null);
  const [decision, setDecision] = useState("");
  const [error, setError] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [sourceOnly, setSourceOnly] = useState(false);
  const [requested, setRequested] = useState(false);
  const review = requested && state.review?.digest === proposal.digest ? state.review : undefined;
  const reviewed = review?.status === "reviewed";
  const unavailable = review?.status === "unavailable" || (!review && sourceOnly);
  const ready = reviewed || unavailable;
  async function requestReview() {
    if (reviewing || ready || review?.status === "loading") return;
    setRequested(true);
    setReviewing(true);
    try {
      if (actions.onReview) await actions.onReview(proposal.id);
      else setSourceOnly(true);
    } catch {
      setSourceOnly(true);
    } finally {
      setReviewing(false);
    }
  }
  const expiry = Date.parse(proposal.expiry);
  useEffect(() => {
    function update() {
      setNow(Date.now());
    }
    update();
    if (!Number.isFinite(expiry)) return;
    const timer = setTimeout(update, Math.max(0, Math.min(2147483647, expiry - Date.now() + 1)));
    return () => clearTimeout(timer);
  }, [expiry]);
  const pending = ["draft", "review"].includes(proposal.status);
  const expired = pending && (!Number.isFinite(expiry) || (now != null && expiry <= now));
  const status = expired ? "expired" : proposal.status;
  const canDecide = proposal.mode === "simulated" && pending && !expired;
  async function decide(answer: "approve" | "decline") {
    if (decision || !canDecide || Date.now() >= expiry || (answer === "approve" && !ready)) return;
    setDecision(answer);
    setError(false);
    try {
      await actions.onDecideProposal(proposal.id, answer);
    } catch {
      setError(true);
      setDecision("");
    }
  }
  if (proposal.kind === "oncologist") {
    return canDecide ? (
      <DoctorCopy key={proposal.digest} original={proposal.payloadPreview} />
    ) : (
      <p>Return to the study to prepare a new doctor draft.</p>
    );
  }
  return (
    <article className="tb-entry">
      <div className="tb-between">
        <h3>{proposal.recipient}</h3>
        <span className="tb-tag">{status === "review" ? "Draft" : readable(status)}</span>
      </div>
      <p>{proposal.reason ?? readable(proposal.kind) + " request"}</p>
      <div className="tb-payload">{proposal.payloadPreview}</div>

      <dl className="tb-costs">
        <div>
          <dt>Details shared</dt>
          <dd>{proposal.disclosures.join(", ") || "None"}</dd>
        </div>
        <div>
          <dt>Attachments</dt>
          <dd>{proposal.attachments?.join(", ") || "None"}</dd>
        </div>
        <div>
          <dt>Cost</dt>
          <dd>{money(proposal.costCents)}</dd>
        </div>
        <div>
          <dt>Expires</dt>
          <dd>{proposal.expiry}</dd>
        </div>
      </dl>
      <Items values={proposal.conditions} />

      {proposal.reply && (
        <>
          <h3>Example reply</h3>
          <p>{proposal.reply}</p>
        </>
      )}
      <Items values={proposal.questions} />
      <p>{nextStep(status)}</p>
      {canDecide && (
        <>
          <div aria-live="polite">
            {reviewed && (
              <div className="tb-review">
                <h3>Navigator review</h3>
                <strong>Supported by sources</strong>
                <Items values={review.supported} fallback="No supporting facts returned." />
                <strong>Conflicts</strong>
                <Items values={review.conflicts} fallback="No conflicts reported." />
              </div>
            )}
            {unavailable && (
              <p>Navigator review unavailable. These questions use the supplied sources only.</p>
            )}
            {ready && (
              <>
                <strong>Questions to confirm</strong>
                <Items
                  values={review?.questions ?? proposal.questions}
                  fallback="Ask the recipient to verify the details of this draft."
                />
                <p>You decide whether to proceed. This review cannot approve the request.</p>
              </>
            )}
            {(reviewing || review?.status === "loading") && <p>Reviewing this draft against its evidence…</p>}
          </div>
          <div className="tb-inline">
            {ready ? (
              <button
                className="tb-primary"
                type="button"
                disabled={Boolean(decision) || state.busy || now === null}
                onClick={() => decide("approve")}
              >
                Approve
              </button>
            ) : (
              <button
                className="tb-primary"
                type="button"
                disabled={reviewing || review?.status === "loading" || Boolean(decision)}
                onClick={requestReview}
              >
                Review before confirming
              </button>
            )}
            <button
              type="button"
              disabled={Boolean(decision) || now === null}
              onClick={() => decide("decline")}
            >
              Decline
            </button>
          </div>
        </>
      )}
      {error && <p role="alert">Decision unconfirmed. Check the timeline before trying again.</p>}
    </article>
  );
}

const activityLabels = new Map([
  ["trial-discovery", "Trial site search"],
  ["criterion-explanation", "Study criteria"],
  ["support-research", "Local support search"],
  ["travel-replan", "Travel estimate"],
  ["action-review", "Draft review"],
]);

function TimelineEntry({ event }: { event: TimelineEvent }) {
  // Technical trace details stay in the session. Only describe known actions and modes.
  const trace = event.kind === "skill";
  const [name, , result] = event.reason.split(" · ");
  const title = trace ? (activityLabels.get(name.split("@")[0]) ?? "Search update") : readable(event.kind);
  const mode =
    event.mode ??
    (trace && ["live", "snapshot", "unavailable", "simulated"].includes(result) ? result : null);
  return (
    <li>
      <strong>{title}</strong>
      {!trace && <p>{event.reason}</p>}
      <small className="tb-block">
        <time dateTime={event.at}>{event.at.replace("T", " ").replace(/(?:\.\d+)?Z$/, " UTC")}</time>
        {mode && ` · ${readable(mode)}`}
      </small>
    </li>
  );
}

export function ApprovalInboxTimeline(props: TrialBridgeAppProps) {
  const { state } = props;
  const context = JSON.stringify([
    state.selectedSiteId,
    state.selectedSiteId &&
      state.travelBySite[state.selectedSiteId]?.visits?.map((v) => [v.id, v.date, v.zone]),
    state.proposals.filter((p) => p.kind === "reservation").map((p) => [p.id, p.digest]),
  ]);
  return (
    <div className="tb-activity">
      <section aria-label="Approval inbox" className="tb-card">
        <h2 tabIndex={-1} data-focus="tb-inbox">
          Messages
        </h2>
        <p>Demo only. Nothing is sent or booked. If a draft changes, review it again.</p>
        {groups.map((label, index) => {
          const items = state.proposals.filter((item) => group(item) === index);
          return (
            <div key={label}>
              <h3>
                {label} · {items.length}
              </h3>
              {items.map((item) => (
                <Review {...props} proposal={item} key={context + item.id + item.digest} />
              ))}
              {!items.length && <p>No items</p>}
            </div>
          );
        })}
      </section>
      <section aria-label="Case timeline" className="tb-card">
        <h2>Case timeline</h2>
        <Items
          values={state.unresolved
            ?.filter(
              (reason) =>
                !state.proposals.some(
                  (proposal) => proposal.kind === "oncologist" && reason.startsWith(proposal.id + ": "),
                ),
            )
            .map((reason) => {
              const proposal = state.proposals.find((item) => reason.startsWith(item.id + ": "));
              return proposal ? `${proposal.recipient} · ${reason.slice(proposal.id.length + 2)}` : reason;
            })}
        />
        <ol className="tb-list">
          {state.timeline.map((event) => (
            <TimelineEntry key={event.id} event={event} />
          ))}
        </ol>
        {!state.timeline.length && <p>Decisions and replies will appear here.</p>}
      </section>
    </div>
  );
}

export function SkillImprovementPanel({ state, actions }: TrialBridgeAppProps) {
  const replay = state.skillReplay;
  return (
    <section aria-label="Skill improvement replay" className="tb-replay">
      <div className="tb-eyebrow">How we check support resources</div>
      <h2>Support research replay</h2>
      <p>
        The baseline mistook an event venue for a patient service. Test a proposed search rule against the
        same fictional pages. This uses no live requests and changes no deployed rules.
      </p>
      <button type="button" disabled={state.busy} onClick={actions.onRunSkillReplay}>
        Run replay comparison
      </button>
      {replay && (
        <div aria-live="polite">
          <div className="tb-grid">
            <div>
              <h3>
                Before · {replay.beforePassed}/{replay.rows.length} passed
              </h3>
              <p>A relevant local listing with a matching citation can qualify.</p>
            </div>
            <div>
              <h3>
                Proposed · {replay.afterPassed}/{replay.rows.length} passed
              </h3>
              <p>Require a public service page. Leave event-only listings unknown.</p>
            </div>
          </div>
          <table>
            <thead>
              <tr>
                <th>Example</th>
                <th>Before</th>
                <th>After</th>
              </tr>
            </thead>
            <tbody>
              {replay.rows.map((row) => (
                <tr key={row.id}>
                  <th scope="row">{row.label}</th>
                  <td>
                    {readable(row.before)} · {row.before === row.expected ? "Pass" : "Fail"}
                  </td>
                  <td>
                    {readable(row.after)} · {row.after === row.expected ? "Pass" : "Fail"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>
            {replay.proposal.failedAssertion} A reviewed version change is required to adopt the proposal.
          </p>
        </div>
      )}
    </section>
  );
}
