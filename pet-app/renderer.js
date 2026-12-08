const ENDPOINT = 'http://127.0.0.1:47821'
const POLL_MS = 700

const bubble = document.getElementById('bubble')
const tasksEl = document.getElementById('tasks')
const mini = document.getElementById('mini')
const minimizeBtn = document.getElementById('minimize')
const layers = [
  document.querySelector('.sprite-a'),
  document.querySelector('.sprite-b'),
]

let collapsed = false

const STATE_FRAMES = {
  idle: ['assets/sprites/idle_0.png', 'assets/sprites/idle_1.png'],
  working: ['assets/sprites/working_0.png', 'assets/sprites/working_1.png'],
  waiting: ['assets/sprites/waiting.png', 'assets/sprites/waiting.png'],
  done: ['assets/sprites/done.png', 'assets/sprites/done.png'],
}

let sessions = []
let spriteState = ''
let taskSignature = ''
let bubbleTimer = null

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

function setSpriteState(state) {
  if (state === spriteState) return
  spriteState = state
  document.body.dataset.state = state
  const frames = STATE_FRAMES[state] || STATE_FRAMES.idle
  layers.forEach((img, index) => {
    img.src = frames[index]
  })
}

function showBubble(text, sticky) {
  if (!text) {
    bubble.classList.remove('show')
    return
  }
  bubble.textContent = text
  bubble.classList.add('show')
  if (!sticky) {
    clearTimeout(bubbleTimer)
    bubbleTimer = setTimeout(() => bubble.classList.remove('show'), 4000)
  }
}

function bubbleText(list) {
  const waiting = list.filter(item => item.waiting).length
  const running = list.filter(item => item.running && !item.waiting).length
  if (waiting > 0) return `${waiting} 个任务在等你确认`
  if (running > 0) return `${running} 个任务进行中`
  return ''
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

    const title = document.createElement('span')
    title.className = 'title'
    title.textContent = labelOf(session)

    const dot = document.createElement('span')
    dot.className = 'dot'

    row.append(title, dot)
    row.addEventListener('click', () => focusSession(session.sessionId))
    tasksEl.appendChild(row)
  })
}

function applyCollapsed(next) {
  if (next === collapsed) return
  collapsed = next
  document.body.classList.toggle('collapsed', next)
}

async function postCollapsed(next) {
  applyCollapsed(next)
  try {
    await fetch(`${ENDPOINT}/collapse`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ collapsed: next }),
    })
  } catch {
    // ignore
  }
}

minimizeBtn.addEventListener('click', event => {
  event.stopPropagation()
  postCollapsed(true)
})

mini.addEventListener('click', event => {
  event.stopPropagation()
  postCollapsed(false)
})

function render(data) {
  if (typeof data.collapsed === 'boolean') applyCollapsed(data.collapsed)
  const all = Array.isArray(data.sessions) ? data.sessions : []
  sessions = all.filter(item => item.running || item.waiting)
  setSpriteState(aggregateState(sessions))
  showBubble(bubbleText(sessions), sessions.some(item => item.waiting))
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

poll()
