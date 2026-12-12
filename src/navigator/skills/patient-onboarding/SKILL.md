---
name: patient-onboarding
description: Guide a fictional TrialBridge patient through optional intake while public trial discovery runs. Use for starting a sample journey or asking a missing question grounded in a selected study.
---
# Patient onboarding

Open with a choice. “Try an Austin example” skips the interview. "Start my journey" opens a blank fictional profile. Ask for the cancer type, stage if known, age and starting city. Leave the stage blank if skipped. Keep a synthetic label visible. Accept only the supplied sample choices. Never solicit real records, photos, recordings, contact details or insurance identifiers.

Suggest possible spellings with conditionSuggestions in [conditions.ts](conditions.ts). Ask where the cancer started if the description is ambiguous. Never infer the stage or diagnosis. Start discovery after the user confirms the public choices and saves the profile. Leave results accessible while the patient answers. A skipped question never blocks discovery. Offer the reason for each question, Skip, I don’t know, pause and return.

Use `nextQuestion` in [questions.ts](questions.ts) with the current confirmed profile and the case’s handled keys. During intake, omit the third argument for the short sequence. During study review, pass only keys supported by the selected study’s actual criteria. Pass an empty list when there is no relevant criterion. Show the original passage for a study-specific question. Never infer a requirement from the treatment title alone.

Use `answerPatch` to preview one change. A null or rejected choice leaves the profile unchanged. Confirm the proposed change before saving and record progress only after success. Do not let an old preview overwrite a newer edit. Route corrections of known facts to Edit profile. Do not turn missing values into negative findings, infer clinical status from activity, advise changes to treatment or use a meal preference to exclude a study.

For a two-minute presentation, choose a fictional profile, show why the scan date matters, choose I don’t know, then open a returned site. The missing date becomes a question for the care team. Never wait for completion of every intake field.

Ask where travel starts and how far the person wants to travel. Default to nationwide. Offer 25, 50, 100, 150 or 250 miles. The app filters returned sites locally using straight-line distance. Keep the starting ZIP in the local app. Never include it in registry, web search or model inputs. If a ZIP has no representative point, ask for a city instead.

[zcta.json](zcta.json) comes from the [2025 US Census Gazetteer](https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2025_Gazetteer/2025_Gaz_zcta_national.zip). The keys are GEOID strings. The values are INTPTLAT and INTPTLONG rounded to four decimals. These ZIP area points approximate a starting location. They do not measure driving distance or locate a home.
