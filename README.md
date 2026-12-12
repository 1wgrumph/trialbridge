# TrialBridge

TrialBridge explores cancer trial sites, compares the practical costs of a visit, and prepares questions for a care team using fictional profiles. The demo keeps drafts, approvals, benefit checks and reservations in a local simulator.

## Run the fixture demo

Use Node.js 22 and pnpm 10.

```sh
pnpm install --frozen-lockfile
pnpm build
PORT=3000 pnpm start
```

Open http://127.0.0.1:3000 and choose **Try an Austin example**. The fixture journey uses bundled snapshots and synthetic quotes. The **Reset demo** button discards the case and its pending actions. Sessions expire after 30 minutes.

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm test:e2e
```

Playwright uses local Chromium. On a machine without its browser, provision Chromium with `pnpm exec playwright install chromium` before running the browser suite. The build scans browser assets for credential markers.

## Opt in to live public-source research

Build with the same credential-free command. Create an operator-controlled env file outside the repository with these variables.

- `TRIALBRIDGE_LIVE=1` to enable live public research.
- `TAVILY_API_KEY` for the server's Tavily MCP connection.
- `ANTHROPIC_API_KEY` for server-side Claude synthesis.

ClinicalTrials.gov needs no key. Set `TRIALBRIDGE_ENV_FILE` to the path of your env file before starting the built server. Keep the env file readable only by the operator.

```sh
HOSTNAME=127.0.0.1 PORT=3000 NEXT_TELEMETRY_DISABLED=1 \
  node --env-file="$TRIALBRIDGE_ENV_FILE" .next/standalone/server.js
```

The journey shows each source's mode and links supported findings to public evidence. Live research uses the fictional Austin case. Drafts and execution stay in the local simulator.

Run the live smoke against the already running loopback app. The smoke uses the public case API, may consume the live journey budget and resets its own sample session. It succeeds when the registry provides a published local status and the same run records a Tavily MCP `tavily_search` result and an exact Claude citation to its original URL and excerpt. If needed, supply a facility name or site ID as the second argument.

```sh
pnpm smoke:live http://127.0.0.1:3000
```
