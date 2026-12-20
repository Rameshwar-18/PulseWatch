# Deploy PulseWatch

## Vercel

### Import the project

1. Import the GitHub repository from the repository root (`./`) using **Vercel Services**. If the import screen is already open, refresh the multi-service configuration after pushing [vercel.json](../vercel.json). Let Vercel use the Vite and Express service defaults. Use Node.js 22.19 or newer.
2. Set the following **Production** environment variables in Vercel. Keep the values out of Git, client code and build logs. Use separate credentials and data if you enable previews.
3. In Atlas, allow the deployment's outbound IP addresses and give the database user read/write access to `pulsewatch`. Your laptop's access list entry only covers your own connection. Confirm you have a suitable egress configuration before deploying. Avoid opening the database to all IPs.
4. Deploy. Redeploy after editing environment variables. The [Express service](../server/index.js) sets production and proxy handling internally. It reuses one connection pool per warm instance.

| Variable | Value |
| --- | --- |
| `MONGODB_URI` | Atlas connection string for a replica set with transactions |
| `SESSION_SECRET` | A fresh random key, at least 32 characters |
| `CRON_SECRET` | Optional for GitHub Actions. Other schedulers use a separate random secret of at least 32 characters. |
| `MAIL_MODE` | Optional. Defaults to `preview`. For SMTP use the settings in the standalone table below. |
| `PROBE_TARGETS` | Optional JSON array of approved targets. When omitted, the API uses the project's own health and readiness URLs from [VERCEL_PROJECT_PRODUCTION_URL](https://vercel.com/docs/environment-variables/system-environment-variables). Enable Vercel system variables or supply an explicit catalog. |

Run this twice locally to generate two independent keys. Save each value directly in the corresponding secret field.

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

### Routing and local testing

The first public rule sends `/api/*` to `server`, preserving the prefix. The `client` service serves Vite assets and falls back to `index.html` for React links such as `/dashboard` and `/status/example`. The browser calls `/api/v1` on the same origin. No server-side component calls the other service, so no [private service binding](https://vercel.com/docs/services/bindings) is needed. The monitoring targets check publicly reachable URLs.

Run `npx vercel dev --local` from the repository root to test [Vercel Services](https://vercel.com/docs/services) without linking a project. Use the local URL printed by the CLI. Check `/dashboard`, `/api/v1/health` and an unknown path such as `/api/v1/missing`. The first should load the React site, the second should return API health JSON and the last should return a JSON 404. For the standalone development workflow with a separate continuous worker, use `npm run dev`.

### Schedule checks

The [production workflow](../.github/workflows/monitor.yml) is scheduled every five minutes on the default branch. Each job requests a short-lived GitHub OIDC token and sends it to the Vercel API. It needs no deployment credentials or database access. [The API](../server/src/monitoring/githubSchedule.js) validates GitHub's signature, issuer, expiration, audience, repository and owner IDs, branch, workflow and event. This trust is limited to this production deployment. Forks need their own trust configuration or a separate scheduler.

Check **Actions → PulseWatch monitoring** for recent runs. GitHub [can delay or drop runs](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule) and disables public schedules after 60 days of repository inactivity. Use **Run workflow** on main to check due monitors. The database prevents duplicate claims. A faster check interval needs a scheduler or worker running at least that often.

For a separate scheduler, configure the following request every five minutes. Store the bearer token in the scheduler's secret settings and keep it out of URLs.

```http
POST /api/v1/jobs/tick HTTP/1.1
Host: your-project.vercel.app
Authorization: Bearer <CRON_SECRET>
```

No request body is required. A successful response includes `checks` and `mailProcessed`. Zero checks means no sample was saved on that call. The endpoint returns 401 for invalid authorization and 404 when the secret is missing, too short or identical to the session key. No schedule is enabled automatically. Verify [Vercel schedule limits](https://vercel.com/docs/schedules) before choosing a scheduling service.

Each call handles up to ten due checks and one queued email. Overlapping requests use MongoDB leases. For heavier workloads, use the standalone worker with the same database and an explicit matching target catalog on both hosts, and omit `CRON_SECRET`. The local development worker cannot process a different production catalog.

### Verify the deployment

Run `npm run test:vercel` for a local test with disposable MongoDB. After deployment, run `npm run verify:live -- https://your-project.vercel.app` with the real domain. Add a custom monitor, close the tab and confirm two distinct scheduled results appear. If the API returns 503, check environment variables and Atlas access. If checks stay pending, inspect the scheduler's HTTP status and the function logs.

## Standalone hosting

The application uses one public HTTPS origin. Express serves the built React client, browser routes and `/api/v1`. A separate Node worker runs scheduled probes and delivers queued alerts. Use a host with two long-running processes. A static site alone cannot run the worker.

## 1. Build a release

Use the repository root as the working directory for both processes. Use Node.js 22.19 or newer and npm 10 or newer. Build once for the target operating system, keeping the workspace layout, runtime dependencies and `client/dist` together.

```sh
npm ci --include=dev
npm run lint
npm run format:check
npm test
npm run test:worker
npx playwright install chromium
npm run test:e2e
```

The last command builds the client and tests the result in a browser. The test runner needs Chromium's operating system dependencies and a MongoDB binary. Run tests in a separate build environment if the host cannot start disposable databases. The production build command on that host is `npm ci --include=dev && npm run build`. Keep the same revision for web and worker.

## 2. Set runtime variables

Use the host's runtime secret settings. Keep values out of source control and Vite variables. Use the same configuration for both processes, except for an assigned web port. [server/.env.example](../server/.env.example) describes local defaults.

| Setting | Deployment value |
| --- | --- |
| `NODE_ENV` | `production` for both processes. The local health targets are then disabled. |
| `PORT` | The port assigned to Express by the host. Defaults to 4000. |
| `MONGODB_URI` | A replica set or sharded cluster. The app selects the `pulsewatch` database. Allow the outgoing addresses of both processes in Atlas. |
| `SESSION_SECRET` | A random secret of at least 32 characters. Keep it stable across redeployments. |
| `TRUST_PROXY` | Set to `1` only behind a single trusted HTTPS reverse proxy that replaces forwarded headers. Block direct public access to the internal HTTP port. |
| `PROBE_TARGETS` | JSON array of 1–50 approved HTTPS endpoints with unique, stable IDs. Keep secrets out of labels. |
| `MAIL_MODE` | Start with `preview`. Set `smtp` on both processes to enable real delivery. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | Required for SMTP, with port 587 as the default. Use 465 for implicit TLS. |

Replace the example URL with an endpoint you own or have permission to monitor. Reusing an ID for a different endpoint would mix their histories.

```json
[{"id":"checkout","label":"Checkout API","url":"https://example.com/health"}]
```

Run `npm run deploy:check` with runtime settings and the built client available. It checks configuration and the presence of the client entry file without connecting to MongoDB or sending requests. A pass cannot confirm network access, proxy behavior, credentials or email delivery.

## 3. Start and verify

| Process | Start command | What to check |
| --- | --- | --- |
| Web | `npm start` | Route HTTPS traffic to Express. `GET /api/v1/health` reports process liveness. `GET /api/v1/health/ready` must return 200 with a connected database. |
| Worker | `npm run worker` | Start one continuously running instance. Check the approved target count in the startup log. There is no public worker port. |

### Check the deployed URL

From a separate machine, run the following command with the final HTTPS origin. Omit paths, credentials and query parameters. The check rejects redirects, so use the canonical hostname.

```sh
npm run verify:live -- https://your-host.example
```

The [release check](../server/scripts/verify-release.js) makes read-only requests without a session. It loads the dashboard and its JavaScript and stylesheet, checks API liveness and database readiness, and expects the private monitors endpoint to reject a signed-out visitor with HTTP 401. A missing bundle, unexpected HTML fallback, cacheable API response or disconnected database fails the command. It does not create an account or exercise the worker.

### Confirm sign-in and scheduling

1. Open `/register` over HTTPS. Sign in and refresh the dashboard to confirm the session persists. If you see `HTTPS_REQUIRED`, check proxy forwarding and access restrictions.
2. Add an approved monitor, close the tab, wait two intervals and reopen it. Check that the timestamps advanced. API readiness alone cannot confirm worker activity. Monitor the worker process separately and alert on stale results.
3. Publish a test page with a safe label. Open its link in a signed-out window, then unpublish it and refresh. Use a dedicated test inbox to verify SMTP before relying on delivered alerts.
4. If a release fails, stop the new worker, restore the previous tested web and worker revision with compatible settings, and repeat the checks. Review database compatibility before rolling back any schema change.

## Pilot limits

Registration is open wherever the application is reachable. Signed-in users can select any approved target. Restrict access to a trusted pilot audience and choose the catalog accordingly. This version runs probes from one location and measures completed check success. Missed checks do not count toward that percentage. An external monitor is needed to detect a failure of PulseWatch itself.
