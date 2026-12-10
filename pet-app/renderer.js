const ENDPOINT = 'http://127.0.0.1:47821'
const POLL_MS = 700
const FRAME_MS = 150
const DONE_KEEP_MS = 30 * 60 * 1000
const PET_SIZE_BASE = 128
const PET_SCALE_MIN = 0.7
const PET_SCALE_MAX = 1.35

const sprite = document.getElementById('sprite')
const tasksEl = document.getElementById('tasks')
const taskbar = document.getElementById('taskbar')
const taskCount = document.getElementById('taskcount')
const minimizeBtn = document.getElementById('minimize')
const petEl = document.getElementById('pet')
const bubbleEl = document.getElementById('bubble')
const bubbleWsEl = document.getElementById('bubbleWs')
const bubbleStateEl = document.getElementById('bubbleState')
const bubbleTextEl = document.getElementById('bubbleText')

let tasksCollapsed = localStorage.getItem('tasksCollapsed') === '1'

function applyTasksCollapsed() {
  document.body.classList.toggle('tasks-collapsed', tasksCollapsed)
}

taskbar.addEventListener('click', () => {
  tasksCollapsed = !tasksCollapsed
  localStorage.setItem('tasksCollapsed', tasksCollapsed ? '1' : '0')
  applyTasksCollapsed()
  // 收起/展开时窗口从下方伸缩，猫的坐标保持不动
  syncWindowHeight('top')
  setTimeout(() => syncWindowHeight('top'), 150)
})

applyTasksCollapsed()

let lastHeightSent = 0
function syncWindowHeight(anchor = 'bottom') {
  const petHeight = petEl.getBoundingClientRect().height
  const barHeight = taskbar.offsetHeight
  const tasksHeight = tasksEl.offsetHeight
  const bubbleHeight = bubbleEl.hidden ? 0 : bubbleEl.offsetHeight + 2
  // 顶部留出余量：贴图（含投影）不能贴到窗口边缘，否则每次重排都会裁掉耳朵
  const desired = Math.round(petHeight + barHeight + tasksHeight + bubbleHeight + 26)
  if (Math.abs(desired - lastHeightSent) < 6) return
  lastHeightSent = desired
  fetch(`${ENDPOINT}/resize`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ height: desired, anchor }),
  }).catch(() => {})
}

// 流式文本每几百毫秒长一截，高度同步合并到一次
let heightTimer = null
function scheduleHeightSync(delay = 90) {
  if (heightTimer) clearTimeout(heightTimer)
  heightTimer = setTimeout(() => {
    heightTimer = null
    syncWindowHeight()
  }, delay)
}

// 每个状态一组帧，按「去-回」ping-pong 播放，切换时不闪
const STATE_FRAMES = {
  idle: ['assets/sprites/idle_0.png', 'assets/sprites/idle_1.png', 'assets/sprites/idle_2.png', 'assets/sprites/idle_3.png'],
  working: ['assets/sprites/working_0.png', 'assets/sprites/working_1.png', 'assets/sprites/working_2.png', 'assets/sprites/working_3.png'],
  waiting: ['assets/sprites/waiting_0.png'],
  done: ['assets/sprites/done_0.png'],
}

let sessions = []
let spriteState = ''
let frameIndex = 0
let frameTimer = null
let taskSignature = ''
const dismissed = new Map()

let petScale = (() => {
  const stored = Number(localStorage.getItem('petScale'))
  return Number.isFinite(stored) && stored > 0 ? stored : 1
})()

function applyPetScale() {
  document.documentElement.style.setProperty('--pet-size', `${Math.round(PET_SIZE_BASE * petScale)}px`)
}

petEl.addEventListener('wheel', event => {
  event.preventDefault()
  const step = event.deltaY > 0 ? -0.05 : 0.05
  petScale = Math.min(PET_SCALE_MAX, Math.max(PET_SCALE_MIN, petScale + step))
  localStorage.setItem('petScale', String(petScale))
  applyPetScale()
  setTimeout(syncWindowHeight, 30)
  fetch(`${ENDPOINT}/wheel`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ scale: petScale }),
  }).catch(() => {})
}, { passive: false })

applyPetScale()

// 把本地保存的缩放同步给主进程，保证 /state 里读到的是当前值
if (Math.abs(petScale - 1) > 0.001) {
  fetch(`${ENDPOINT}/wheel`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ scale: petScale }),
  }).catch(() => {})
}

function baseName(p) {
  if (typeof p !== 'string' || !p) return ''
  const parts = p.split(/[\\/]/).filter(Boolean)
  return parts.length ? parts[parts.length - 1] : ''
}

// 列表按工作区归属显示：优先用桥接送来的工作区标题（可能被用户改过名），
// 老版本桥接没有这个字段时退回工作目录名。
function workspaceOf(session) {
  const workspace = typeof session.workspace === 'string' ? session.workspace.trim() : ''
  if (workspace) return workspace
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

function groupByWorkspace(list) {
  const groups = new Map()
  for (const session of list) {
    const key = workspaceOf(session)
    let group = groups.get(key)
    if (group === undefined) {
      group = { workspace: key, sessions: [], waiting: false, running: false, updatedAt: 0 }
      groups.set(key, group)
    }
    group.sessions.push(session)
    group.waiting = group.waiting || session.waiting === true
    group.running = group.running || session.running === true
    group.updatedAt = Math.max(group.updatedAt, session.updatedAt || 0)
  }
  for (const group of groups.values()) {
    group.sessions.sort((a, b) => Number(b.waiting) - Number(a.waiting)
      || Number(b.running) - Number(a.running)
      || (b.updatedAt || 0) - (a.updatedAt || 0))
    group.first = group.sessions[0]
    group.done = !group.running && !group.waiting
  }
  return [...groups.values()].sort((a, b) => Number(b.waiting) - Number(a.waiting)
    || Number(b.running) - Number(a.running)
    || b.updatedAt - a.updatedAt)
}

function renderTasks(list) {
  const total = list.length
  taskCount.textContent = total > 0 ? `${total} 个任务` : '暂无任务'
  taskbar.classList.toggle('waiting', list.some(item => item.waiting))
  taskbar.classList.toggle('empty', total === 0)

  // 按工作区聚合：一行一个工作区，数量写在行尾；点击跳到该工作区优先级最高的会话
  const groups = groupByWorkspace(list).slice(0, 4)
  const signature = JSON.stringify(groups.map(group => [
    group.workspace,
    group.sessions.length,
    group.waiting,
    group.running,
    group.first.sessionId,
    [...new Set(group.sessions.map(item => item.source || 'dsh'))].join(','),
    group.sessions.map(item => item.title || '').join('\u0000'),
  ]))
  if (signature === taskSignature) return
  taskSignature = signature

  tasksEl.textContent = ''
  if (groups.length === 0) {
    const empty = document.createElement('div')
    empty.className = 'empty'
    empty.textContent = '暂无进行中的任务'
    tasksEl.appendChild(empty)
    syncWindowHeight()
    return
  }

  groups.forEach(group => {
    const first = group.first
    const count = group.sessions.length
    const row = document.createElement('div')
    row.className = 'task' + (group.waiting ? ' waiting' : '') + (group.done ? ' done' : '')
    row.dataset.sessionId = first.sessionId
    row.title = [
      `${group.workspace}（${count} 个任务）`,
      ...group.sessions.map(session => `· ${session.title || String(session.sessionId).slice(0, 8)}`),
      first.cwd || '',
      group.done ? '已完成，点击跳转后移除' : '点击切到第一个任务',
    ].filter(Boolean).join('\n')

    const badge = document.createElement('span')
    badge.className = 'src src-' + (first.source === 'qoder' ? 'qoder' : 'dsh')
    badge.textContent = first.source === 'qoder' ? 'Q' : 'D'

    const title = document.createElement('span')
    title.className = 'title'
    title.textContent = group.workspace

    row.append(badge, title)

    if (count > 1) {
      const countEl = document.createElement('span')
      countEl.className = 'count'
      countEl.textContent = `×${count}`
      row.append(countEl)
    }

    const dot = document.createElement('span')
    dot.className = 'dot'
    row.append(dot)

    row.addEventListener('click', () => {
      focusSession(first.sessionId, first.source)
      if (group.done) {
        for (const session of group.sessions) dismissed.set(session.sessionId, Date.now())
        taskSignature = ''
        renderTasks(sessions.filter(item => !dismissed.has(item.sessionId)))
      }
    })
    tasksEl.appendChild(row)
  })
  syncWindowHeight()
}

let bubbleSignature = ''

function bubbleCandidate(list) {
  const withText = list.filter(item => typeof item.text === 'string' && item.text.trim())
  if (withText.length === 0) return null
  const score = item => (item.streaming === true ? 4 : 0) + (item.waiting ? 1 : 0) + (item.running ? 1 : 0)
  return withText.reduce((best, item) => {
    if (!best) return item
    const delta = score(item) - score(best)
    if (delta !== 0) return delta > 0 ? item : best
    return (item.textAt || item.updatedAt || 0) > (best.textAt || best.updatedAt || 0) ? item : best
  }, null)
}

// 对话气泡：显示最近一段助手输出（流式追加），点一下切到对应会话
function renderBubble(list) {
  const target = bubbleCandidate(list)
  if (!target) {
    if (!bubbleEl.hidden) {
      bubbleEl.hidden = true
      bubbleSignature = ''
      scheduleHeightSync()
    }
    return
  }

  const text = target.text.trim()
  const label = workspaceOf(target)
  const state = target.waiting ? '等待确认' : target.streaming ? '输出中' : target.running ? '进行中' : ''
  const wasHidden = bubbleEl.hidden
  bubbleEl.hidden = false
  bubbleEl.classList.toggle('streaming', target.streaming === true && !target.waiting)
  bubbleEl.classList.toggle('waiting', target.waiting === true)
  bubbleEl.dataset.sessionId = target.sessionId || ''
  bubbleEl.dataset.source = target.source || 'dsh'

  const signature = `${target.sessionId}\u0000${label}\u0000${state}\u0000${text}`
  if (signature !== bubbleSignature) {
    bubbleSignature = signature
    bubbleWsEl.textContent = label
    bubbleStateEl.textContent = state
    bubbleTextEl.textContent = text
    bubbleTextEl.scrollTop = bubbleTextEl.scrollHeight
    bubbleTextEl.classList.toggle('fade', bubbleTextEl.scrollHeight > bubbleTextEl.clientHeight + 1)
    bubbleEl.title = [
      `${label}${state ? ` · ${state}` : ''}`,
      target.title && target.title !== label ? target.title : '',
      target.cwd || '',
      '点击切到该会话',
    ].filter(Boolean).join('\n')
    scheduleHeightSync()
  } else if (wasHidden) {
    bubbleTextEl.scrollTop = bubbleTextEl.scrollHeight
    scheduleHeightSync()
  }
}

bubbleEl.addEventListener('click', () => {
  if (!bubbleEl.dataset.sessionId) return
  focusSession(bubbleEl.dataset.sessionId, bubbleEl.dataset.source || 'dsh')
})

function render(data) {
  const all = Array.isArray(data.sessions) ? data.sessions : []
  const now = Date.now()
  sessions = all.filter(item => {
    if (item.running || item.waiting) {
      dismissed.delete(item.sessionId)
      return true
    }
    if (dismissed.has(item.sessionId)) return false
    return now - (item.updatedAt || 0) < DONE_KEEP_MS
  })
  setSpriteState(aggregateState(sessions))
  renderTasks(sessions)
  renderBubble(sessions)
  setTimeout(syncWindowHeight, 120)
}

async function poll() {
  let delay = POLL_MS
  try {
    const response = await fetch(`${ENDPOINT}/state`, { cache: 'no-store' })
    if (response.ok) {
      render(await response.json())
      // 有正文在流式输出时加快轮询，让气泡跟得上
      if (sessions.some(item => item.streaming === true)) delay = 300
    }
  } catch {
    // ignore: the bridge plugin may not be loaded yet
  }
  setTimeout(poll, delay)
}

async function focusSession(sessionId, source) {
  if (!sessionId) return
  try {
    await fetch(`${ENDPOINT}/focus`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionId, source: source || 'dsh' }),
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

// 自绘拖拽（替代 -webkit-app-region，避免吞掉滚轮）
const host = window.petHost
let dragging = false
let dragStartX = 0
let dragStartY = 0

petEl.addEventListener('mousedown', event => {
  if (event.button !== 0) return
  if (event.target.closest && event.target.closest('.task')) return
  dragging = true
  dragStartX = event.screenX
  dragStartY = event.screenY
  if (host) host.dragStart()
  event.preventDefault()
})

window.addEventListener('mousemove', event => {
  if (!dragging || !host) return
  const dx = event.screenX - dragStartX
  const dy = event.screenY - dragStartY
  if (Math.abs(dx) < 3 && Math.abs(dy) < 3) return
  host.dragMove(dx, dy)
})

window.addEventListener('mouseup', () => {
  if (!dragging) return
  dragging = false
  if (host) host.dragEnd()
})

poll()
