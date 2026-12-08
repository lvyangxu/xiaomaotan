// Qoder hook → 小毛毯桌宠：把 Qoder 会话状态汇总后推到本机桌宠。
// 由 Qoder 在 hooks 里以 command 方式调用，stdin 是事件 JSON。
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

const ENDPOINT = 'http://127.0.0.1:47821/state'
const STATE_DIR = join(process.env.USERPROFILE || process.env.HOME || '.', '.dsh-pet')
const STATE_FILE = join(STATE_DIR, 'qoder-state.json')
const PRUNE_MS = 2 * 60 * 60 * 1000

function readStdin() {
  try {
    return readFileSync(0, 'utf8')
  } catch {
    return ''
  }
}

function loadState() {
  try {
    const raw = readFileSync(STATE_FILE, 'utf8')
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed === 'object' && parsed.sessions) return parsed
  } catch {
    // 首次运行或文件损坏都按空状态处理
  }
  return { sessions: {} }
}

function saveState(state) {
  try {
    mkdirSync(STATE_DIR, { recursive: true })
    writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), 'utf8')
  } catch {
    // 写盘失败不影响 Qoder 主流程
  }
}

function baseName(p) {
  if (typeof p !== 'string' || !p) return ''
  const parts = p.split(/[\\/]/).filter(Boolean)
  return parts.length ? parts[parts.length - 1] : ''
}

const payload = (() => {
  try {
    return JSON.parse(readStdin() || '{}')
  } catch {
    return {}
  }
})()

const event = payload.hook_event_name || ''
const sessionId = payload.session_id || payload.sessionId
if (!sessionId) process.exit(0)

const now = Date.now()
const state = loadState()
const previous = state.sessions[sessionId] || {
  sessionId,
  title: '',
  cwd: '',
  running: false,
  waiting: false,
  updatedAt: now,
}

const session = {
  ...previous,
  sessionId,
  cwd: payload.cwd || previous.cwd || '',
  title: previous.title || baseName(payload.cwd) || sessionId.slice(0, 8),
  updatedAt: now,
}

switch (event) {
  case 'SessionStart':
    session.running = false
    session.waiting = false
    break
  case 'UserPromptSubmit':
  case 'TaskCreated':
    session.running = true
    session.waiting = false
    break
  case 'PreToolUse':
  case 'PostToolUse':
    session.running = true
    break
  case 'Notification':
  case 'PermissionRequest':
    session.waiting = true
    break
  case 'PermissionDenied':
    session.waiting = false
    break
  case 'Stop':
  case 'StopFailure':
  case 'TaskCompleted':
    session.running = false
    session.waiting = false
    break
  case 'SessionEnd':
    delete state.sessions[sessionId]
    break
  default:
    break
}

if (event !== 'SessionEnd') state.sessions[sessionId] = session

// 清理长时间没有更新、且不在运行的会话
for (const [id, item] of Object.entries(state.sessions)) {
  if (!item.running && !item.waiting && now - (item.updatedAt || 0) > PRUNE_MS) {
    delete state.sessions[id]
  }
}

saveState(state)

const sessions = Object.values(state.sessions)
  .sort((a, b) => (Number(b.waiting) - Number(a.waiting))
    || (Number(b.running) - Number(a.running))
    || (b.updatedAt || 0) - (a.updatedAt || 0))
  .slice(0, 8)
  .map(item => ({
    sessionId: item.sessionId,
    title: item.title,
    cwd: item.cwd,
    running: Boolean(item.running),
    waiting: Boolean(item.waiting),
    updatedAt: item.updatedAt,
  }))

try {
  await fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ source: 'qoder', ts: now, sessions }),
    signal: AbortSignal.timeout(800),
  })
} catch {
  // 桌宠没开就算了，状态已经落盘
}

process.exit(0)
