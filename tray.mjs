import { t as tr } from './core/lang.mjs'
import { BrowserWindow, Tray, ipcMain, nativeImage, screen } from 'electron'
import path from 'node:path'
import { summarize, combinedTone } from './core/summary.mjs'

const mac = process.platform === 'darwin'
export function panelBounds(anchor, area, width, height) {
  const w = Math.min(width, area.width - 12)
  const h = Math.min(height, area.height - 12)
  const x = Math.round(
    Math.max(area.x + 6, Math.min(area.x + area.width - w - 6, anchor.x + (anchor.width || 0) / 2 - w / 2)),
  )
  const above = anchor.y > area.y + area.height / 2
  const y = Math.round(
    Math.max(
      area.y + 6,
      Math.min(area.y + area.height - h - 6, above ? anchor.y - h - 6 : anchor.y + (anchor.height || 0) + 6),
    ),
  )
  return { x, y, width: w, height: h }
}

export class StatusTray {
  constructor({ base, engine, open, quit, test = false, language }) {
    this.base = base
    this.engine = engine
    this.open = open
    this.quit = quit
    this.language = language
    this.test = test
    this.reports = new Map()
    this.icons = {}
    for (const tone of ['grey', 'green', 'amber', 'red']) {
      const image = nativeImage.createFromPath(path.join(base, 'dist', 'tray-' + tone + '.png'))
      this.icons[tone] = mac ? image.resize({ width: 19, height: 19 }) : image
    }
    if (!test) {
      this.tray = new Tray(this.icons.grey)
      this.tray.on('click', (_event, bounds) => (mac ? this.toggle(bounds) : open()))
      this.tray.on('right-click', (_event, bounds) => this.toggle(bounds))
      this.tray.on('double-click', () => open())
    }
    this.onRequest = (e, method, ...args) => {
      if (
        !this.panel ||
        e.sender !== this.panel.webContents ||
        e.senderFrame !== this.panel.webContents.mainFrame
      )
        throw Error('Unknown sender')
      switch (method) {
        case 'init':
          return this.snapshot()
        case 'resize': {
          if (!Number.isFinite(args[0])) return
          this.height = Math.min(670, Math.max(180, Math.ceil(args[0])))
          return this.place()
        }
        case 'hide':
          return this.panel.hide()
        case 'refresh':
          return this.refresh(true)
        case 'open': {
          const [projectId, service] = args
          if (projectId) {
            const project = engine.project(projectId)
            if (service && !project.services.some((s) => s.name === service)) return
          }
          this.panel.hide()
          return open(projectId, service)
        }
        case 'exit':
          this.panel.hide()
          return quit()
      }
    }
    ipcMain.handle('tray-action', this.onRequest)
    if (!test) this.refresh()
  }
  snapshot() {
    const projects = this.engine.data.projects.map((p) => summarize(p, this.reports.get(p.id)))
    return {
      projects,
      updating: !!this.updating,
      tone: combinedTone(projects.filter((p) => p.services.length).map((p) => p.tone)),
    }
  }
  publish() {
    if (this.closed) return
    const data = this.snapshot()
    if (this.tray) {
      if (this.lastTone !== data.tone) this.tray.setImage(this.icons[data.tone])
      this.lastTone = data.tone
      const total = data.projects.reduce((sum, p) => sum + p.services.length, 0)
      const active = data.projects.reduce((sum, p) => sum + p.active, 0)
      this.tray.setToolTip('DevHarbor / ' + active + ` ${tr('из')} ` + total + ` ${tr('запущено')}`)
    }
    if (this.panel && !this.panel.isDestroyed() && !this.panel.webContents.isLoading())
      this.panel.webContents.send('summary', data)
    return data
  }
  observe(id, report) {
    this.reports.set(id, { states: report.states, time: report.time })
    this.publish()
  }
  changed() {
    const ids = new Set(this.engine.data.projects.map((p) => p.id))
    for (const id of this.reports.keys()) if (!ids.has(id)) this.reports.delete(id)
    this.publish()
    if (!this.test) this.refresh(true)
  }
  sync() {
    if (this.closed || this.test) return
    clearTimeout(this.timer)
    const interval = this.panel?.isVisible()
      ? Math.max(5, this.engine.data.interval)
      : Math.max(15, this.engine.data.interval)
    this.timer = setTimeout(() => this.refresh(), interval * 1000)
  }
  async refresh(force = false) {
    if (this.closed || this.updating) return
    this.updating = true
    this.publish()
    try {
      const remaining = this.engine.data.projects.filter(
        (p) => p.services.length && (force || Date.now() - (this.reports.get(p.id)?.time || 0) > 4000),
      )
      const worker = async () => {
        while (remaining.length && !this.closed) {
          const p = remaining.shift()
          try {
            const r = await this.engine.status(p.id)
            if (this.engine.data.projects.some((x) => x.id === p.id))
              this.reports.set(p.id, { states: r.states, time: r.time })
          } catch {
            this.reports.set(p.id, { failed: true, time: Date.now() })
          }
        }
      }
      await Promise.all([worker(), worker()])
    } finally {
      this.updating = false
      this.publish()
      this.sync()
    }
  }
  place() {
    if (!this.panel || this.panel.isDestroyed()) return
    const anchor = this.anchor || screen.getCursorScreenPoint()
    const { workArea } = screen.getDisplayNearestPoint({ x: anchor.x, y: anchor.y })
    this.panel.setBounds(panelBounds(anchor, workArea, 392, this.height || 390))
  }
  async createPanel() {
    const panel = new BrowserWindow({
      width: 392,
      height: 390,
      show: false,
      frame: false,
      resizable: false,
      transparent: true,
      skipTaskbar: true,
      alwaysOnTop: true,
      fullscreenable: false,
      minimizable: false,
      maximizable: false,
      hasShadow: false,
      backgroundColor: '#00000000',
      title: 'DevHarbor',
      webPreferences: {
        preload: path.join(this.base, 'tray.cjs'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    })
    this.panel = panel
    panel.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    panel.webContents.on('will-navigate', (e) => e.preventDefault())
    panel.webContents.on('context-menu', (e) => e.preventDefault())
    panel.on('blur', () => {
      if (!this.test) panel.hide()
    })
    panel.on('closed', () => {
      this.panel = null
    })
    panel.on('hide', () => {
      this.sync()
      if (!this.test) {
        clearTimeout(this.release)
        this.release = setTimeout(() => {
          if (!panel.isDestroyed() && !panel.isVisible()) panel.destroy()
        }, 45000)
      }
    })
    await panel.loadFile(path.join(this.base, 'dist', 'tray.html'), { query: { lang: this.language() } })
    return panel
  }
  async toggle(bounds) {
    if (this.panel?.isVisible()) {
      this.panel.hide()
      return
    }
    if (this.opening || this.closed) return
    this.opening = true
    try {
      clearTimeout(this.release)
      this.anchor = bounds?.width ? bounds : screen.getCursorScreenPoint()
      if (!this.panel) await this.createPanel()
      if (this.closed) return
      this.place()
      if (!this.test) {
        this.panel.show()
        this.panel.focus()
      }
      this.publish()
      this.refresh(true)
    } catch (e) {
      if (!this.closed) {
        console.error(e.message)
        this.open()
      }
    } finally {
      this.opening = false
    }
  }
  localize() {
    this.panel?.destroy()
    this.publish()
  }
  destroy() {
    this.closed = true
    clearTimeout(this.release)
    clearTimeout(this.timer)
    this.panel?.destroy()
    this.tray?.destroy()
    ipcMain.removeHandler('tray-action')
  }
}
