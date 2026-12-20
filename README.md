# PulseWatch

PulseWatch checks public websites and APIs and shows each signed-in user their own results. Choose **Add monitor**, select **Website** or **API**, and enter a domain or public HTTPS health URL. Custom monitors run on a five-minute schedule even when the browser is closed. MongoDB stores results, Express runs the checks and React shows availability, response times and incidents.

The [build plan](docs/pulsewatch-build-plan.md) covers the first release, architecture, API, data model and test cases.

[Local setup](#run-locally) · [Browser test](#test-the-full-workflow) · [Deploy on Vercel](docs/deployment.md#vercel) · [Code0 activities](#development-with-code0)

## Screenshots

These screenshots use a disposable demo account and an accelerated local HTTP fixture. The private monitor **Checkout API** appears as **Payments** on the public page.

![PulseWatch dashboard showing a successful scheduled check and API and database readiness](docs/screenshots/dashboard.png)

| Mobile monitor filters | Public page after recovery |
| --- | --- |
| ![Paused monitor with the Checkout search retained](docs/screenshots/monitors.png) | ![Payments operational with a resolved incident](docs/screenshots/public.png) |

## Run locally

Use Node.js 22.19.0 or newer and npm 10 or newer. For accounts, configure [MongoDB and a session key](#connect-mongodb-atlas) before starting the servers. You can preview the service health page without credentials. Run these commands from the repository root.

```sh
npm ci
npm run dev
```

Open [Create account](http://localhost:5173/register) or [Sign in](http://localhost:5173/login). [Service health](http://localhost:5173/health) shows **API connected** without database credentials and **API and database connected** after a successful MongoDB ping. Select **Check again** to repeat the request. Vite proxies `/api` to Express.

## Connect MongoDB Atlas

1. Create an Atlas cluster. Give a dedicated [database user](https://www.mongodb.com/docs/atlas/security-add-mongodb-users/) the specific privilege `readWrite` on the `pulsewatch` database for that cluster.
2. Add the public IPs of the machines running Express and the worker to the project [IP access list](https://www.mongodb.com/docs/atlas/security/ip-access-list/). If your public IP changes, update the entry and remove obsolete addresses.
3. If `server/.env` does not exist, copy [server/.env.example](server/.env.example) to that path. Set `MONGODB_URI` to the Node.js driver URI from Atlas with the database username and percent-encoded password. Keep the credentials local. Never put the URI in React, Git, screenshots or a `VITE_` variable.
4. Generate a random signing key once with the command below. Save the output as `SESSION_SECRET` in `server/.env`. A configured database requires a key of at least 32 characters. Keep this value private and consistent across restarts and app instances. Replacing it invalidates existing sessions.

   ```sh
   node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
   ```

5. After `npm ci`, run `npm run db:check` from the root. This explicit check pings MongoDB, inserts and reads one uniquely identified document in `pulsewatch.connection_checks`, then removes it. The empty collection can remain.
6. Start or restart `npm run dev` after changing `server/.env`. The default API port is 4000.

The server uses a shared Mongoose connection to the `pulsewatch` database. A blank URI enables API-only mode. With a configured URI, an initial connection failure stops startup. Check the IP list, credentials, DNS and cluster availability before restarting.

| Endpoint | Meaning |
| --- | --- |
| [GET /api/v1/health](http://localhost:4000/api/v1/health) | HTTP 200 while the API is running |
| [GET /api/v1/health/ready](http://localhost:4000/api/v1/health/ready) | HTTP 200 after a successful database ping, otherwise 503 with `unconfigured` or `unavailable` |

## Try the account workflow

1. Register with a display name, an email address and a passphrase of 15–128 characters. Refresh the [Dashboard](http://localhost:5173/dashboard) to check that you stay signed in. Open **Account settings** from the sidebar or the mobile navigation menu.
2. Save a new display name. Sign in to the same account in a private window and check the updated name.
3. In the first window, select **Password**, enter your current password and a new passphrase, then save. Refresh the private window. It should return to sign-in.
4. Sign out of the first window and revisit [Account settings](http://localhost:5173/account). Confirm that the old password fails and the new one works.

### Account API

All paths below start with `/api/v1/auth`. The React client sends same-origin requests with a session cookie. For POST and PATCH requests, include `X-PulseWatch-Request: 1` and send any body as JSON. A blank `MONGODB_URI` disables these routes with HTTP 503.

| Request | JSON fields | Result |
| --- | --- | --- |
| POST /register | `name`, `email`, `password` | 201 and a new session, or 409 for a duplicate email |
| POST /login | `email`, `password` | 200 and a fresh session, or 401 for incorrect credentials |
| GET /me | None | 200 with the signed-in profile, or 401 if signed out |
| PATCH /me | `name` | 200 with the updated profile |
| PATCH /password | `currentPassword`, `newPassword` | 200 with a new session and all older sessions revoked |
| POST /logout | None | 204 after destroying the current session |

Express validates inputs with Zod and hashes passwords with Argon2id. MongoDB stores the unique, normalized email and the password hash in `users`. The browser receives a signed, HttpOnly, SameSite=Lax cookie with a seven-day lifetime. Session data lives in `sessions` with an expiry index. Each protected request checks the stored session version against the user's current version. Changing a password increments that version.

For deployment, serve the built app and API on one HTTPS origin and set `NODE_ENV=production`. Use `TRUST_PROXY=1` only behind one trusted reverse proxy that overwrites forwarded headers and prevents direct access to Express.

**Current limits.** Registration, sign-in and password changes share a limit of 15 attempts per IP per 15 minutes within each server process. Multiple replicas would need a shared rate limiter. Accounts support self-service profile and password changes. Only email alerts require mailbox verification. Email changes, password recovery and administrator tools are outside this release.

## Commands

| Command from the root | Purpose |
| --- | --- |
| `npm run dev` | Start the Vite client, Express API and monitoring worker with automatic reload |
| `npm run worker` | Run just the background worker using the server configuration |
| `npm run dev -w client` or `npm run dev -w server` | Run only one workspace |
| `npm test` | Run offline account, monitor, API, database and incident tests with Node's test runner |
| `npm run test:e2e` | Build React and run the owner and visitor workflow with Playwright and disposable MongoDB. See [browser setup](#test-the-full-workflow). |
| `npm run deploy:check` | Check standalone server settings and the built client before release. See the [deployment guide](docs/deployment.md). |
| `npm run test:vercel` | Test the Vercel API handler locally with a disposable database. |
| `npm run verify:live -- https://your-host.example` | Check the hosted dashboard, assets, API, MongoDB readiness and signed-out access. Replace the example origin with the deployed HTTPS origin. |
| `npm run test:worker` | Start disposable MongoDB replica sets, a loopback HTTP endpoint, a local SMTP inbox and the actual monitoring worker. The first run downloads MongoDB. Two scheduled checks take about a minute. No Atlas credentials are needed. |
| `npm run db:check` | Verify live MongoDB read and write permissions |
| `npm run lint` | Check JavaScript and JSX with ESLint |
| `npm run format:check` | Verify formatting without editing files |
| `npm run format` | Apply Prettier formatting |
| `npm run build` | Build the React app into `client/dist` |
| `npm start` | Serve the API and built client together on [localhost:4000](http://localhost:4000) |

Stop the development servers before running the built app on the same port. Run `npm run build` before `npm start` and after changing the client.

On [Vercel](docs/deployment.md#vercel), import the repository root as a multi-service project. The Express service `server` handles `/api/*` and the Vite service `client` serves the site on the same domain. The production GitHub Actions workflow calls the protected monitoring endpoint every five minutes. Other installations must [configure their own scheduler](docs/deployment.md#schedule-checks).

For a standalone server, run `npm start` and `npm run worker` as separate processes with the same server settings. Both need access to MongoDB. The worker uses transactions, so use Atlas or a local replica set. In production set `NODE_ENV=production` and configure at least one approved HTTPS endpoint. Keep the worker host awake and connected.

## Test the full workflow

After `npm ci`, run these commands from the repository root.

```sh
npx playwright install chromium
npm run test:e2e
```

If Chrome is already installed, you can skip the browser download by setting `PW_CHANNEL=chrome` before the test. In PowerShell use `$env:PW_CHANNEL = 'chrome'`. Set `PW_SCREENSHOTS=1` to write optional images to the ignored `coverage/review/` directory.

The [browser test](server/integration/browser.mjs) starts Express, a temporary MongoDB replica set and a loopback HTTP service. The first run may download MongoDB. No Atlas, SMTP credentials or running development servers are required.

1. Register, sign out, sign in, validate a monitor name and create a monitor. Reload to verify the saved result.
2. Use the mobile menu from the keyboard, preview a private page, save a draft and publish it. A second browser context checks visibility without a login.
3. Run a 200, two 503s and a 200 through the real probe and database transaction. Verify one incident, both notifications, recovery and withdrawal of the public page. The [fixture](server/integration/site.mjs) advances each due time for speed. Use `npm run test:worker` for wall-clock scheduling.
4. Pause a monitor and filter the list. Interrupt a refresh, retry it and confirm the search and filter survive. Resume and archive the monitor.

The test checks for horizontal overflow on seven screens at 320, 390 and 1280 pixels. The dashboard also runs at 768, 820, 1024 and 1440 pixels. These checks use Chromium layout sizes and do not cover every browser or physical device.

## Dashboard

After sign-in, the [Dashboard](http://localhost:5173/dashboard) shows counts for all your monitors, how many are enabled or paused, and the five newest records. **Service health** reports the PulseWatch API and MongoDB readiness check, independently of your monitors. Use **Refresh dashboard** to fetch the latest counts and check both services again.

With no monitors, choose an available endpoint to prefill the setup form. Once you have monitors, select **View all** or [Monitors](http://localhost:5173/monitors) for the full searchable list. On small screens, open the menu beside the PulseWatch logo to switch pages or sign out.

## Try monitor management

1. In development, sign in and choose **Add monitor**. Enter a name and a public HTTPS URL you have permission to check. Save and wait for **Up** and an HTTP 200 result. Leave `npm run dev` running for another five minutes and check that the result timestamp advanced.
2. Select **Pause**, then use the pencil button to change the name. The monitor stays paused. Search for its name or URL, or select **Paused**.
3. Select **Resume**. The monitor returns to pending and is due immediately. Open **Edit** in a second tab, pause in the first tab, then try to save the older edit. The app warns you and reloads the current record.
4. Select the archive icon, then **Cancel** to keep the record. Confirming **Archive monitor** stops scheduling and removes the monitor from your list. The archived record stays in MongoDB. Adding the same endpoint again creates a separate record.

### Endpoints

Custom monitors use a public domain with HTTPS on port 443. A domain without a scheme defaults to HTTPS. Use the final URL, since redirects count as failures. IP literals, private or mixed DNS results, credentials, fragments and query strings are rejected. Use a read-only path without secrets. Website and API checks both measure the HTTP status and time to response headers. They do not inspect JSON fields or page content.

Development includes two local endpoints from the running Express app, **PulseWatch API** and **Database readiness**. Production excludes both. To offer other endpoints, set `PROBE_TARGETS` in `server/.env` and restart both the API and worker. Use only HTTPS endpoints you control or have permission to monitor. Replace this example with your own endpoint.

```dotenv
PROBE_TARGETS=[{"id":"store","label":"Store API","url":"https://example.com/health"}]
```

The catalog accepts up to 50 entries. Use a stable, unique ID of up to 64 lowercase letters, digits or hyphens, starting with a letter. The `local-` prefix is reserved. Give a new destination a new ID so its history stays separate. Signed-in users see the IDs and labels. The server keeps the URLs private. Each account can have one unarchived monitor per endpoint, including paused monitors.

### How scheduled checks work

- The worker claims due monitors in MongoDB and runs up to five checks at once. A claim expires after 30 seconds if the worker stops. On restart the worker skips missed intervals and checks the latest due slot.
- Each GET has a five-second deadline. Latency measures time through response headers. The worker discards the body, never follows redirects and checks resolved addresses before connecting. Only the two built-in development URLs may use HTTP on loopback.
- A 2xx response sets **Up**. The first failure sets **Suspect**, two consecutive failures set **Down**, and one success restores **Up**. Failures include non-2xx responses, timeouts and DNS or TLS errors. A missed observation breaks an unconfirmed failure streak. **Unknown** means the worker could not evaluate a target. **Stale** means there is no fresh observation after two intervals plus five seconds.
- A transaction saves the check and advances the schedule together. A unique index allows one saved result per monitor and scheduled time. A crash can still cause a repeated network request. Pausing, editing or archiving cancels outstanding writes for the old configuration.
- The dashboard and monitor list refresh results every 15 seconds while visible. MongoDB expires raw check records after seven days. The monitor keeps a separate latest result for display. Incident history is stored separately. New incidents and recoveries also appear in the notification inbox.

### Uptime analytics and response times

Select a monitor name on the dashboard or [Monitors](http://localhost:5173/monitors). The list shows the last 24 hours of check success. The detail view opens on the same period. Switch to **1 hour** or **7 days** to compare recent behavior with a longer trend. The selected period survives a reload.

- **Check success** measures sampled uptime. Divide successes by completed checks (successes plus failures). For example, three successes, one timeout and one missed check yield 75%. Missed checks and periods without observations are excluded. The percentage cannot tell you exactly how many minutes a service was available.
- **Response time** measures successful requests through response headers. The overall mean weights each request equally. The 95th percentile is the value at rank `ceil(0.95 × sample count)` after sorting. Zero milliseconds is valid. Without a successful timing the chart shows no data.
- **Chart intervals** are one or five minutes in the hourly view, 15 minutes in the daily view and two hours in the weekly view. The line breaks when an interval has no successful timing. The strip marks any interval containing a failure in red. Green means at least one success with no failures. Gray means there were no completed checks. Hover, touch or use the arrow keys on the plot to inspect an interval.
- **Recent checks** shows five rows initially and expands to the latest 20 in the selected period. Times use the browser's local clock. The report refreshes every 15 seconds while visible.

### Monitor API

These routes require a signed-in session. Prefix paths with `/api/v1` and send `X-PulseWatch-Request: 1` on writes. Supply JSON for POST and PATCH requests.

| Request | Behavior |
| --- | --- |
| GET /targets | List the IDs and labels of approved endpoints |
| GET /monitors | List this account's unarchived monitors, newest first, with `success24h` as a percentage or null |
| GET /monitors/:id | Return one owned monitor and its revision in the ETag header |
| GET /monitors/:id/checks | Return the last 20 checks, newest first, with scheduled and completion times, outcome, HTTP status, latency and error code |
| GET /monitors/:id/checks?range=24h | Return the monitor, full-window analytics, up to three recent incidents overlapping the window and up to 20 recent checks. Accepts `1h`, `24h` or `7d`. Other ranges return 400. |
| GET /incidents | List owned incidents, newest first, including archived monitors. Optional filters are `state` (open, resolved or interrupted), `monitorId` and `page` (starts at 1). Returns 20 entries per page and `hasMore`. |
| POST /monitors | Send `name`, `url`, `kind` (website or api) and `intervalSec` (300). Built-in targets use `targetId` instead of `url` and `kind`. |
| PATCH /monitors/:id | Change `name`, `intervalSec` or `enabled`. The endpoint remains fixed. |
| DELETE /monitors/:id | Archive the monitor, clear its next check and return 204 |

The dashboard sends the last revision in `If-Match` on PATCH and DELETE, for example `If-Match: "0"`. Stale writes return 412. Duplicate endpoints return 409. On monitor detail and edit routes, missing, archived and other users' records return the same 404. The [monitor tests](server/tests/monitors.test.js) exercise the API with two independent sessions and an in-memory model.

## Repository layout

~~~text
client/
  src/app/               Routing, responsive navigation, shared API client and styles
  src/features/auth/     Registration, login and account forms
  src/features/monitors/ Private monitor dashboard, forms and filters
  src/features/incidents/ Downtime history, filters and shared incident timeline
  src/features/notifications/ Inbox, previews and email verification
  src/features/health/   API connection check
  src/features/status/   Status editor, private preview and public report
  public/                Static assets
server/
  src/app.js             Express application factory
  src/index.js           HTTP listener and client build location
  src/worker.js          Monitoring process and graceful shutdown
  src/config/            Environment validation, target catalog and database connection
  scripts/               Opt-in live database check
  src/middleware/        Session checks, JSON errors and unknown routes
  src/modules/auth/      Account storage, request validation and session routes
  src/modules/monitors/  Monitor model, owner-scoped routes and schedule changes
  src/modules/incidents/ Incident storage, transition writes and history queries
  src/modules/alerts/    Inbox, email preferences, SMTP and delivery retries
  src/modules/status/    Publication settings and anonymous reports
  src/modules/health/    Liveness and database readiness endpoints
  src/monitoring/        HTTP checks, scheduling, database claims and state changes
  tests/                 API, probe, worker and incident tests
  integration/           End-to-end worker test with disposable MongoDB
docs/                    Build plan and development log
~~~

## Incident detection and downtime history

Open [Incidents](http://localhost:5173/incidents) to filter by monitor and status. Each monitor report also shows its three latest incidents overlapping the selected period. **Full history** opens all dates for that monitor. The page refreshes every 15 seconds while visible.

- **Open** starts at the first failed check. The second consecutive failure confirms the outage and supplies the displayed HTTP status or error category. A missed observation breaks an unconfirmed streak and leaves a confirmed incident open.
- **Resolved** means a successful check confirmed recovery. A failure at 10:00, another at 10:01 and a success at 10:04 produce one four-minute incident.
- **Interrupted** means the user paused or archived the monitor before a recovery was observed. Resuming starts a fresh streak.

Durations cover the full interval from first failure to recovery, interruption or the latest refresh. They include gaps in observation and are estimates. The worker saves the check, monitor state and incident change in one MongoDB transaction. A partial unique index allows only one open incident per monitor. History survives the seven-day expiry of raw checks and starts with new detections after this version is installed. Older outages are not reconstructed.

Run `npm run test:worker` to exercise the [database and API tests](server/integration/incidents.mjs) against disposable local MongoDB.

To run only the incident tests, use the following command from the repository root.

```sh
node --test server/tests/incident.test.mjs
```

## Email alerts and notifications

Open [Notifications](http://localhost:5173/notifications) to see the latest 30 alerts and mark all as read. The navigation badge counts unread messages across the account. The inbox refreshes every 15 seconds while the workspace is visible. Each alert links to that monitor's incident history.

- **Preview mode** is the default. Use **View sample email** before any checks fail, or **View email** on a real alert. Preview messages stay in the app. Switching to SMTP later only affects new events.
- **Outage** alerts appear on the second consecutive failure. Further failures and missed checks leave the same outage open. A successful check triggers a single **recovery** alert with elapsed time from the first failure. Pausing and archiving never announce recovery.
- **Email delivery** is optional. The in-app inbox remains available when email is off or a send fails.

### Enable SMTP

1. In the Git-ignored `server/.env`, set `MAIL_MODE=smtp`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` and `SMTP_FROM` using your provider's settings. Use a provider-approved sender address. Port 465 uses implicit TLS. Other ports, including 587, require STARTTLS. Keep credentials on the server.
2. Restart the API and worker with the same settings. Sign in with an address whose inbox you control. Choose **Notifications → Send verification code**. Enter the six digits in the app and choose **Verify and enable**. Codes expire in ten minutes, with five guesses and a one-minute resend cooldown.
3. To stop alerts, select **Turn off**. The worker checks consent again before sending. A message already handed to SMTP cannot be recalled.

The worker stores an inbox entry in the same MongoDB transaction as the incident and check. A unique index prevents duplicate jobs for an incident, event and account. A separate loop claims queued messages with 90-second leases. A recovery waits for the opening attempt and any retries. Temporary failures retry after 30 seconds, two minutes and ten minutes. Permanent refusals stop immediately. **SMTP accepted** means the mail server accepted the message. Final inbox delivery depends on the provider. A timeout after acceptance can still cause a duplicate even with a stable Message-ID.

Run `npm run test:worker` to exercise the [SMTP integration test](server/integration/alerts.mjs). It inspects the recipient, subjects, order and recovery duration in a disposable loopback inbox. It needs no external mail account.

### Notification API

All requests require a session. Prefix paths with `/api/v1` and send `X-PulseWatch-Request: 1` plus JSON on writes.

| Request | Body | Result |
| --- | --- | --- |
| GET /notifications | — | Recent alerts, unread count, mail mode and verification status |
| PATCH /notifications/read | `{}` | Mark all notifications for this account as read |
| POST /notifications/code | `{}` | Request a code at the account's registered email address |
| POST /notifications/confirm | `{"code":"123456"}` | Verify the address and enable alerts |
| PATCH /notifications/email | `{"enabled":false}` | Change the verified account's email preference |

## Public status page

Each account can manage one page. Sign in and open [Status page](http://localhost:5173/status-page).

1. Enter a title and a unique address such as `northstar`. Use 3–48 lowercase English letters or digits with single hyphens between words. Saving a draft reserves the address. Changing it releases the previous address for reuse.
2. Choose the monitors to share and give each a distinct public label. Anyone with the published link can read the title, address and labels, so keep private details out of them.
3. Use **Preview** to inspect a private snapshot. **Save draft** keeps the page private. Choose **Publish page**, then **Copy link** and open the link in a signed-out browser. A localhost link works on your machine. To share it externally, host the app and API at a reachable address.
4. **Unpublish** hides the saved page even if you have unfinished edits. Archiving a monitor removes its service and history from the report. When no selected services remain, the link becomes unavailable.

Visitors at `/status/:slug` see 24 hourly bars per service. Each hour shows success, failure, mixed results or no data. The percentage is successful checks divided by completed checks over the last 24 hours. Missed checks are excluded. Paused, stale or unknown services prevent an all-operational summary. The page shows up to ten recent incidents overlapping the past seven days, with public labels, outcomes and times. Private monitor names, URLs, IDs and diagnostic messages stay out of the report. The visible page refreshes every 15 seconds and reflects withdrawals on the next successful refresh.

### Status API

All paths below use the `/api/v1` prefix.

| Method and path | Purpose |
| --- | --- |
| `GET /status-page` | Load the signed-in owner's settings and available monitors. |
| `POST /status-page/preview` | Render a private snapshot without saving. |
| `PUT /status-page` | Save settings and publication state. |
| `PATCH /status-page` | Send `{"published":false}` to withdraw the saved page. |
| `GET /public/status/:slug` | Fetch the public report without a session. Responses use `no-store`. Missing, private and empty pages return 404. |

Preview and save accept `{title, slug, published, components: [{monitorId, publicLabel}]}`. Send `X-PulseWatch-Request: 1` on authenticated writes. Use `If-Match: "0"` on the first PUT and the current quoted page revision on subsequent PUT and PATCH requests. A stale revision returns 412 so an old tab cannot silently republish a withdrawn page. A taken address returns 409.

Run `npm run test:worker` for the [publication and privacy integration tests](server/integration/status.mjs).

## Development with Code0

Five examples from Code0's Git Tree in VS Code are summarized below. The [development log](docs/code0-log.md) records the checks and outcomes.

- **Incident transitions and history.** Comparing the tests with the pause rules and history query revealed missing coverage for late failures and incidents spanning the start of a chart. Added tests for both, including recovery exactly at the boundary.
- **Account sessions.** Comparing the middleware and database writes identified a profile update that could still go through after another device changed the password. A regression test verifies the old name stays intact.
- **Monitor management and public visibility.** Compared ownership filters with the unique index and reviewed the public report against its tests. Two-account checks confirmed that pausing reserves an endpoint and archiving releases it. Added exact field checks for public responses and verified that archived services disappear.
- **Monitor filters and browser testing.** Compared the React loading state with the browser test in Git Tree. Reproduced a refresh clearing the search and moved the filters above the loading view. Tested that both values survive a failed refresh and retry.
- **Worker leases and email retries.** Compared the worker and email jobs against the integration tests. Added checks for expired leases, all three retry delays, the four-attempt limit and permanent mail refusals.

Codex assisted with implementation and tests. The Code0 activities above used its diff viewer. Code0 chat returned no usable AI suggestions in these sessions.
