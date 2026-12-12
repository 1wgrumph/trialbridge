"use client";

import { useState, useRef, useEffect } from "react";
import { Icon } from "./Artwork.tsx";
import { Citation, readable } from "./common.tsx";
import type { NavigatorTopic, SiteCandidate, TrialBridgeAppProps, TrialBridgeViewState } from "./types.ts";

const questions: Record<NavigatorTopic, string> = {
  trial: "Why this trial?",
  care: "What should I ask the coordinator?",
  travel: "Can I get travel help?",
};

// Match only the three supported question topics here. Uncertain input stays on the device.
export function questionIntent(input: string): NavigatorTopic | "preview" | "choose" {
  if (
    /\$\s*\d|\b(?:budget|move|reschedule|shift|postpone|earlier|later|spend|without (?:a |my )?caregiver|caregiver (?:cannot|can.t|isn.t))\b/i.test(
      input,
    )
  )
    return "preview";
  const topics: NavigatorTopic[] = [];
  if (
    /\b(?:parking|transportation|lodging|flight|hotel|travel|drive|fare|shuttle|distance|housing)\b/i.test(
      input,
    )
  )
    topics.push("travel");
  if (
    /\b(?:coordinator|contact|call|email|doctor|oncologist|referral|insurer|insurance|records)\b/i.test(input)
  )
    topics.push("care");
  if (
    /\b(?:picked|selected|criteria|eligibility|eligible|recruiting|study|trial|recommended|match)\b/i.test(
      input,
    )
  )
    topics.push("trial");
  return topics.length === 1 ? topics[0] : "choose";
}

interface Answer {
  answer: string;
  sourceUrl?: string;
  local?: boolean;
  retrievedAt?: string;
  label?: string;
}
interface Turn {
  topic: NavigatorTopic;
  reply?: Answer;
}
interface Conversation {
  context: string;
  turns: Turn[];
}

function fromListing(topic: NavigatorTopic, site: SiteCandidate, state: TrialBridgeViewState): Answer {
  const source = {
    local: true,
    sourceUrl: site.sourceUrl,
    retrievedAt: site.retrievedAt,
    label: `${site.nctId} · ${readable(site.mode ?? state.providerModes.registry)}`,
  };
  if (topic === "trial") {
    return {
      ...source,
      answer: `This site appears in the registry results for ${state.profile.condition}. Its local status is ${readable(site.localStatus).toLowerCase()}. Ask the trial team which study group is open and which criteria apply to you.`,
    };
  }
  if (topic === "care") {
    const finding = state.findingsBySite[site.id]?.find(
      (item) => item.question && item.evidenceIds.length > 0 && item.sourcePassage.trim(),
    );
    return {
      ...source,
      answer:
        finding?.question ||
        "Is this site accepting patients for this study group? Which records should I bring, and how often would I visit?",
      sourceUrl: finding?.sourceUrl ?? site.sourceUrl,
      retrievedAt: finding?.retrievedAt ?? site.retrievedAt,
    };
  }
  const help = state.supportResourcesBySite[site.id]?.find(
    (item) =>
      !item.stale &&
      (!item.siteId || item.siteId === site.id) &&
      item.mode !== "unavailable" &&
      item.excerpt.trim() &&
      /^https:\/\//i.test(item.url),
  );
  if (help)
    return {
      local: true,
      sourceUrl: help.url,
      retrievedAt: help.retrievedAt,
      label: `${help.title} · ${readable(help.mode)}`,
      answer: `${help.excerpt} Ask whether this service covers your visit dates and travel needs.`,
    };
  return {
    ...source,
    answer:
      "Travel support is unconfirmed. Ask the site about transportation, lodging, accessibility and who can apply for assistance.",
  };
}

export function useNavigator({ state, actions }: TrialBridgeAppProps) {
  const [history, setHistory] = useState<Conversation | null>(null);
  const site = state.sites.find((item) => item.id === state.selectedSiteId);
  const context = JSON.stringify([state.caseId, state.version, site?.id, site?.retrievedAt]);
  const turns = history?.context === context ? history.turns : [];
  const pending = turns.some((turn) => !turn.reply);
  async function ask(topic: NavigatorTopic) {
    if (!site || pending || state.busy) return;
    const previous = turns.filter((turn) => turn.topic !== topic);
    setHistory({ context, turns: [...previous, { topic }] });
    let reply: Answer;
    try {
      const result = await actions.onAskNavigator?.(topic);
      reply = result?.answer?.trim() ? result : fromListing(topic, site, state);
    } catch {
      reply = fromListing(topic, site, state);
    }
    setHistory((current) =>
      current?.context === context ? { context, turns: [...previous, { topic, reply }] } : current,
    );
  }
  return { turns, pending, ask };
}
export type NavigatorConversation = ReturnType<typeof useNavigator>;

export function NavigatorQuestions({
  onAsk,
  busy,
  inline = false,
}: {
  onAsk(topic: NavigatorTopic): void;
  busy?: boolean;
  inline?: boolean;
}) {
  return (
    <div className={inline ? "tb-suggestions tb-inline" : "tb-suggestions"}>
      {inline && (
        <strong className="tb-location">
          <Icon name="chat" />
          Ask TrialBridge
        </strong>
      )}
      {(Object.keys(questions) as NavigatorTopic[]).map((topic) => (
        <button type="button" key={topic} disabled={busy} onClick={() => onAsk(topic)}>
          {questions[topic]}
        </button>
      ))}
    </div>
  );
}

export function ConversationLog({ turns }: { turns: Turn[] }) {
  const log = useRef<HTMLElement>(null);
  const latest = turns.at(-1);
  useEffect(() => {
    if (latest) log.current?.lastElementChild?.scrollIntoView({ block: "nearest" });
  }, [latest]);
  if (!turns.length) return null;
  return (
    <section ref={log} aria-label="Your questions" aria-live="polite" className="tb-turns">
      {turns.map(({ topic, reply }) => (
        <article key={topic}>
          <h3>{questions[topic]}</h3>
          {reply ? (
            <>
              <small>{reply.local ? "From the site information on this page" : "Navigator reply"}</small>
              <p>{reply.answer}</p>
              {(reply.sourceUrl || reply.label) && (
                <Citation url={reply.sourceUrl} label={reply.label ?? "View source"} at={reply.retrievedAt} />
              )}
            </>
          ) : (
            <p role="status">Checking this site's information…</p>
          )}
        </article>
      ))}
    </section>
  );
}
