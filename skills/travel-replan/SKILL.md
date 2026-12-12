---
id: travel-replan
version: 1.0.0
tools: [local.quote, local.impact]
description: Preview a TrialBridge demo travel constraint edit using local fixture quotes. Use for visit dates, budgets, or caregiver availability. Booking requests, clinical edits, and travel research are outside this skill.
---
# Travel replan

Use the current synthetic scenario and a validated travel patch. Require the `constraints-edited` event and a valid request before calling tools.

1. Run `local.quote` against the revised visit dates, destination zones, and budget period. Keep published fixture amounts in USD cents. Use the unavailable quote state when the fixture has no estimate.
2. Run `local.impact` for the preview. Return the parent and preview versions, before and after totals, changed visit IDs, and affected proposal IDs that need fresh review. Preserve confirmed reservations and leave unresolved executions for reconciliation.
3. Show unknown prices as a lower bound and budget fit as undetermined unless known costs already exceed the cap. Show discounts, later reimbursements, and pending aid separately from upfront cost. Surface outstanding constraints, including any requested accommodation without verification. Require complete pricing, a within-budget result, and verified constraints before showing ready to book.

Stop after one preview. Return validation errors for rejected input and retain unknowns when fixture evidence is missing. All effects are simulated. Save, approval, and reconciliation belong to the case controller. No transactions.
