---
name: trial-discovery
description: Use after a profile or geographic scope change to list public U.S. trial sites. Route eligibility questions, support services and action requests to their own workflows.
id: trial-discovery
version: 1.0.0
tools: [registry.search, registry.study]
---
# Trial discovery

1. Accept a reviewed public condition and a typed scope. For local scope use the supplied city and state, or the supplied radius and coordinates. Keep the origin out of the registry request.
2. Search ClinicalTrials.gov v2 for recruiting studies in the United States. Read one bounded page. Pass the returned cursor unchanged when the user loads more.
3. Group sites by study ID, facility, city and state. Use the individual site's published recruitment status and contacts. Report unknown status and absent contacts as such. Keep central contacts and eligibility text on the study.
4. Attach dated registry evidence to each study and site. Mark incomplete results as partial. Label a dated snapshot `snapshot` and keep its original date. Return retryable unavailability when neither source can answer.

Stop at the page boundary. Only the site can confirm current screening.

[ClinicalTrials.gov API](https://clinicaltrials.gov/data-api/api) · [Study data structure](https://clinicaltrials.gov/data-api/about-api/study-data-structure)
