# Code0 development log

[Back to PulseWatch](../README.md#development-with-code0)

These five examples come from reviews in the Code0 Git Tree diff viewer in VS Code. Codex operated the viewer, compared the staged changes and assisted with the fixes and tests. Code0 Chat did not return usable suggestions. The verification below comes from running the application and its tests.

## Reproduce the checks

Run the commands from the repository root after `npm ci`. The worker suite uses disposable MongoDB and a local SMTP inbox. The browser suite also needs [Chromium or Chrome](reference.md#test-the-full-workflow). These checks require no production credentials.

| Review | Original commit | Run |
| --- | --- | --- |
| [Profile updates](#profile-updates) | [`2a14c6c`](https://github.com/Rameshwar-18/PulseWatch/commit/2a14c6c8380a46ae5ac8eff8ce581756a772dff4) | `npm test` |
| [Uptime analytics](#uptime-analytics) | [`7e119a9`](https://github.com/Rameshwar-18/PulseWatch/commit/7e119a955e0a677ad1ca4dbf5bf0cba90a6ee000) | `npm run test:worker` |
| [Email retries](#email-retries) | [`88887bd`](https://github.com/Rameshwar-18/PulseWatch/commit/88887bd4225cb9d7d948f5741a157b57e322cc2b) | `npm run test:worker` |
| [Status page privacy](#status-page-privacy) | [`fc0b544`](https://github.com/Rameshwar-18/PulseWatch/commit/fc0b544d79fd3db405c1621a217e90bc2341c429) | `npm run test:worker` |
| [Monitor filters](#monitor-filters) | [`2a366d6`](https://github.com/Rameshwar-18/PulseWatch/commit/2a366d6a258378493a0b8997b680810f02e32532) | `npm run test:e2e` |

## Profile updates

2026-12-18 · [Original changes](https://github.com/Rameshwar-18/PulseWatch/commit/2a14c6c8380a46ae5ac8eff8ce581756a772dff4) · [Current test](../server/tests/auth.test.js)

**Task.** Prevent an older session from saving profile edits if a password change invalidates it during the request.

**How Code0 helped.** Codex used Code0's Git Tree in VS Code to review the staged diffs in [session middleware](../server/src/middleware/session.js) and [account storage](../server/src/modules/auth/accounts.js). The middleware checked the session version. The password update checked it again during the write, but the display-name update initially matched only the account ID.

**Verification.** The [account tests](../server/tests/auth.test.js) simulate the session version changing between authentication and the name update. The request must return 401, leave the name unchanged and reject the old session on the next request. A separate Atlas check used two sessions and confirmed that a password change revoked the second session.

**Outcome.** Both updates now match the account ID and session version in a single MongoDB operation. The regression test passed. This activity used Code0's diff viewer. The chat provider required sign-in, so no AI suggestions are credited for this review.

## Uptime analytics

2026-12-19 · [Original changes](https://github.com/Rameshwar-18/PulseWatch/commit/7e119a955e0a677ad1ca4dbf5bf0cba90a6ee000) · [Current test](../server/integration/monitoring.mjs)

**Task.** Verify that the dashboard and chart calculate the same 24-hour success rate even when the recent checks table shows only the latest 20 results.

**Code0 activity.** Codex compared the staged [daily aggregation](../server/src/monitoring/analytics.js) with the [integration test](../server/integration/monitoring.mjs) in Code0's Git Tree. The two-check example would pass even if the chart used only the displayed rows. Code0 chat reported an expired Claude login, so this review used the diff viewer.

**Independent verification and outcome.** The expanded test used 20 successes, one failure and one missed observation in the last day, plus a timeout from 25 hours ago. Both daily views returned 95.24% even though the table contained only 20 rows. The weekly report counted two failures and the hourly report included only the two recent worker checks. The integration test passed.

## Email retries

2026-12-19 · [Original changes](https://github.com/Rameshwar-18/PulseWatch/commit/88887bd4225cb9d7d948f5741a157b57e322cc2b) · [Current test](../server/integration/alerts.mjs)

**Task.** Verify that temporary SMTP failures have a retry limit and that recovery messages cannot overtake an opening alert.

**Code0 activity.** Codex reviewed the staged [delivery worker](../server/src/modules/alerts/delivery.js) and [SMTP test](../server/integration/alerts.mjs) in Code0's Git Tree in VS Code. The worker specified three delays. The test only simulated one temporary refusal followed by success. Code0 Chat reported an expired Claude login, so this activity used the diff viewer.

**Independent verification and outcome.** The expanded MongoDB test advanced the clock through 30 seconds, two minutes and ten minutes. No early retry ran, and the fourth failed attempt ended the job. A permanent refusal after lease expiry stopped after one attempt. A separate sequence captured a verification message, one outage and one recovery in a disposable SMTP inbox. The timestamps confirmed 180 seconds of downtime from the first failure. All three integration tests passed. No external mail was sent.

## Status page privacy

2026-12-19 · [Original changes](https://github.com/Rameshwar-18/PulseWatch/commit/fc0b544d79fd3db405c1621a217e90bc2341c429) · [Current test](../server/integration/status.mjs)

**Task.** Check what visitors can learn about a monitor and what happens when its owner archives it.

**Code0 activity.** Codex compared the staged [report builder](../server/src/modules/status/report.js) and [integration test](../server/integration/status.mjs) in Code0's Git Tree in VS Code. The test checked for known private values, which left room for an unexpected field to slip through. Code0 Chat reported an expired Claude login, so the review used the diff viewer.

**Independent verification and outcome.** Added assertions for the exact report, service and incident fields and the allowed hourly values in both preview and public responses. The two-service test checks that archiving one service leaves only the other label and its history, then archiving the last service returns 404. In a disposable browser session, the published link worked after sign-out and showed the unavailable page after withdrawal.

## Monitor filters

2026-12-19 · [Original changes](https://github.com/Rameshwar-18/PulseWatch/commit/2a366d6a258378493a0b8997b680810f02e32532) · [Current test](../server/integration/browser.mjs)

**Task.** Keep the active filter and search while the monitor list reloads.

**Code0 activity.** Codex compared the staged [monitor view](../client/src/features/monitors/MonitorsPage.jsx) and [browser test](../server/integration/browser.mjs) in the Code0 Git Tree diff viewer in VS Code. The initial test retried a failed request before setting any filters. That left the combination of a failed refresh and an active search untested. The chat panel still showed an expired Claude login.

**Independent verification and outcome.** Chrome reproduced the original issue. A refresh replaced the expected search value `Checkout` with an empty string. Moving the filter state above the loading view preserved both the search and the Paused selection. The revised test interrupts a filtered refresh, retries it, checks both controls and resumes the monitor.

## Other development notes

<details>
<summary>Earlier notes on deployment, incidents, worker leases, routing and monitor ownership</summary>

### 2026-12-19 — Deployment verification

**Task.** Detect incomplete deployments even when the host returns HTTP 200.

**Code0 activity.** Codex reviewed the [release check](../server/scripts/verify-release.js) in the Code0 Git Tree diff viewer in VS Code. The review focused on bundle responses, database readiness and the check for a private route. It also exposed a loose substring match for the cache policy.

**Independent verification and outcome.** Changed the check to match a complete cache directive. Added [tests](../server/tests/release.test.js) for an HTML fallback, an unavailable database, a public monitor response and invalid cache directives. The command passed against the built application on loopback HTTPS with a disposable MongoDB replica set. This local result does not establish public availability.

### 2026-12-19 — Incident history across chart boundaries

**Task.** Check that a monitor report includes an outage that began before the selected period and continued into it.

**Code0 activity.** Codex compared the staged [history query](../server/src/modules/incidents/history.js) and [database test](../server/integration/incidents.mjs) in Code0's Git Tree in VS Code. The test only covered an outage entirely inside the last hour. A query that filtered by start time alone would also have passed. Code0 Chat reported an expired Claude login, so the review used the diff viewer.

**Independent verification and outcome.** Added MongoDB checks for an ongoing incident crossing the left edge of the chart, a resolved incident overlapping by one millisecond, and recovery exactly at the boundary. The first two retained the full elapsed duration. The query excluded the last incident. All three checks passed in `npm run test:worker`.

### 2026-12-19 — Worker lease expiration

**Task.** Check whether a worker can save a late result after its 30-second claim expires.

**Code0 activity.** In Code0's Git Tree, Codex compared the [worker storage code](../server/src/monitoring/store.js) and [integration test](../server/integration/monitoring.mjs) in commit `d7b88ce`. The update checks both the claim token and its expiry. The original test replaced the token before trying the late write, so a missing expiry check could go unnoticed. This was a diff review. The Claude provider reported an expired login and supplied no suggestions.

**Independent verification and outcome.** Added a test that expires the claim in a temporary MongoDB replica set and tries the write before any replacement worker takes over. The write returned false, the history stayed empty and the original token and schedule stayed unchanged. The next worker could still claim the monitor. The full `npm run test:worker` run passed.

### 2026-12-18 — Dashboard routing

**Task.** Make the dashboard the signed-in home page and keep direct links working on refresh.

**Code0 activity.** Codex used the staged diffs in Code0's Git Tree to compare the new [React destination](../client/src/app/App.jsx) with the [Express list of client routes](../server/src/app.js). The review used the diff viewer only.

**Verification and outcome.** After registering, the browser opened the dashboard. A direct request to the built app at `/dashboard` and a reload both restored the monitor list. The [route test](../server/tests/app.test.js) checks the four workspace paths and confirms that an unknown API path still returns a JSON 404.

### 2026-12-18 — Reviewing monitor ownership and duplicate handling

**Task.** Verify that monitors are private to their owner and that a paused monitor keeps its endpoint until archived.

**Code0 activity.** Codex asked Code0 chat for three tests covering ownership and concurrent writes. The provider reported an expired login. No chat suggestions were used. In Code0's Git Tree, Codex reviewed the staged [monitor routes](../server/src/modules/monitors/router.js) and [model](../server/src/modules/monitors/model.js). The list filter and the partial unique index both use the owner and archive state. The index also includes the endpoint ID and applies to paused records.

**Independent verification.** The [API tests](../server/tests/monitors.test.js) and a live Atlas check used separate accounts. The second account could create its own monitor for the same endpoint but could not list, read, modify or archive the first account's record. A duplicate for the first account returned 409 while paused. After archival, creating a new monitor for the endpoint returned 201.

**Outcome.** Atlas accepted one of two simultaneous edits to the same revision and rejected the other with 412. The browser also preserved the newer paused state when an older edit was submitted in another tab. Temporary Atlas test data was removed. This entry records a diff review only.

### 2026-12-18 — Reviewing incident tests in Git Tree

**Task.** Check that pausing a monitor cannot trigger a false recovery or let a late result start an outage.

**How Code0 helped.** Codex used the Code0 Git Tree in VS Code to compare the staged diffs for `transition` and `incident.test.mjs`. The paused branch handles late failures, missed checks and repeated pauses. The original pause test only exercised a late success.

**Verification.** With one failure pending, pause the monitor, deliver a late failure, miss a check and pause again. All four events should leave it paused. After resume, the next failure should be the first in a new streak. A separate test checks that an unnecessary resume during an outage keeps the incident open until a successful check.

**Outcome.** All seven tests in the [Node test suite](../server/tests/incident.test.mjs) passed, including the two new cases. A separate local check verified pause and incident consistency across all 15,625 six-event sequences. The review used Code0's diff viewer. The Code0 chat request returned no suggestions, so this entry is separate from AI-assisted tasks.

</details>
