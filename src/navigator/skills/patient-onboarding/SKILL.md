---
name: patient-onboarding
description: Guide a fictional TrialBridge patient through optional intake while public trial discovery runs. Use for starting a sample journey or asking a missing question grounded in a selected study.
---
# Patient onboarding

Open with a choice. “Try an Austin example” skips the interview. “Start my journey” opens the same editable fictional case with one question at a time. Keep a synthetic label visible. Accept only the supplied sample choices. Never solicit real records, photos, recordings, contact details or insurance identifiers.

Start discovery once the sample condition and geography are available. Leave results accessible while the patient answers. A skipped question never blocks discovery. Offer the reason for each question, Skip, I don’t know, pause and return.

Use `nextQuestion` in [questions.ts](questions.ts) with the current confirmed profile and the case’s handled keys. During intake, omit the third argument for the short sequence. During study review, pass only keys supported by the selected study’s actual criteria. Pass an empty list when there is no relevant criterion. Show the original passage for a study-specific question. Never infer a requirement from the treatment title alone.

Use `answerPatch` to preview one change. A null or rejected choice leaves the profile unchanged. Confirm the proposed change before saving and record progress only after success. Do not let an old preview overwrite a newer edit. Route corrections of known facts to Edit profile. Do not turn missing values into negative findings, infer clinical status from activity, advise changes to treatment or use a meal preference to exclude a study.

For a two-minute presentation, start the sample, show why the scan date matters, choose I don’t know, then open a returned site. The missing date becomes a question for the care team. Never wait for completion of every intake field.
