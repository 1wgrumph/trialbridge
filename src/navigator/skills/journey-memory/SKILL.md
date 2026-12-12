---
name: journey-memory
description: Pause, resume, correct or reset a synthetic TrialBridge case. Use when the Navigator needs to distinguish confirmed preferences, unanswered questions and the current session’s history from reusable improvements.
---
# Journey memory

Read confirmed clinical facts and travel preferences from the active case. Read prior decisions from the case timeline. A proposed edit, generated answer, simulated reply or earlier approval cannot silently change those facts.

Use [session.ts](session.ts) for the question cursor. Call `rememberStep` after a confirmed save or an explicit skip or unknown. Keep only the current case ID and outcome codes in component memory. Call `recallSteps` on resume. Show Continue my journey only for that active case. A new case or reset discards progress. An expired case restarts with a fresh sample. Do not persist medical answers, chats or approvals in browser storage.

Show what will change before replacing a fact. On save failure retain the prior answer and offer retry. Recalculate affected options only after confirmation. Invalidate reviews whose evidence, recipient or scenario changed. Never replay an old decision after reset.

Keep shared learning separate. A reusable correction can contain the public skill version, rule ID and synthetic example ID. Send it to the skill comparison panel for replay and human review. Never include a case ID, diagnosis, medication list, patient preference or raw conversation in a shared correction. Do not apply an agent’s proposed rule to the live app automatically.
