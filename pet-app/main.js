const { app, BrowserWindow, Tray, Menu, nativeImage, screen, ipcMain, globalShortcut } = require('electron')
const http = require('node:http')
const path = require('node:path')
const fs = require('node:fs')
const { execFile } = require('node:child_process')

const LOG_FILE = path.join(__dirname, 'pet.log')
function log(...args) {
  const line = `${new Date().toISOString()} ${args.map(value => {
    try { return typeof value === 'string' ? value : JSON.stringify(value) } catch { return String(value) }
  }).join(' ')}\n`
  try { fs.appendFileSync(LOG_FILE, line) } catch { /* ignore */ }
  console.log(...args)
}

process.on('uncaughtException', error => log('uncaughtException:', error && error.stack || String(error)))
process.on('unhandledRejection', error => log('unhandledRejection:', error && error.stack || String(error)))

const PORT = 47821
const HOST = '127.0.0.1'
const WINDOW_WIDTH = 236
const WINDOW_HEIGHT = 320

/** @type {BrowserWindow | null} */
let win = null
/** @type {Tray | null} */
let tray = null
let collapsed = false
let petScale = 1
let readyToShow = false
let firstBoundsApplied = false
let windowShown = false
let fallbackShow = false
/** @type {Map<string, { sessions: any[]; ts: number }>} 按来源（dsh / qoder）分开存 */
const sources = new Map()
let snapshot = { sessions: [], ts: 0 }

function mergeSources() {
  const merged = new Map()
  for (const [source, entry] of sources) {
    for (const session of entry.sessions) {
      if (!session || !session.sessionId) continue
      const next = { ...session, source }
      const previous = merged.get(session.sessionId)
      if (!previous || (next.updatedAt || 0) >= (previous.updatedAt || 0)) {
        merged.set(session.sessionId, next)
      }
    }
  }
  snapshot = { sessions: [...merged.values()], ts: Date.now() }
  return snapshot
}
/** @type {Array<{ type: 'focus'; sessionId: string }>} */
const commands = []

function setCollapsed(next) {
  collapsed = Boolean(next)
  if (!win || win.isDestroyed()) return
  if (collapsed) win.hide()
  else if (windowShown) win.showInactive()
}

function createWindow() {
  const { workArea } = screen.getPrimaryDisplay()
  win = new BrowserWindow({
    width: WINDOW_WIDTH,
    height: WINDOW_HEIGHT,
    x: workArea.x + workArea.width - WINDOW_WIDTH - 20,
    y: workArea.y + workArea.height - WINDOW_HEIGHT - 12,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      preload: path.join(__dirname, 'preload.js'),
    },
  })

  win.setAlwaysOnTop(true, 'screen-saver')
  win.setBackgroundColor('#00000000')
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  win.loadFile(path.join(__dirname, 'index.html'))
  win.once('ready-to-show', () => {
    // 等渲染进程把内容高度报上来再显示，避免开局先按默认 320 显示再缩一次
    readyToShow = true
    maybeShowWindow()
    setTimeout(() => {
      fallbackShow = true
      maybeShowWindow()
    }, 1500)
  })
  win.on('closed', () => { win = null })
}

function maybeShowWindow() {
  if (!win || win.isDestroyed() || windowShown) return
  if (!readyToShow || (!firstBoundsApplied && !fallbackShow)) return
  windowShown = true
  win.setBackgroundColor('#00000000')
  win.showInactive()
}

function focusApp(processNames) {
  const names = processNames.map(name => `'${name.replace(/'/g, "''")}'`).join(',')
  const script = [
    'Add-Type @"',
    'using System;',
    'using System.Runtime.InteropServices;',
    'public static class XmtWin {',
    '  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);',
    '  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n);',
    '  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);',
    '  [DllImport("user32.dll")] public static extern void SwitchToThisWindow(IntPtr h, bool alt);',
    '  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();',
    '  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);',
    '  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint a, uint b, bool attach);',
    '}',
    '"@',
    `$names = @(${names})`,
    '$p = $null',
    'foreach ($name in $names) {',
    '  $p = Get-Process -Name $name -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1',
    '  if ($p) { break }',
    '}',
    'if ($p) {',
    '  $h = $p.MainWindowHandle',
    '  if ([XmtWin]::IsIconic($h)) { [XmtWin]::ShowWindow($h, 9) | Out-Null }',
    '  $ok = [XmtWin]::SetForegroundWindow($h)',
    '  if (-not $ok) {',
    '    # 前台锁定时，挂到前台线程再抢一次',
    '    $fg = [XmtWin]::GetForegroundWindow()',
    '    $fgPid = 0; $tPid = 0',
    '    $fgTid = [XmtWin]::GetWindowThreadProcessId($fg, [ref]$fgPid)',
    '    $tid = [XmtWin]::GetWindowThreadProcessId($h, [ref]$tPid)',
    '    [XmtWin]::AttachThreadInput($fgTid, $tid, $true) | Out-Null',
    '    $ok = [XmtWin]::SetForegroundWindow($h)',
    '    [XmtWin]::AttachThreadInput($fgTid, $tid, $false) | Out-Null',
    '  }',
    '  if (-not $ok) { [XmtWin]::SwitchToThisWindow($h, $true) }',
    '  [XmtWin]::SwitchToThisWindow($h, $true)',
    '}',
  ].join('\r\n')

  // 写成临时 ps1 再执行：-Command 传多行 here-string 会被参数转义弄坏
  const scriptPath = path.join(app.getPath('temp'), 'xiaomaotan-focus.ps1')
  try {
    fs.writeFileSync(scriptPath, script, 'utf8')
  } catch (error) {
    log('[xiaomaotan-pet] write focus script failed', error)
    return
  }
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', scriptPath], error => {
    if (error) log('[xiaomaotan-pet] focus script failed', error.message)
  })
}

const DSH_PROCESSES = ['DeepSeek Harness']
const QODER_PROCESSES = ['Qoder CN', 'Qoder']

function focusDshWindow() {
  focusApp(DSH_PROCESSES)
}

function focusQoderWindow() {
  focusApp(QODER_PROCESSES)
}

function focusSession(sessionId, source) {
  if (source === 'qoder') {
    // Qoder 没有会话级跳转接口，只能把窗口带到前台
    focusQoderWindow()
    return
  }
  commands.push({ type: 'focus', sessionId })
  if (commands.length > 20) commands.splice(0, commands.length - 20)
  focusDshWindow()
}

function sendJson(res, status, value) {
  const body = JSON.stringify(value)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'access-control-allow-origin': '*',
    'cache-control': 'no-store',
  })
  res.end(body)
}

function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', chunk => {
      size += chunk.length
      if (size > limit) {
        reject(new Error('body too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

function startServer(attempt = 0) {
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://${HOST}:${PORT}`)

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'GET,POST,OPTIONS',
        'access-control-allow-headers': 'content-type',
        'access-control-max-age': '600',
      })
      res.end()
      return
    }

    if (req.method === 'POST' && url.pathname === '/state') {
      try {
        const parsed = JSON.parse(await readBody(req))
        const source = typeof parsed.source === 'string' && parsed.source
          ? parsed.source
          : (parsed.plugin === 'xiaomaotan-pet-bridge' ? 'dsh' : 'unknown')
        sources.set(source, {
          sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
          ts: typeof parsed.ts === 'number' ? parsed.ts : Date.now(),
        })
        mergeSources()
        if (win && !win.isDestroyed()) win.webContents.send('pet-state', snapshot)
        sendJson(res, 200, { ok: true, source, sessions: snapshot.sessions.length })
      } catch (error) {
        sendJson(res, 400, { ok: false, error: String(error && error.message) })
      }
      return
    }

    if (req.method === 'GET' && url.pathname === '/state') {
      sendJson(res, 200, { ...snapshot, collapsed, petScale })
      return
    }

    if (req.method === 'POST' && url.pathname === '/wheel') {
      try {
        const parsed = JSON.parse(await readBody(req))
        const next = Number(parsed.scale)
        if (Number.isFinite(next)) petScale = Math.min(1.35, Math.max(0.7, next))
        sendJson(res, 200, { ok: true, petScale })
      } catch (error) {
        sendJson(res, 400, { ok: false, error: String(error && error.message) })
      }
      return
    }

    if (req.method === 'POST' && url.pathname === '/resize') {
      try {
        const parsed = JSON.parse(await readBody(req))
        const height = Math.round(Number(parsed.height))
        // 收起/展开任务列表时锚定窗口顶部，猫不动、窗口从下方伸缩；
        // 其他高度变化（任务增减、气泡）仍锚定底部，保持贴屏幕底边
        const anchorTop = parsed.anchor === 'top'
        if (win && !win.isDestroyed() && Number.isFinite(height)) {
          const bounds = win.getBounds()
          const nextHeight = Math.min(460, Math.max(140, height))
          if (Math.abs(nextHeight - bounds.height) >= 6) {
            // 透明窗口 resize 前再确认一次背景色，避免偶发白底
            win.setBackgroundColor('#00000000')
            const workArea = screen.getDisplayMatching(bounds).workArea
            const maxBottom = workArea.y + workArea.height - 12
            let nextY = anchorTop ? bounds.y : bounds.y + bounds.height - nextHeight
            // 顶部锚定时如果内容高到超出屏幕底边，就整体上移，保证列表不被切掉
            if (nextY + nextHeight > maxBottom) nextY = maxBottom - nextHeight
            if (nextY < workArea.y) nextY = workArea.y
            win.setBounds({
              x: bounds.x,
              y: nextY,
              width: bounds.width,
              height: nextHeight,
            })
          }
          firstBoundsApplied = true
          maybeShowWindow()
        }
        sendJson(res, 200, { ok: true })
      } catch (error) {
        sendJson(res, 400, { ok: false, error: String(error && error.message) })
      }
      return
    }

    if (req.method === 'POST' && url.pathname === '/collapse') {
      try {
        const parsed = JSON.parse(await readBody(req))
        setCollapsed(parsed.collapsed === true)
        sendJson(res, 200, { ok: true, collapsed })
      } catch (error) {
        sendJson(res, 400, { ok: false, error: String(error && error.message) })
      }
      return
    }

    if (req.method === 'GET' && url.pathname === '/take-command') {
      const command = commands.shift() || null
      if (!command) {
        res.writeHead(204, { 'access-control-allow-origin': '*', 'cache-control': 'no-store' })
        res.end()
        return
      }
      sendJson(res, 200, command)
      return
    }

    if (req.method === 'POST' && url.pathname === '/focus') {
      try {
        const parsed = JSON.parse(await readBody(req))
        if (typeof parsed.sessionId !== 'string' || !parsed.sessionId) {
          sendJson(res, 400, { ok: false, error: 'sessionId required' })
          return
        }
        focusSession(parsed.sessionId, parsed.source)
        sendJson(res, 200, { ok: true })
      } catch (error) {
        sendJson(res, 400, { ok: false, error: String(error && error.message) })
      }
      return
    }

    if (req.method === 'GET' && url.pathname === '/health') {
      sendJson(res, 200, { ok: true, app: 'xiaomaotan-pet' })
      return
    }

    sendJson(res, 404, { ok: false, error: 'not found' })
  })

  server.on('error', error => {
    if (error && error.code === 'EADDRINUSE' && attempt < 20) {
      log(`[xiaomaotan-pet] port busy, retry ${attempt + 1}`)
      setTimeout(() => {
        try { server.close() } catch { /* ignore */ }
        startServer(attempt + 1)
      }, 500)
      return
    }
    log('[xiaomaotan-pet] server error', error && error.stack || String(error))
  })
  server.listen(PORT, HOST, () => {
    log(`[xiaomaotan-pet] listening on http://${HOST}:${PORT}`)
  })
  return server
}

function createTray() {
  const icon = nativeImage.createFromPath(path.join(__dirname, 'assets', 'icon.png'))
  tray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon)
  tray.setToolTip('小毛毯')
  const menu = Menu.buildFromTemplate([
    { label: '显示 / 隐藏', click: toggleWindow },
    { label: '打开调试', click: () => { if (win && !win.isDestroyed()) win.webContents.openDevTools({ mode: 'detach' }) } },
    { type: 'separator' },
    { label: '退出', click: () => app.quit() },
  ])
  tray.setContextMenu(menu)
  tray.on('click', toggleWindow)
}

function toggleWindow() {
  if (!win || win.isDestroyed() || !windowShown) return
  if (win.isVisible()) {
    win.hide()
    collapsed = true
  } else {
    win.showInactive()
    collapsed = false
  }
}

app.whenReady().then(() => {
  startServer()
  createWindow()
  createTray()
  globalShortcut.register('Alt+Shift+X', toggleWindow)
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

ipcMain.handle('pet:hide', () => { if (win && !win.isDestroyed()) win.hide() })

// 自绘拖拽：避免 -webkit-app-region: drag 吞掉滚轮事件
let dragOrigin = null
ipcMain.on('pet:drag-start', () => {
  if (!win || win.isDestroyed()) return
  const bounds = win.getBounds()
  dragOrigin = { x: bounds.x, y: bounds.y }
})
ipcMain.on('pet:drag-move', (_event, dx, dy) => {
  if (!win || win.isDestroyed() || !dragOrigin) return
  win.setPosition(Math.round(dragOrigin.x + dx), Math.round(dragOrigin.y + dy))
})
ipcMain.on('pet:drag-end', () => { dragOrigin = null })

app.on('will-quit', () => {
  globalShortcut.unregisterAll()
})

app.on('window-all-closed', () => {
  app.quit()
})
