import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Activity,
  Archive,
  ArrowRight,
  CalendarDays,
  ChartNoAxesCombined,
  Check,
  Clock3,
  Database,
  Globe2,
  Info,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  X,
} from 'lucide-react'
import { useMonitors } from './useMonitors.js'
import { MonitorDialog } from './MonitorDialog.jsx'
import { Overview } from './Overview.jsx'
import './monitors.css'

const fullDate = new Intl.DateTimeFormat(undefined, {
  weekday: 'long',
  month: 'long',
  day: 'numeric',
  year: 'numeric',
})
const checkTime = new Intl.DateTimeFormat(undefined, { timeStyle: 'medium' })

// # Both pages read the same API and share the monitor actions
export function MonitorsPage({ overview = false, onUser }) {
  const model = useMonitors(onUser)
  // # Keep filters above the temporary loading view. Refreshing the data
  // unmounts the table and its dialog, but should preserve the user's search.
  const [filters, setFilters] = useState({ filter: 'All', search: '' })
  const title = overview ? 'Dashboard' : 'Monitors'
  return (
    <main className="monitors">
      <title>{title + ' · PulseWatch'}</title>
      {model.data ? (
        <MonitorWorkspace
          model={model}
          overview={overview}
          title={title}
          filters={filters}
          setFilters={setFilters}
        />
      ) : (
        <>
          <h1>{title}</h1>
          {model.problem ? (
            <div className="list-message">
              <p role="alert">{model.problem}</p>
              <button onClick={model.reload}>
                <RefreshCw size={16} /> Try again
              </button>
            </div>
          ) : (
            <p className="list-message" role="status">
              Loading monitors…
            </p>
          )}
        </>
      )}
    </main>
  )
}

function MonitorWorkspace({ model, overview, title, filters, setFilters }) {
  const {
    data: { targets, monitors },
    save,
    busy,
    feedback,
    setFeedback,
    reload,
  } = model
  const { filter, search } = filters
  const [dialog, setDialog] = useState(null)
  const labels = new Map(targets.map(({ id, label }) => [id, label]))
  const available = targets.filter((target) => !monitors.some((m) => m.targetId === target.id))
  const enabled = monitors.filter((m) => m.enabled).length
  const counts = { All: monitors.length, Enabled: enabled, Paused: monitors.length - enabled }
  const query = search.trim().toLowerCase()
  const rows = overview
    ? monitors.slice(0, 5)
    : monitors.filter((m) => {
        const matches = filter === 'All' || (filter === 'Enabled') === m.enabled
        return (
          matches && [m.name, m.url, labels.get(m.targetId)].join(' ').toLowerCase().includes(query)
        )
      })

  function changeFilters(nextFilter, nextSearch) {
    setFeedback(null)
    setFilters({ filter: nextFilter, search: nextSearch })
  }

  function show(action, monitor, target) {
    setFeedback(null)
    setDialog(action ? { action, monitor, target } : null)
  }

  async function submit(fields) {
    const messages = {
      add: 'Monitor created.',
      edit: 'Changes saved.',
      archive: 'Monitor archived.',
    }
    if (await save(dialog.monitor, fields, messages[dialog.action])) {
      if (dialog.action === 'add') {
        setFilters({ filter: 'All', search: '' })
      }
      setDialog(null)
    }
  }

  function toggle(monitor) {
    const message = monitor.enabled ? 'Monitor paused.' : 'Monitor resumed.'
    return save(monitor, { enabled: !monitor.enabled }, message)
  }

  return (
    <>
      <div className="monitor-heading">
        <div>
          <h1>{title}</h1>
          {overview ? (
            <p>
              <CalendarDays size={15} />
              {fullDate.format(new Date())}
            </p>
          ) : (
            <p>Manage your endpoints and check intervals.</p>
          )}
        </div>
        <div className="heading-actions">
          <button
            className="icon-action refresh"
            title="Refresh"
            aria-label={overview ? 'Refresh dashboard' : 'Refresh monitors'}
            disabled={busy}
            onClick={() => {
              setFeedback(null)
              reload()
            }}
          >
            <RefreshCw size={17} />
          </button>
          <button className="primary" disabled={busy} onClick={() => show('add')}>
            <Plus size={18} />
            Add monitor
          </button>
        </div>
      </div>

      {overview && <Overview counts={counts} />}
      {!dialog && feedback && (
        <div
          role={feedback.error ? 'alert' : 'status'}
          className={'monitor-feedback' + (feedback.error ? ' failed' : '')}
        >
          {feedback.error ? <Info size={17} /> : <Check size={17} />}
          {feedback.message}
          <button aria-label="Dismiss" onClick={() => setFeedback(null)}>
            <X size={16} />
          </button>
        </div>
      )}

      {monitors.length === 0 ? (
        <EndpointList available={available} show={show} />
      ) : (
        <section className="monitor-panel">
          {overview ? (
            <div className="panel-heading">
              <h2>{monitors.length > 5 ? 'Recent monitors' : 'Your monitors'}</h2>
              <Link to="/monitors">
                View all <ArrowRight size={16} />
              </Link>
            </div>
          ) : (
            <div className="monitor-tools">
              <div role="group" aria-label="Filter monitors">
                {Object.entries(counts).map(([name, count]) => (
                  <button
                    key={name}
                    aria-pressed={filter === name}
                    onClick={() => changeFilters(name, search)}
                  >
                    {name} <span>{count}</span>
                  </button>
                ))}
              </div>
              <div className="input-wrap">
                <Search size={17} />
                <input
                  aria-label="Search monitors"
                  type="search"
                  value={search}
                  placeholder="Search monitors"
                  onChange={(event) => changeFilters(filter, event.target.value)}
                />
              </div>
            </div>
          )}
          {rows.length ? (
            <table className="monitor-table" aria-label="Your monitors">
              <thead>
                <tr>
                  <th>Monitor</th>
                  <th>Status</th>
                  <th>Interval</th>
                  <th className="created">Last check</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((monitor) => (
                  <MonitorRow
                    key={monitor.id}
                    monitor={monitor}
                    label={monitor.url ?? labels.get(monitor.targetId)}
                    busy={busy}
                    show={show}
                    toggle={toggle}
                  />
                ))}
              </tbody>
            </table>
          ) : (
            <div className="list-message">
              <p>No monitors match these filters.</p>
              <button onClick={() => changeFilters('All', '')}>Clear filters</button>
            </div>
          )}
        </section>
      )}
      {model.refreshFailed ? (
        <p role="alert" className="schedule-note">
          <Info size={15} />
          Unable to refresh. Showing the last saved results.
        </p>
      ) : monitors.some((m) => ['stale', 'unknown'].includes(m.status)) ? (
        <p className="schedule-note">
          <Info size={15} />
          Some checks are overdue or unavailable. Check the worker and endpoint settings.
        </p>
      ) : (
        monitors.some((m) => m.status === 'pending') && (
          <p className="schedule-note">
            <Info size={15} />
            Waiting for the first result. This list refreshes every 15 seconds.
          </p>
        )
      )}
      {dialog && (
        <MonitorDialog
          {...dialog}
          label={labels.get(dialog.monitor?.targetId)}
          busy={busy}
          error={feedback?.message}
          onSave={submit}
          onClose={() => show(null)}
        />
      )}
    </>
  )
}

// # Only local development endpoints have known types. Other approved endpoints use a globe.
function EndpointIcon({ id }) {
  const Icon = id === 'local-api' ? Activity : id === 'local-database' ? Database : Globe2
  return (
    <span className={'endpoint-icon' + (id === 'local-database' ? ' storage' : '')}>
      <Icon size={20} />
    </span>
  )
}

// # Start with real endpoint choices even when this account has no monitor history
function EndpointList({ available, show }) {
  if (!available.length)
    return (
      <section className="monitor-panel list-message">
        <h2>No endpoints configured</h2>
        <p>Choose Add monitor to check your website or API.</p>
      </section>
    )
  return (
    <section className="monitor-panel">
      <div className="panel-heading">
        <div>
          <h2>Available endpoints</h2>
          <p>Use Add monitor for your own URL, or try a built-in endpoint below.</p>
        </div>
      </div>
      <ul className="endpoints">
        {available.map((target) => (
          <li key={target.id}>
            <EndpointIcon id={target.id} />
            <strong>{target.label}</strong>
            <button
              onClick={() => show('add', null, target)}
              aria-label={'Monitor ' + target.label}
            >
              <Plus size={16} />
              Monitor
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

// # Response times end when headers arrive. Timeouts and DNS failures have no HTTP status.
function CheckSummary({ check }) {
  if (!check) return <span className="check-summary">No results yet</span>
  const at = new Date(check.checkedAt)
  const when =
    at.toDateString() === new Date().toDateString() ? checkTime.format(at) : at.toLocaleDateString()
  return (
    <span className="check-summary">
      <span>
        {check.httpStatus ? 'HTTP ' + check.httpStatus : check.errorCode}
        {check.latencyMs != null && ' · ' + check.latencyMs + ' ms'}
      </span>
      <time dateTime={check.checkedAt} title={at.toLocaleString()}>
        {when}
      </time>
    </span>
  )
}

// # Render only saved data. Pausing a monitor does not indicate an outage.
function MonitorRow({ monitor, label, busy, show, toggle }) {
  const { name, enabled, intervalSec, status, lastCheck, targetId } = monitor
  const action = enabled ? 'Pause' : 'Resume'
  const ToggleIcon = enabled ? Pause : Play
  return (
    <tr>
      <th scope="row">
        <div className="monitor-name">
          <EndpointIcon id={targetId} />
          <div>
            <Link
              className="analytics-link"
              to={'/monitors/' + monitor.id}
              aria-label={'View analytics for ' + name}
            >
              <strong>{name}</strong> <ChartNoAxesCombined size={16} aria-hidden="true" />
            </Link>
            {monitor.url ? (
              <p className="monitor-url" title={monitor.url}>
                {monitor.kind === 'api' ? 'API' : 'Website'} · {monitor.url}
              </p>
            ) : (
              name !== label && <p>{label ?? 'Endpoint unavailable'}</p>
            )}
            <p>24h success · {monitor.success24h == null ? 'No data' : monitor.success24h + '%'}</p>
            <CheckSummary check={lastCheck} />
          </div>
        </div>
      </th>
      <td>
        <span className={`monitor-status ${status}`}>{status}</span>
      </td>
      <td>
        <span className="interval">
          <Clock3 size={15} />
          {intervalSec === 60 ? '1 min' : '5 min'}
        </span>
      </td>
      <td className="created">
        <CheckSummary check={lastCheck} />
      </td>
      <td>
        <div className="monitor-actions">
          <button
            className="icon-action"
            title={action + ' monitor'}
            disabled={busy || (!enabled && !label)}
            onClick={() => toggle(monitor)}
            aria-label={action + ' ' + name}
          >
            <ToggleIcon size={16} />
          </button>
          <button
            className="icon-action"
            disabled={busy}
            title="Edit monitor"
            aria-label={'Edit ' + name}
            onClick={() => show('edit', monitor)}
          >
            <Pencil size={16} />
          </button>
          <button
            className="icon-action archive"
            disabled={busy}
            title="Archive monitor"
            aria-label={'Archive ' + name}
            onClick={() => show('archive', monitor)}
          >
            <Archive size={16} />
          </button>
        </div>
      </td>
    </tr>
  )
}
