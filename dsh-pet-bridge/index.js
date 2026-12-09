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
// 气泡只保留最近一段输出：够铺满几行，又不至于让 /state 越滚越大
const STREAM_TEXT_MAX = 1600
const STREAM_TEXT_TAIL = 600
const STREAM_FLUSH_MS = 350

function baseName(p) {
  if (typeof p !== 'string' || !p) return ''
  const parts = p.split(/[\\/]/).filter(Boolean)
  return parts.length ? parts[parts.length - 1] : ''
}

function textOf(message) {
  const blocks = message?.content
  if (!Array.isArray(blocks)) return ''
  return blocks
    .filter(block => block && block.type === 'text' && typeof block.text === 'string')
    .map(block => block.text)
    .join('\n')
    .trim()
}

export const name = 'xiaomaotan-pet-bridge'
export const inject = ['sessionController', 'sessions', 'sessionTitle']

export function apply(ctx, config = {}) {
  const endpoint = String(config.endpoint || DEFAULT_ENDPOINT).replace(/\/+$/, '')
  const sessions = new Map()
  let flushTimer = null
  let lastPayload = ''

  const idOf = session => session?.id ?? session?.sessionId

  // sessionId -> 工作区标题，10 秒刷新一次。工作区可能被用户改名，
  // 所以优先用注册表里的标题，取不到再退回目录名。
  let workspaceCache = { at: 0, map: new Map() }

  function workspaceOf(sessionId, cwd) {
    if (Date.now() - workspaceCache.at > 10000) {
      const map = new Map()
      try {
        const registry = typeof ctx.get === 'function' ? ctx.get('workspaceRegistry') : undefined
        for (const workspace of registry?.list?.() || []) {
          for (const id of workspace.sessionIds || []) map.set(String(id), workspace.title || '')
        }
      } catch {
        // 工作区服务可能没挂载，目录名兜底即可
      }
      workspaceCache = { at: Date.now(), map }
    }
    const title = workspaceCache.map.get(String(sessionId))
    return title || baseName(cwd)
  }

  function ensure(sessionId) {
    let current = sessions.get(sessionId)
    if (current) return current
    current = {
      sessionId,
      running: false,
      waiting: false,
      blank: false,
      title: '',
      cwd: '',
      text: '',
      streaming: false,
      freshStep: false,
      textAt: 0,
      updatedAt: Date.now(),
    }
    sessions.set(sessionId, current)
    return current
  }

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
      .map(item => {
        const view = {
          sessionId: item.sessionId,
          workspace: workspaceOf(item.sessionId, item.cwd),
          title: item.title,
          cwd: item.cwd,
          running: item.running,
          waiting: item.waiting,
          updatedAt: item.updatedAt,
        }
        if (item.text) {
          view.text = item.text.slice(-STREAM_TEXT_TAIL)
          view.streaming = item.streaming === true
          view.textAt = item.textAt || item.updatedAt
        }
        return view
      })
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
      text: previous?.text || '',
      streaming: previous?.streaming === true,
      freshStep: previous?.freshStep === true,
      textAt: previous?.textAt || 0,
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
    const current = ensure(sessionId)
    current.running = running === true
    if (current.running) current.waiting = false
    current.updatedAt = Date.now()
    scheduleFlush()
  })

  ctx.on('api-session/removed', sessionId => {
    if (sessions.delete(sessionId)) scheduleFlush()
  })

  ctx.on('session/event', (session, event) => {
    const id = idOf(session)
    if (!id || !event) return
    const current = ensure(id)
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
      case 'assistant/message': {
        // 流式帧可能因为插件晚于请求挂载而丢掉，提交后的完整文本兜底
        const text = textOf(event.data?.message)
        if (text) {
          current.text = text.slice(-STREAM_TEXT_MAX)
          current.streaming = false
          current.freshStep = false
          current.textAt = Date.now()
        }
        break
      }
      default:
        return
    }
    current.updatedAt = Date.now()
    sessions.set(id, current)
    scheduleFlush()
  })

  // 旁听助手输出：只取正文 text-delta，推理过程和工具参数不显示。
  // 每个 step 的第一段正文替换上一段，中间的工具执行期继续显示上一段，
  // 避免气泡在 step 切换的几秒里消失、把窗口高度来回拽。
  ctx.on('agent/assistant-stream', payload => {
    const id = payload?.agent?.id
    const frame = payload?.frame
    if (!id || !frame) return
    const current = ensure(id)
    if (frame.type === 'start') {
      current.freshStep = true
      current.running = true
    } else if (frame.type === 'chunk') {
      const chunk = frame.chunk
      if (chunk?.type !== 'text-delta' || typeof chunk.text !== 'string' || !chunk.text) return
      const next = current.freshStep ? chunk.text : current.text + chunk.text
      current.text = next.slice(-STREAM_TEXT_MAX)
      current.streaming = true
      current.freshStep = false
      current.running = true
      current.textAt = Date.now()
    } else if (frame.type === 'end') {
      current.streaming = false
      current.textAt = Date.now()
    } else {
      return
    }
    current.updatedAt = Date.now()
    scheduleFlush(STREAM_FLUSH_MS)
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
