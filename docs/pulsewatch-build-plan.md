# PulseWatch build plan

**First user** — A freelance developer responsible for several client websites and APIs.

**Promise** — Find out when an endpoint starts failing, see the evidence, and tell the client when it recovers.

**First demo** — Add a health endpoint, show a real successful check, trigger two controlled failures, show one incident and a preview alert, then restore the endpoint. A visitor sees the recovery on a public status page without signing in.

This is a proposed implementation plan. Check off items only after verifying them. The Frigga assessment requires MERN, genuine Code0 use, tests, documentation and a public repository. The product choices below are recommendations.

## 1. Decide what ships

| Priority | Deliverable | Acceptance check |
| --- | --- | --- |
| Essential | Personal account and monitor management | A user can create, rename, pause, resume and archive their own monitors. A second account cannot access them. |
| Essential | Scheduled HTTP checks | Checks continue with the browser closed. A refresh shows stored results and timestamps. |
| Essential | Monitor overview and details | Show current state, last check, 24-hour success rate, response times and recent outcomes. |
| Essential | Automatic incident history | Two consecutive failures open one incident. One subsequent success resolves it. |
| Essential | Assessment evidence | Tests, setup, screenshots or video, 3–5 genuine Code0 activities, limitations and a public GitHub link. |
| Next | Shareable status page | Owner explicitly selects monitors. A signed-out visitor sees only their public labels, safe summaries and incident times. |
| Next | Email alerts | Send one opening and one recovery message to a test inbox. Verify the inbox before describing email as delivered. |
| Later | Commercial SaaS | Validate demand before adding teams, billing, multi-region checks, custom domains or AI features. |

Finish and test the essentials before taking on either extra. A recorded local demo meets the brief. Live hosting is optional.

## 2. Build one repository with two Node entry points

~~~text
React dashboard and public page
        | JSON over /api/v1
Express API  <---->  MongoDB  <---->  Node worker  ----> approved HTTPS targets
                         ^                 |
                         +--- alert jobs --+----------> test inbox
~~~

- **Client** — React, Vite, React Router, TanStack Query for remote data, Recharts for a line chart, CSS or Tailwind for layout. Poll visible dashboards every 15 seconds. Invalidate affected queries after edits. The browser never schedules probes.
- **API** — Node.js, Express, Mongoose, Zod, server-side sessions backed by MongoDB and Argon2id password hashes. Use JavaScript modules throughout for a small first release. Use TypeScript throughout instead if already comfortable with it.
- **Worker** — A separate Node process in the same server package, sharing models and business logic. Start with one worker, bounded concurrency and a MongoDB schedule. No Redis or WebSockets needed for this release.
- **Tests** — Vitest, Supertest, React Testing Library and a separate MongoDB test replica set. Use a fake clock and a replaceable HTTP client for deterministic checks. Add one browser smoke test or document the manual equivalent.

~~~text
client/src/
  app/                 routes, providers, API client
  features/            auth, monitors, incidents, public-status
  components/          forms, status badges, chart, layout
server/src/
  app.js               Express setup, importable by tests
  index.js             database connection and HTTP listener
  worker.js            scheduler and shutdown handling
  config/              validated environment and target catalog
  middleware/          session, ownership, request validation, errors
  modules/             auth, monitors, checks, incidents, status, alerts
  monitoring/          probe, schedule, transition rules, metrics
server/tests/          unit and integration tests
docs/                  decisions, Code0 log, demo assets, test checklist
~~~

Keep routes thin. Put the incident rules in a pure function that accepts previous state, check result and time. The API and worker should share one definition of each model.

## 3. Start from the current repository

1. Keep the existing Git history. Add root npm workspaces for `client` and `server`, a single lockfile, linting, formatting, `.gitignore` and `.env.example` with placeholders. Ignore secrets, dependencies, coverage, logs and build output before the first commit.
2. Use Node 22.19.0 and npm 10.9.3 initially, matching this machine. Scaffold the React client with Vite. Check the [Vite prerequisites](https://vite.dev/guide/) if changing Node or template versions.
3. Create separate development and test databases using Atlas or a local replica set. Use scoped credentials. Restrict database network access to the required hosts. Make test cleanup refuse any database outside the dedicated test environment.
4. Validate configuration on startup. Include `MONGODB_URI`, `SESSION_SECRET`, `APP_ORIGIN`, `PORT`, `PROBE_TARGETS` and optional mail settings. Keep all credentials on the server. Proxy `/api` from Vite to Express in development.
5. Add root scripts with the following intended behavior. These commands become available after scaffolding.

| Command | Purpose |
| --- | --- |
| `npm ci` | Reproduce the locked dependencies on a fresh clone |
| `npm run dev` | Start React, Express and the worker together with labeled logs |
| `npm run dev:fixture` | Start a controlled test service that can return 200, 503 or a timeout |
| `npm run lint`, `npm test`, `npm run build` | Verify style, behavior and the production client build |
| `npm start`, `npm run worker` | Run the production web server and worker as separate processes |

**First working milestone** — Sign in, add one approved endpoint, watch the worker write a result and render the HTTP status and elapsed milliseconds in React. Reload and confirm the same result is still there. Make a focused commit before adding charts.

## 4. Design the database around the workflow

Store timestamps in UTC. Convert to local time in the UI and label the time zone. Use references for high-volume histories.

| Collection | Main fields | Important indexes |
| --- | --- | --- |
| users | emailNormalized, passwordHash, createdAt | unique emailNormalized |
| monitors | ownerId, name, targetId, intervalSec, enabled, archivedAt, state, failureCount, firstFailureAt, lastCheckedAt, nextCheckAt, leaseUntil, leaseToken, revision | ownerId + archivedAt, enabled + nextCheckAt |
| checks | monitorId, scheduledAt, checkedAt, outcome, httpStatus, latencyMs, errorCode | unique monitorId + scheduledAt, monitorId + checkedAt descending, TTL on checkedAt |
| incidents | monitorId, startedAt, detectedAt, endedAt, outcome, reason | monitorId + startedAt, unique partial index on monitorId for open incidents |
| statusPages | ownerId, slug, published, components with monitorId and publicLabel | unique slug |
| alertJobs | incidentId, event, recipientId, attempts, nextAttemptAt, deliveryState | unique incidentId + event + recipientId, deliveryState + nextAttemptAt |

Use the session store's own collection. Add the final two collections only when implementing those features. Keep raw checks for seven days initially. A one-minute monitor generates 10,080 samples per week. Filter dashboard queries by time because [MongoDB TTL cleanup can lag](https://www.mongodb.com/docs/manual/core/index-ttl/). Keep incident summaries separately. Archive monitors to preserve history, remove them from published views and disclose retention.

## 5. Specify the API before building every screen

Base path `/api/v1`. Derive the owner from the session. Scope every private query, including nested histories, to that owner. Validate route parameters, bodies, ranges and page sizes. Return a consistent error body such as `{ "error": { "code": "INVALID_TARGET", "message": "Select an approved endpoint." } }`.

| Method and route | Behavior |
| --- | --- |
| GET /health | Minimal readiness response, no secrets |
| POST /auth/register, POST /auth/login | Create account or authenticate, rotate session |
| GET /auth/me, POST /auth/logout | Restore session or destroy it |
| GET /targets | Return approved target IDs and safe display labels |
| POST /monitors | Accept name, targetId and intervalSec. Schedule first check immediately. |
| GET /monitors, GET /monitors/:id | List or inspect owned monitors with latest results and summary metrics |
| PATCH /monitors/:id | Rename, change interval, pause or resume. Keep target fixed so history stays meaningful. |
| DELETE /monitors/:id | Archive and stop scheduling |
| GET /monitors/:id/checks?range=24h | Return chart buckets and paginated recent samples |
| GET /incidents?state=open&monitorId=… | Filter owned incident history |
| PUT /status-page | Save slug, publication flag and explicitly selected owned components |
| GET /public/status/:slug | Return only published, sanitized fields or 404 |

Use 201 for creation, 204 for successful empty responses, 400 for validation, 401 for missing sessions, 404 for missing or inaccessible records, 409 for duplicates and 429 for throttling. Use a generic 500 with a request ID. Never expose stack traces, raw network errors or session data.

## 6. Implement the monitoring engine

### Request safety

Monitoring causes the server to make outbound connections. An unrestricted URL field can expose private infrastructure. Follow [OWASP's SSRF prevention guidance](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html).

- **Assessment default** — Configure a short server-side catalog of exact HTTPS health URLs you control or have permission to monitor. Users select an ID. Reject unknown IDs and URL overrides. Keep the local demo fixture separate, hard-coded for development and disabled in production.
- Allow only GET, HTTPS and port 443 for live probes. Disable redirects, keep TLS verification enabled, reject embedded credentials, use a five-second total deadline, cap response bytes and discard bodies. Never forward app cookies or authorization headers.
- Check all DNS results against public-address rules for IPv4 and IPv6. Connect only to a validated address while preserving hostname and certificate checks. Block private, loopback, link-local, metadata and other non-public destinations at the network layer as well. Use isolation before enabling self-service targets. If the controls are unavailable, keep the demo on controlled fixtures.
- **SaaS expansion** — Add domain ownership verification, self-service target registration, outbound network controls, per-account and per-destination quotas, and an abuse review before making arbitrary customer destinations available.

### Schedule and record a check

1. Every few seconds, atomically claim a due, active monitor with an expired or empty lease. Assign a fresh token and a lease longer than the request deadline. Limit concurrency, for example to five requests.
2. Run the probe outside the database transaction. Measure elapsed time to response headers using a monotonic clock. Treat 2xx as success. Classify HTTP errors, timeouts, DNS and TLS failures. Treat internal worker faults as missing observations and log them separately.
3. In a short [MongoDB transaction](https://www.mongodb.com/docs/manual/core/transactions/), recheck the lease token, revision and active state. Insert one check per scheduled slot, update the monitor, transition any incident and enqueue any alert. Commit together. A replay must have no duplicate effects.
4. Release the lease and advance to the next future slot. Skip missed intervals after downtime. Never invent samples. Expired leases permit recovery after a crash. Invalidate in-flight results when pausing or archiving.
5. Send email after commit. Retry temporary failures with bounded backoff. Use an idempotency key where supported. A unique job prevents duplicate scheduling, but an ambiguous provider timeout can still cause duplicate delivery.

### State and metric rules

| Event | State and action |
| --- | --- |
| New or resumed | Pending until the next result. Reset failure streak. |
| Successful check | Up. Close any open incident and queue one recovery alert. |
| First failed check | Suspect. Record the first failure time. No incident yet. |
| Second consecutive failure | Down. Open one incident starting at the first failure. Record detection time separately. |
| More failures while down | Keep the incident open without repeated alerts. |
| Pause or archive | Stop probes. Mark any open incident as interrupted, never as a confirmed recovery. |
| No fresh check for two intervals plus timeout | Display stale or unknown. Preserve history and do not infer an outage. Reset an unconfirmed streak after a missed slot. |

For the first dashboard show **24-hour check success rate** = successful completed checks ÷ all completed checks × 100. Include target timeouts in the denominator. Show sample count and gaps. Zero samples means “No data”. This is a sample-based metric. Avoid calling it an SLA or exact time-based uptime. Chart successful latency separately and show failures as gaps or markers. Incident duration runs from first observed failure to first observed recovery and is an estimate.

## 7. Build the user interface in workflow order

| Screen | What the user can do |
| --- | --- |
| Sign up / sign in | Create an account, see field errors and return to their dashboard after login |
| Dashboard | Add a first monitor, filter active issues, inspect last result and freshness, pause or resume |
| Monitor form | Enter a label, select an approved endpoint, choose 1 or 5 minutes and see validation before saving |
| Monitor detail | Review latency chart, check success rate, last 20 results and incident timeline |
| Incidents | Filter open, resolved or interrupted events and open the affected monitor |
| Status settings and public view | Preview selected labels, publish, copy a link and unpublish |

Design empty, loading, error and stale states explicitly. Use text with status colors, keyboard-accessible controls, readable charts with tabular results, mobile layouts and confirmation before archiving. Keep internal URLs, error details, owner information and private monitor names off public pages.

## 8. Test and debug before submission

| Test level | Cases to prove |
| --- | --- |
| Unit | Success, failure, failure, failure, recovery produces exactly one incident and two alert jobs when enabled. A single transient failure never opens an incident. Test pause, stale data, missing slots, zero samples and time boundaries. |
| Probe | Controlled 200, 503, timeout, invalid TLS, redirect, rejected target, forbidden destination and changed DNS answer. Assert blocked cases never connect. |
| API and database | Register, duplicate email, login, logout, invalid interval, create, edit, archive, two-account isolation, unpublished status page and public data filtering. Verify persisted documents and HTTP responses. |
| Worker | Two claims for one slot, crash and lease expiry, pause during request, replay, transaction failure, recovery after restart and failed email retry. |
| UI and end-to-end | Sign in, create a monitor, refresh, observe failure and recovery, verify public view signed out and unpublish. Check mobile width, keyboard flow and API error states. |

Use an isolated fixture with controlled responses and a test-only clock for repeatable failures. Never deliberately disrupt a live website. For every bug, record a short reproduction, add a failing test where practical, fix it and rerun the relevant suite. Run lint, tests and build from a clean clone. Report actual results and any skipped tests.

For authentication and deployment, follow [Express security guidance](https://expressjs.com/en/advanced/best-practice-security/). Use HTTPS, HttpOnly cookies, Secure in production, appropriate SameSite settings, CSRF protection for state changes, login throttling, request size limits and redacted logs. Keep the web app and API on the same origin in production. Only allow verified recipients for real alerts.

## 9. Use Code0 during real implementation

The [Code0 development log](code0-log.md) records the five selected Git Tree reviews, their commits and verification steps. The table below preserves the original planning ideas.

| Ask Code0 to help with | Verify independently |
| --- | --- |
| Review monitor and check indexes for due work and history | Inspect indexes and try inserting the same scheduled slot twice |
| Review ownership checks on the monitor API | Use a second account to attempt reading and changing the first account's monitor |
| Draft incident transition tests | Hand-trace the failure sequence and compare persisted incidents and alert jobs |
| Improve the React monitor form | Try invalid inputs, keyboard navigation and a failed save |
| Debug a missed or duplicated scheduled check | Reproduce with a fake clock, restart the worker and rerun the regression test |

For each entry record date, task, prompt summary, suggestion, what you accepted or changed, your independent test, actual result and commit. Keep credentials and private data out of prompts and screenshots. Summarize the real entries in the README. Keep other AI assistance distinct from Code0.

## 10. Sequence the assessment work

Use the original email receipt time plus 72 hours as the deadline. Recalculate the remaining time before starting. These are focused work blocks with room between them for rest.

| Block | Estimated effort | Exit condition |
| --- | --- | --- |
| A. Foundation | 2–3 hours | Fresh install, DB connection, health route, test fixture, Code0 log |
| B. Accounts and monitors | 4–5 hours | Two accounts have isolated data and usable forms |
| C. First probe and scheduling | 4–6 hours | A check persists across reloads and the worker runs independently |
| D. Incident logic and dashboard | 4–6 hours | Repeatable outage and recovery with history, metrics and tests |
| E. Optional sharing and alerts | 3–5 hours | Signed-out status page and test inbox verified independently |
| F. Review and submission | 4–6 hours | Clean-clone run, fixes, screenshots, README and public repository link |

For each completed feature or fix, run the relevant checks, review the staged diff, commit the change with its tests and push it to GitHub. Verify the remote commit before starting the next task. Keep unrelated work in separate commits.

Protect the final review block. Cut optional alerts, hosted deployment or extra charts first if the deadline gets close.

## 11. Release and demonstrate

- [x] Deploy React and Express on one [Vercel domain](https://pulsewatch-topaz.vercel.app/). Verify the built assets, MongoDB readiness and signed-out access to a protected route.
- [ ] Confirm recurring production checks with the browser closed. The [workflow](https://github.com/Rameshwar-18/PulseWatch/actions/workflows/monitor.yml) passed on push. Confirm a run with the `schedule` event and a new check in monitor history.
- [x] Record the [72-second narrated walkthrough](demo/pulsewatch.mp4) with accelerated, simulated checks. It shows an HTTP 200, two HTTP 503s, one incident, recovery and the public page.
- [x] Document setup, architecture, features, limitations, screenshots and five Code0 reviews in the [README](../README.md).
- [x] Check tracked history for common credential patterns, confirm anonymous GitHub access and run the test suites from a clean clone. Node.js 22.19.0, npm 10.9.3 and Chrome passed 65 unit tests, four worker integration tests, three Vercel tests and one browser test.
- [ ] Submit the repository and demo link using the confirmed channel before the deadline. The email's submission field is a placeholder, so confirm the destination early.
- [ ] Practice explaining the request path, the worker, the incident threshold, the difference between unknown and down, the metric denominator, account isolation and one AI suggestion you corrected or verified.

## 12. Turn the prototype into a SaaS

1. **Interview five freelancers or agencies.** Ask about the last outage they missed, how they found it, what they told their client, which tools they already pay for and what they still do manually. Ask for a pilot with an endpoint they own.
2. **Run a small pilot.** Add verified target onboarding and verified alert recipients before opening registration. Test backups and restores, measure false alarms, monitoring gaps, notification delays and cost per monitor. Observe whether users keep monitors active.
3. **Test a paid feature.** One hypothesis is a client-ready incident report explaining what failed, when it recovered and which evidence supports it. Show a sample and ask for a paid pilot before building a full reporting suite.
4. **Expand based on evidence.** Prioritize client workspaces, JSON response assertions, SSL expiry, multiple locations, integrations or billing according to repeated customer requests. Keep a separate roadmap for ideas that have no committed user yet.
