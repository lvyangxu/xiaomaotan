const { app, BrowserWindow, Tray, Menu, nativeImage, screen, ipcMain, globalShortcut } = require('electron')
const http = require('node:http')
const path = require('node:path')
const { execFile } = require('node:child_process')

const PORT = 47821
const HOST = '127.0.0.1'
const WINDOW_WIDTH = 236
const WINDOW_HEIGHT = 320
const COLLAPSED_WIDTH = 72
const COLLAPSED_HEIGHT = 72

/** @type {BrowserWindow | null} */
let win = null
/** @type {Tray | null} */
let tray = null
let collapsed = false
/** @type {{ sessions: any[]; ts: number; plugin?: string }} */
let snapshot = { sessions: [], ts: 0 }
/** @type {Array<{ type: 'focus'; sessionId: string }>} */
const commands = []

function setCollapsed(next) {
  collapsed = Boolean(next)
  if (!win || win.isDestroyed()) return
  const bounds = win.getBounds()
  const width = collapsed ? COLLAPSED_WIDTH : WINDOW_WIDTH
  const height = collapsed ? COLLAPSED_HEIGHT : WINDOW_HEIGHT
  win.setBounds({
    x: bounds.x + bounds.width - width,
    y: bounds.y + bounds.height - height,
    width,
    height,
  })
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
    },
  })

  win.setAlwaysOnTop(true, 'screen-saver')
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  win.loadFile(path.join(__dirname, 'index.html'))
  win.once('ready-to-show', () => win.showInactive())
  win.on('closed', () => { win = null })
}

function focusDshWindow() {
  const script = [
    'Add-Type @"',
    'using System;',
    'using System.Runtime.InteropServices;',
    'public static class XmtWin {',
    '  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);',
    '  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n);',
    '  [DllImport("user32.dll")] public static extern void SwitchToThisWindow(IntPtr h, bool alt);',
    '}',
    '"@',
    "$p = Get-Process 'DeepSeek Harness' -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1",
    'if ($p) {',
    '  $h = $p.MainWindowHandle',
    '  [XmtWin]::ShowWindow($h, 9) | Out-Null',
    '  [XmtWin]::SetForegroundWindow($h) | Out-Null',
    '  [XmtWin]::SwitchToThisWindow($h, $true)',
    '}',
  ].join('\n')
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', script], () => {})
}

function focusSession(sessionId) {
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

function startServer() {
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
        snapshot = {
          plugin: typeof parsed.plugin === 'string' ? parsed.plugin : undefined,
          ts: typeof parsed.ts === 'number' ? parsed.ts : Date.now(),
          sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
        }
        if (win && !win.isDestroyed()) win.webContents.send('pet-state', snapshot)
        sendJson(res, 200, { ok: true })
      } catch (error) {
        sendJson(res, 400, { ok: false, error: String(error && error.message) })
      }
      return
    }

    if (req.method === 'GET' && url.pathname === '/state') {
      sendJson(res, 200, { ...snapshot, collapsed })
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
        focusSession(parsed.sessionId)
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
    console.error('[xiaomaotan-pet] server error', error)
  })
  server.listen(PORT, HOST, () => {
    console.log(`[xiaomaotan-pet] listening on http://${HOST}:${PORT}`)
  })
  return server
}

function createTray() {
  const icon = nativeImage.createFromPath(path.join(__dirname, 'assets', 'icon.png'))
  tray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon)
  tray.setToolTip('小毛毯 · DSH 桌宠')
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
  if (!win || win.isDestroyed()) return
  if (win.isVisible()) win.hide()
  else win.showInactive()
}

app.whenReady().then(() => {
  createWindow()
  createTray()
  startServer()
  globalShortcut.register('Alt+Shift+X', toggleWindow)
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

ipcMain.handle('pet:hide', () => { if (win && !win.isDestroyed()) win.hide() })

app.on('will-quit', () => {
  globalShortcut.unregisterAll()
})

app.on('window-all-closed', () => {
  app.quit()
})
