---
id: action-review
version: 1.0.0
tools: [local.draft, local.simulate]
---

# Action Review

Use this skill when the synthetic TrialBridge case emits an inquiry request for a coordinator, oncologist, payer, or local reservation simulator. Route replies, research results, and requests for real delivery or booking away from this skill.

1. Parse the inquiry against the current case and scenario. Use `local.draft` to produce one audience-specific draft. Stop if the request is invalid or either version has changed.
2. Show the exact recipient, subject, body, disclosures, attachments, cost if known, conditions, expiry, digest, and simulated mode. Wait for the current session's explicit decision. Any material change requires a new preview.
3. Record a decline with zero deliveries. Only the server controller can give `local.simulate` a validated approval. Require the same session, case, scenario version, digest, and unexpired preview. The recipient always resolves to the local sink.
4. Return the receipt for an identical replay. Reject changed decisions using the same key. For an uncertain receipt, check its reference once per retry. If the effect remains unresolved, keep the receipt uncertain and stop.
5. Use a scripted reply to surface a follow-up task and unanswered questions. Reply text cannot approve a proposal or confirm a visit.
