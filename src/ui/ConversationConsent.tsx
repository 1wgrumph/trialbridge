"use client";
import { useRef, useEffect, useState } from "react";
import { askAssistant } from "../navigator/skills/patient-onboarding/assistant.ts";
import type { IntakeDraft } from "../navigator/skills/patient-onboarding/conversation.ts";

export interface Consent {
  enabled: boolean;
  onChange(enabled: boolean): void;
}
export function ConversationConsent({ consent, disabled }: { consent: Consent; disabled?: boolean }) {
  return (
    <label className="tb-consent">
      <input
        type="checkbox"
        checked={consent.enabled}
        disabled={disabled}
        onChange={(event) => consent.onChange(event.target.checked)}
      />
      <span>
        Use Claude for this conversation. Fictional details only. Leave out names and contact information.
      </span>
    </label>
  );
}
export function useAssistant(consent: Consent) {
  const pending = useRef(false);
  const disposed = useRef(false);
  const [thinking, setThinking] = useState(false);
  const [warning, setWarning] = useState("");
  useEffect(() => {
    disposed.current = false;
    return () => {
      disposed.current = true;
    };
  }, []);
  async function ask(text: string, prior: IntakeDraft) {
    if (pending.current) return;
    setWarning("");
    pending.current = true;
    setThinking(true);
    try {
      const result = await askAssistant(text, prior, consent.enabled);
      if (disposed.current) return;
      if (result.mode === "blocked") {
        setWarning("Please rephrase without names, contact information or personal identifiers.");
        return;
      }
      if (String(result.intent) === "scope") {
        setWarning(
          "I can help with trial searches, treatment history, care team questions, coverage and travel. Your oncologist can advise on treatment changes.",
        );
        return;
      }
      if (result.intent === "clarify") {
        setWarning("Could you rephrase that? Ask about a trial, your care team, coverage or travel.");
        return;
      }
      return result;
    } catch {
      setWarning("I couldn't understand that request. Try a shorter question or edit the details.");
    } finally {
      pending.current = false;
      setThinking(false);
    }
  }
  return { ask, thinking, warning, clearWarning: () => setWarning("") };
}
