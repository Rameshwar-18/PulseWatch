import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'

// # Native dialogs keep keyboard focus inside and support Escape to cancel
export function MonitorDialog({ action, monitor, target, label, busy, onClose, onSave, error }) {
  const dialog = useRef(null)
  const initialFocus = useRef(null)
  const [invalid, setInvalid] = useState('')
  const [name, setName] = useState(monitor?.name ?? target?.label ?? '')
  const [kind, setKind] = useState(monitor?.kind ?? 'website')
  const custom = monitor ? Boolean(monitor.url) : !target
  const archive = action === 'archive'
  const title = { add: 'Add monitor', edit: 'Edit monitor', archive: 'Archive monitor?' }[action]
  useEffect(() => {
    const element = dialog.current
    element.showModal()
    initialFocus.current.focus()
    return () => element.close()
  }, [])

  // # The target stays fixed when editing to preserve the meaning of its history
  function submit(event) {
    event.preventDefault()
    if (archive) return onSave()
    const form = new FormData(event.currentTarget)
    const name = form.get('name').trim()
    if (!name) {
      setInvalid('Enter a monitor name.')
      event.currentTarget.elements.name.focus()
      return
    }
    const fields = { name, intervalSec: custom ? 300 : Number(form.get('intervalSec')) }
    if (!monitor && target) fields.targetId = target.id
    if (!monitor && custom) {
      fields.kind = kind
      fields.url = form.get('url').trim()
    }
    onSave(fields)
  }

  return (
    <dialog
      ref={dialog}
      className="monitor-dialog"
      aria-labelledby="dialog-title"
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) onClose()
      }}
    >
      <div className="dialog-title">
        <h2 id="dialog-title">{title}</h2>
        <button className="icon-action" disabled={busy} onClick={onClose} aria-label="Close">
          <X size={20} />
        </button>
      </div>
      <form onSubmit={submit} aria-busy={busy}>
        {archive ? (
          <p>
            Archiving <strong>{monitor.name}</strong> stops its schedule and removes it from your
            list. Its history is kept. Adding this endpoint again starts a new history.
          </p>
        ) : (
          <>
            <div className="field">
              <label htmlFor="monitor-name">Monitor name</label>
              <input
                id="monitor-name"
                name="name"
                ref={initialFocus}
                required
                maxLength={80}
                value={name}
                placeholder="e.g. Checkout API"
                aria-invalid={Boolean(invalid)}
                onChange={(event) => {
                  setName(event.target.value)
                  setInvalid('')
                }}
              />
            </div>
            {custom && !monitor && (
              <fieldset>
                <legend>Monitor type</legend>
                <div>
                  {['website', 'api'].map((type) => (
                    <label key={type}>
                      <input
                        type="radio"
                        name="kind"
                        value={type}
                        checked={kind === type}
                        onChange={() => setKind(type)}
                      />
                      {type === 'website' ? 'Website' : 'API'}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            <div className="field">
              <label htmlFor="target">
                {custom ? (kind === 'api' ? 'API health URL' : 'Website URL') : 'Endpoint'}
              </label>
              {custom && !monitor ? (
                <input
                  id="target"
                  name="url"
                  inputMode="url"
                  required
                  maxLength={2048}
                  autoCapitalize="none"
                  autoComplete="off"
                  spellCheck={false}
                  aria-describedby="url-help"
                  placeholder={kind === 'api' ? 'https://api.example.com/health' : 'example.com'}
                />
              ) : (
                <input
                  id="target"
                  readOnly
                  value={monitor?.url ?? target?.label ?? label ?? 'Endpoint unavailable'}
                />
              )}
              <p className="hint" id="url-help">
                {monitor
                  ? 'Create a new monitor to change the destination.'
                  : custom
                    ? 'Use a public HTTPS address you control. Leave out passwords, API keys and query strings.'
                    : 'This endpoint is configured by PulseWatch.'}
              </p>
            </div>
            {custom ? (
              <p className="hint">Every 5 minutes · HTTPS GET · A 2xx response counts as up.</p>
            ) : (
              <fieldset>
                <legend>Check interval</legend>
                <div>
                  {[60, 300].map((seconds) => (
                    <label key={seconds}>
                      <input
                        type="radio"
                        name="intervalSec"
                        value={seconds}
                        defaultChecked={(monitor?.intervalSec ?? 300) === seconds}
                      />
                      {seconds === 60 ? '1 minute' : '5 minutes'}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
          </>
        )}
        {(invalid || error) && (
          <p className="error" role="alert">
            {invalid || error}
          </p>
        )}
        <div className="dialog-actions">
          <button
            ref={archive ? initialFocus : undefined}
            type="button"
            disabled={busy}
            onClick={onClose}
          >
            Cancel
          </button>
          <button className={archive ? 'primary danger' : 'primary'} disabled={busy}>
            {busy
              ? 'Saving…'
              : archive
                ? 'Archive monitor'
                : monitor
                  ? 'Save changes'
                  : 'Create monitor'}
          </button>
        </div>
      </form>
    </dialog>
  )
}
