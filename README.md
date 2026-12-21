# PulseWatch

**[Open PulseWatch](https://pulsewatch-topaz.vercel.app/login) · [Download the 72-second narrated demo (MP4)](https://github.com/Rameshwar-18/PulseWatch/raw/refs/heads/main/docs/demo/pulsewatch.mp4) · [Run locally](#run-locally) · [Code0 review](#development-with-code0)**

A storefront can load while its checkout API is down. PulseWatch checks each endpoint separately, shows when the problem began and records the first successful response after the outage. Teams can share a public status page while keeping their URLs and diagnostics private.

Built with MongoDB, Express.js, React.js and Node.js. Vite builds the frontend, Mongoose handles persistence and Playwright tests the browser workflows.

![Dashboard with four monitors, including a checkout outage and three healthy services](docs/screenshots/dashboard.png)

## Follow an incident

The [walkthrough](docs/demo/pulsewatch.mp4) and screenshots use a disposable local workspace. The domains are fictional, the checks are simulated and the timeline is accelerated. PulseWatch processes the results through its normal incident and notification logic.

| Step | What to look for |
| --- | --- |
| [Add a monitor](docs/screenshots/add-monitor.png) | Choose **Website** or **API**. Enter a public HTTPS address you control. Search, rename, pause, resume or archive monitors from the [monitor list](docs/screenshots/monitors.png). |
| [Investigate an outage](docs/screenshots/incidents.png) | One failed check marks Checkout API **Suspect**. A second consecutive failure opens a single incident, dated from the first failure. |
| [Review alerts](docs/screenshots/notifications.png) | The next successful check resolves the incident. The inbox shows both the outage and recovery. Email delivery requires SMTP and a verified recipient. |
| [Read the report](docs/screenshots/analytics.png) | Compare check success, average latency and the 95th percentile over one hour, 24 hours or seven days. Inspect the underlying HTTP results. |
| [Share the outcome](docs/screenshots/public.png) | Publish selected services under public labels. Visitors see **Payments** and its recovery history without signing in. The private name is **Checkout API**. |

In the example below, **286 of 288 checks succeeded**. The red interval marks the two failures. The green **Up** badge shows the latest result, so the outage remains visible even after recovery.

![Checkout API report showing 99.31% check success, two failed checks and the response time chart](docs/screenshots/analytics.png)

<details>
<summary>See the public status page after recovery</summary>

![Northstar services showing Payments operational and the resolved outage](docs/screenshots/public.png)

</details>

## How it works

```mermaid
flowchart LR
  Browser["React + Vite"] -->|/api/v1| API["Express.js on Node.js"]
  API <-->|Mongoose| DB[("MongoDB")]
  Actions["GitHub Actions"] -->|Authenticated request| Tick["Vercel job endpoint"]
  Tick --> Worker["Monitoring worker"]
  Worker <-->|Claim work and save results| DB
  Worker -->|HTTPS GET| Sites["Websites and APIs"]
  Worker -->|Optional| Mail["SMTP"]
```

- **Account access.** Registration, sign-in, profile edits and password changes use server-side sessions. Each account owns its monitors, incidents and notification inbox. Publishing a status page is optional.
- **Scheduling.** Locally, `npm run dev` starts a separate worker. On Vercel, the [GitHub Actions workflow](.github/workflows/monitor.yml) calls the protected job endpoint. Both paths use [the same worker store](server/src/monitoring/store.js). A temporary lease prevents two workers from claiming the same monitor simultaneously.
- **Consistency.** A MongoDB transaction records the sample, advances the schedule and saves any incident and alert changes together. A unique index prevents duplicate results for the same scheduled slot.

## Run locally

Install Node.js 22.19+ and npm 10+. Use MongoDB Atlas or a local replica set so the worker can run transactions.

```sh
git clone https://github.com/Rameshwar-18/PulseWatch.git
cd PulseWatch
npm ci
```

Copy [server/.env.example](server/.env.example) to `server/.env` if it does not already exist. Keep this file private. Generate a session key once and paste the output into the file.

```sh
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

| Variable | Local configuration |
| --- | --- |
| `MONGODB_URI` | Connection URI for a user with `readWrite` on `pulsewatch`. For Atlas, allow the machine running the API and worker. See [database setup](docs/reference.md#connect-mongodb-atlas). |
| `SESSION_SECRET` | The generated key. Use at least 32 characters and keep it stable across restarts. |
| `MAIL_MODE` | Leave the default preview mode for local testing. [Configure SMTP](docs/reference.md#enable-smtp) for delivery. |

```sh
npm run db:check
npm run dev
```

The database check writes, reads and removes a temporary document. Vite serves the app on port 5173 and proxies API requests to Express on port 4000.

1. [Create an account](http://localhost:5173/register) with a display name, email and a 15–128 character passphrase.
2. On the empty dashboard, choose **Monitor** beside **PulseWatch API**, name the monitor and save. Confirm the worker records an HTTP 200 result.
3. To check your own service, select **Add monitor**, choose **Website** or **API**, and enter its public HTTPS address. Keep `npm run dev` running while you test.

## Test and verify

Run these from the repository root. The integration tests start disposable local MongoDB instances. The first run may download MongoDB.

| Command | Coverage |
| --- | --- |
| `npm test` | API validation, account isolation, scheduling, incident transitions and analytics |
| `npm run test:worker` | Real HTTP checks, MongoDB writes, incident history, status privacy and loopback email delivery |
| `npm run test:vercel` | Serverless initialization and scheduled job handling |
| `npx playwright install chromium` then `npm run test:e2e` | Build the client and walk through registration, outage, recovery and public status as owner and visitor |
| `npm run lint` and `npm run build` | Check code conventions and create the production frontend |

The [browser fixture](server/integration/site.mjs) returns HTTP 200, 503, 503 and 200 on loopback. It advances due times so the [browser test](server/integration/browser.mjs) can exercise the whole incident without waiting for real downtime.

## Deployment and limits

The [live app](https://pulsewatch-topaz.vercel.app/) serves React and Express on one Vercel domain. [Service health](https://pulsewatch-topaz.vercel.app/health) checks API and database connectivity. Check [workflow runs](https://github.com/Rameshwar-18/PulseWatch/actions/workflows/monitor.yml) separately to verify scheduling.

- **Timing.** Custom monitors have a five-minute interval. GitHub Actions can delay or skip scheduled runs. A delayed worker takes the latest due sample and skips the backlog. Forks need their own [scheduler configuration](docs/deployment.md#schedule-checks).
- **Coverage.** Each check measures time to response headers with a five-second timeout. Only a 2xx status counts as success. Redirects count as failures and response bodies are discarded. Use the final HTTPS URL, without credentials, query strings or fragments. The server rejects IP literals and private DNS results.
- **Availability.** Check success is successful samples divided by completed samples. Three successes, one timeout and one missed check give **75%**. Gaps are excluded. This measures sampled availability. Raw results expire after seven days.

## Development with Code0

Codex used the [Code0 VS Code extension](https://marketplace.visualstudio.com/items?itemName=frigga.code0) to compare staged code and tests in Git Tree. The most useful comparisons exposed cases that the original tests would have missed. Code0 Chat did not provide usable suggestions during these sessions. Codex also assisted with implementation and testing.

The [development log](docs/code0-log.md) links these five reviews to their commits and explains how to repeat each check.

| Task | Finding from the Git Tree review | How the result was verified |
| --- | --- | --- |
| [Profile updates](docs/code0-log.md#profile-updates) | The session could expire between authorization and a display-name update. The database write checked only the user ID. | A test invalidates the session just before the write. The revised query checks the session version, returns HTTP 401 through the API and leaves the name unchanged. |
| [Uptime analytics](docs/code0-log.md#uptime-analytics) | A two-check test could pass even if analytics counted only the 20 results visible in the table. | Tested 20 successes, one failure and one missed check. The list and chart both showed 95.24% for the day, excluding the missed check. |
| [Email retries](docs/code0-log.md#email-retries) | The original test covered only the first of three retry delays. | A local SMTP test advanced time by 30 seconds, two minutes and ten minutes. Temporary failures stopped after four attempts. A permanent refusal stopped after one. |
| [Status page privacy](docs/code0-log.md#status-page-privacy) | Searching for known private values could miss a new field exposed by the public report. | Tests compare the exact public fields, then archive the two services one at a time. The final removal makes the public URL return HTTP 404. |
| [Monitor filters](docs/code0-log.md#monitor-filters) | The browser test retried a failed refresh before applying any filters. | Reproduced the lost search, moved filter state above the loading view and verified that both the Paused filter and the search survive a retry. |

[Setup and API reference](docs/reference.md) · [Deployment guide](docs/deployment.md) · [Original build plan](docs/pulsewatch-build-plan.md)
