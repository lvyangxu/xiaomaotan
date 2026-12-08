const ENDPOINT = 'http://127.0.0.1:47821'
const POLL_MS = 700
const FRAME_MS = 150

const sprite = document.getElementById('sprite')
const tasksEl = document.getElementById('tasks')
const minimizeBtn = document.getElementById('minimize')

// 每个状态一组帧，按「去-回」ping-pong 播放，切换时不闪
const STATE_FRAMES = {
  idle: ['assets/sprites/idle_0.png', 'assets/sprites/idle_1.png', 'assets/sprites/idle_2.png', 'assets/sprites/idle_3.png'],
  working: ['assets/sprites/working_0.png', 'assets/sprites/working_1.png', 'assets/sprites/working_2.png', 'assets/sprites/working_3.png'],
  waiting: ['assets/sprites/waiting.png'],
  done: ['assets/sprites/done.png'],
}

let sessions = []
let spriteState = ''
let frameIndex = 0
let frameTimer = null
let taskSignature = ''

function baseName(p) {
  if (typeof p !== 'string' || !p) return ''
  const parts = p.split(/[\\/]/).filter(Boolean)
  return parts.length ? parts[parts.length - 1] : ''
}

function labelOf(session) {
  if (session.title && String(session.title).trim()) return String(session.title).trim()
  const dir = baseName(session.cwd)
  if (dir) return dir
  return String(session.sessionId || '').slice(0, 8)
}

function aggregateState(list) {
  if (list.some(item => item.waiting)) return 'waiting'
  if (list.some(item => item.running)) return 'working'
  return 'idle'
}

function sequence(length) {
  if (length <= 1) return [0]
  // 0,1,...,n-1,n-2,...,1 —— 来回摆动
  const forward = Array.from({ length }, (_, index) => index)
  const backward = forward.slice(1, -1).reverse()
  return forward.concat(backward)
}

let framePlan = [0]

function setSpriteState(state) {
  if (state === spriteState) return
  spriteState = state
  const frames = STATE_FRAMES[state] || STATE_FRAMES.idle
  framePlan = sequence(frames.length)
  frameIndex = 0
  sprite.src = frames[0]
  if (frameTimer) clearInterval(frameTimer)
  if (frames.length > 1) {
    frameTimer = setInterval(() => {
      frameIndex = (frameIndex + 1) % framePlan.length
      sprite.src = frames[framePlan[frameIndex]]
    }, FRAME_MS)
  } else {
    frameTimer = null
  }
}

function renderTasks(list) {
  const ordered = [...list].sort((a, b) => Number(b.waiting) - Number(a.waiting)
    || Number(b.running) - Number(a.running)
    || (b.updatedAt || 0) - (a.updatedAt || 0))
  const visible = ordered.slice(0, 4)
  const signature = JSON.stringify(visible.map(item => [item.sessionId, item.waiting, item.running, labelOf(item)]))
  if (signature === taskSignature) return
  taskSignature = signature

  tasksEl.textContent = ''
  if (visible.length === 0) {
    const empty = document.createElement('div')
    empty.className = 'empty'
    empty.textContent = '暂无进行中的任务'
    tasksEl.appendChild(empty)
    return
  }

  visible.forEach(session => {
    const row = document.createElement('div')
    row.className = 'task' + (session.waiting ? ' waiting' : '')
    row.dataset.sessionId = session.sessionId
    row.title = `${labelOf(session)}\n${session.cwd || ''}`

    const badge = document.createElement('span')
    badge.className = 'src src-' + (session.source === 'qoder' ? 'qoder' : 'dsh')
    badge.textContent = session.source === 'qoder' ? 'Q' : 'D'

    const title = document.createElement('span')
    title.className = 'title'
    title.textContent = labelOf(session)

    const dot = document.createElement('span')
    dot.className = 'dot'

    row.append(badge, title, dot)
    if (session.source === 'qoder') {
      row.title = `${labelOf(session)}\n${session.cwd || ''}\nQoder 任务暂不支持点击跳转`
    } else {
      row.addEventListener('click', () => focusSession(session.sessionId))
    }
    tasksEl.appendChild(row)
  })
}

function render(data) {
  const all = Array.isArray(data.sessions) ? data.sessions : []
  sessions = all.filter(item => item.running || item.waiting)
  setSpriteState(aggregateState(sessions))
  renderTasks(sessions)
}

async function poll() {
  try {
    const response = await fetch(`${ENDPOINT}/state`, { cache: 'no-store' })
    if (response.ok) render(await response.json())
  } catch {
    // ignore: the bridge plugin may not be loaded yet
  }
  setTimeout(poll, POLL_MS)
}

async function focusSession(sessionId) {
  if (!sessionId) return
  try {
    await fetch(`${ENDPOINT}/focus`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionId }),
    })
  } catch {
    // ignore
  }
}

minimizeBtn.addEventListener('click', event => {
  event.stopPropagation()
  fetch(`${ENDPOINT}/collapse`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ collapsed: true }),
  }).catch(() => {})
})

poll()
