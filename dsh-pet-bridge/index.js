/**
 * Host half of the xiaomaotan pet bridge.
 *
 * Listens to the session list and session events of the running Harness, folds
 * them into a small snapshot, and POSTs it to the desktop pet's local server.
 * The pet is optional: while it is not running the POSTs simply fail.
 */
const DEFAULT_ENDPOINT = 'http://127.0.0.1:47821'
const HEARTBEAT_MS = 5000
const PRUNE_MS = 30 * 60 * 1000
const MAX_SESSIONS = 8

const TERMINAL_TIMEOUT_MS = 1500

export const name = 'xiaomaotan-pet-bridge'
export const inject = ['sessionController', 'sessions', 'sessionTitle']

export function apply(ctx, config = {}) {
  const endpoint = String(config.endpoint || DEFAULT_ENDPOINT).replace(/\/+$/, '')
  const sessions = new Map()
  let flushTimer = null
  let lastPayload = ''

  const idOf = session => session?.id ?? session?.sessionId

  function scheduleFlush(delay = 120) {
    if (flushTimer !== null) return
    flushTimer = setTimeout(() => {
      flushTimer = null
      flush()
    }, delay)
  }

  function flush() {
    const now = Date.now()
    const snapshot = [...sessions.values()]
      .filter(item => item.running || item.waiting || now - item.updatedAt < PRUNE_MS)
      .filter(item => item.running || item.waiting || !item.blank)
      .sort((a, b) => (Number(b.waiting) - Number(a.waiting))
        || (Number(b.running) - Number(a.running))
        || b.updatedAt - a.updatedAt)
      .slice(0, MAX_SESSIONS)
      .map(item => ({
        sessionId: item.sessionId,
        title: item.title,
        cwd: item.cwd,
        running: item.running,
        waiting: item.waiting,
        updatedAt: item.updatedAt,
      }))
    const body = JSON.stringify({ source: 'dsh', plugin: 'xiaomaotan-pet-bridge', ts: now, sessions: snapshot })
    if (body === lastPayload) return
    lastPayload = body
    fetch(`${endpoint}/state`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
      signal: AbortSignal.timeout(TERMINAL_TIMEOUT_MS),
    }).catch(() => {})
  }

  function titleOf(summary) {
    const projected = summary?.projections?.values?.title
    if (typeof projected === 'string' && projected) return projected
    try {
      const session = ctx.sessions.get(summary.sessionId)
      if (session) {
        const snapshot = ctx.sessionTitle.get(session)
        if (snapshot && typeof snapshot.title === 'string') return snapshot.title
      }
    } catch {
      // Title is best effort; the pet falls back to the working directory.
    }
    return ''
  }

  function upsert(summary) {
    const id = summary?.sessionId
    if (!id) return undefined
    const previous = sessions.get(id)
    const next = {
      sessionId: id,
      running: summary.running === true,
      waiting: previous?.waiting === true,
      blank: summary.blank === true,
      origin: summary.origin,
      title: titleOf(summary) || previous?.title || '',
      cwd: summary.cwd || previous?.cwd || '',
      updatedAt: summary.updatedAt || Date.now(),
    }
    sessions.set(id, next)
    return next
  }

  async function seed() {
    try {
      const value = await ctx.sessionController.list({}, AbortSignal.timeout(3000))
      for (const summary of value?.items || []) upsert(summary)
      scheduleFlush(0)
    } catch (error) {
      console.warn('[xiaomaotan-pet] seed failed', error)
    }
  }

  ctx.on('api-session/added', summary => {
    upsert(summary)
    scheduleFlush()
  })

  ctx.on('api-session/status', (sessionId, running) => {
    const current = sessions.get(sessionId)
    if (!current) {
      sessions.set(sessionId, {
        sessionId,
        running: running === true,
        waiting: false,
        title: '',
        cwd: '',
        updatedAt: Date.now(),
      })
    } else {
      current.running = running === true
      if (current.running) current.waiting = false
      current.updatedAt = Date.now()
    }
    scheduleFlush()
  })

  ctx.on('api-session/removed', sessionId => {
    if (sessions.delete(sessionId)) scheduleFlush()
  })

  ctx.on('session/event', (session, event) => {
    const id = idOf(session)
    if (!id || !event) return
    const current = sessions.get(id) || {
      sessionId: id,
      running: false,
      waiting: false,
      title: '',
      cwd: '',
      updatedAt: Date.now(),
    }
    switch (event.type) {
      case 'turn/start':
        current.running = true
        current.waiting = false
        break
      case 'turn/end':
        current.running = false
        break
      case 'approval/asked':
        current.waiting = true
        break
      case 'approval/decided':
        current.waiting = false
        break
      case 'session/title': {
        const title = event.data?.title ?? event.title
        if (typeof title === 'string' && title) current.title = title
        break
      }
      default:
        return
    }
    current.updatedAt = Date.now()
    sessions.set(id, current)
    scheduleFlush()
  })

  ctx.effect(() => {
    const heartbeat = setInterval(flush, HEARTBEAT_MS)
    const refresh = setInterval(seed, 30000)
    seed()
    flush()
    return () => {
      clearInterval(heartbeat)
      clearInterval(refresh)
      if (flushTimer !== null) clearTimeout(flushTimer)
      flushTimer = null
    }
  })
}
