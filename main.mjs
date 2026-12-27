import { app, BrowserWindow, screen, dialog, ipcMain, shell, clipboard, Menu } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { ReviewQueue, reviewFailure } from './core/reviews.mjs'
import { StatusTray } from './tray.mjs'
import { t as tr, getLanguage, setLanguage, systemLanguage } from './core/lang.mjs'
import { Engine } from './core/engine.mjs'
import { connectClient, syncAdapter } from './core/clients.mjs'
import { write, id, win, validate } from './core/config.mjs'
import { clone, run } from './core/system.mjs'
import { bridge } from './core/bridge.mjs'
import { scan, inspectFolder } from './core/discover.mjs'
import { gitInfo, changeBranch, connectOrigin } from './core/git.mjs'

const base = path.dirname(fileURLToPath(import.meta.url))
const test = !app.isPackaged && process.env.DEVHARBOR_TEST_DIR
const preview = test && process.env.DEVHARBOR_SCREENSHOTS === '1'
const dir = test || path.join(app.getPath('appData'), 'DevHarbor')
app.setPath('userData', dir)
let window,
  tray,
  quitting = false,
  engine,
  server,
  rendererReady = false
const mac = process.platform === 'darwin'
if (mac)
  process.env.PATH +=
    ':/usr/local/bin:/opt/homebrew/bin:/Applications/Docker.app/Contents/Resources/bin:' +
    path.join(app.getPath('home'), '.local', 'bin')
function showMain(projectId, service) {
  if (!window || window.isDestroyed()) return
  if (window.isMinimized()) window.restore()
  window.show()
  window.focus()
  if (projectId && rendererReady) window.webContents.send('navigate', { projectId, service })
}
function tryQuit() {
  if (engine?.busy.size) {
    showMain()
    window.webContents.send('notice', tr('Дождитесь завершения операции'))
    return
  }
  app.quit()
}
function setupTray() {
  try {
    tray = new StatusTray({
      base,
      engine,
      open: showMain,
      quit: tryQuit,
      test: !!test,
      language: getLanguage,
    })
  } catch (e) {
    console.warn('Tray:', e.message)
  }
  return tray
}
const reviews = new ReviewQueue((snapshot) => {
  if (window && !window.isDestroyed() && !window.webContents.isDestroyed() && rendererReady)
    window.webContents.send('request', snapshot)
})
function approve(label, p, data, signal) {
  if (window?.isDestroyed()) throw reviewFailure('WINDOW_UNAVAILABLE')
  if (!test) showMain()
  return reviews.enqueue(label, p?.name, data, signal)
}
function preferredLanguage() {
  return test
    ? process.env.DEVHARBOR_LANGUAGE || 'ru'
    : app.getPreferredSystemLanguages()[0] || app.getSystemLocale()
}
function loadInterface() {
  return window.loadFile(path.join(base, 'dist/index.html'), { query: { lang: getLanguage() } })
}
function createWindow() {
  setLanguage(engine.data.language, preferredLanguage())
  const { width, height } = screen.getPrimaryDisplay().workAreaSize
  window = new BrowserWindow({
    width: test ? 1400 : Math.min(1400, width),
    height: test ? 910 : Math.min(910, height),
    minWidth: Math.min(1060, width),
    minHeight: Math.min(700, height),
    frame: false,
    titleBarStyle: mac ? 'hidden' : undefined,
    trafficLightPosition: mac ? { x: 16, y: 17 } : undefined,
    title: 'DevHarbor',
    icon: path.join(base, 'dist/icon.png'),
    backgroundColor: '#0c1018',
    show: false,
    webPreferences: {
      preload: path.join(base, 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.on('system-context-menu', (e) => e.preventDefault())
  window.webContents.on('context-menu', (e) => e.preventDefault())
  window.webContents.on('will-navigate', (e) => e.preventDefault())
  window.on('query-session-end', () => {
    quitting = true
  })
  for (const name of ['hide', 'minimize', 'show', 'restore'])
    window.on(name, () => {
      if (rendererReady) window.webContents.send('visibility', name === 'show' || name === 'restore')
    })
  window.on('close', (e) => {
    if (quitting) return
    if (tray && engine.data.closeToTray) {
      e.preventDefault()
      window.hide()
      return
    }
    if (engine.busy.size) {
      e.preventDefault()
      window.webContents.send('notice', tr('Дождитесь завершения операции'))
      return
    }
    quitting = true
    tray?.destroy()
  })
  window.on('closed', () => {
    rendererReady = false
    reviews.close()
  })
  window.webContents.on('did-start-loading', () => {
    rendererReady = false
  })
  window.webContents.on('render-process-gone', () => {
    rendererReady = false
    reviews.close('WINDOW_UNAVAILABLE')
  })
  window.once('ready-to-show', () => {
    if (!test) window.show()
  })
  if (test) {
    window.webContents.on('console-message', (_, d) => console.log(d.message))
    window.webContents.once('did-finish-load', async () => {
      try {
        if (preview) await (await import('./tests/preview.mjs')).capture(window, engine, tray)
        else await (await import('./tests/window.mjs')).default(window, dir, tray)
      } catch (e) {
        console.error(e)
        app.exit(1)
      }
    })
  }
  loadInterface()
}
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => showMain())
  app.on('activate', () => showMain())
  app.on('before-quit', (e) => {
    if (!quitting && engine?.busy.size) {
      e.preventDefault()
      showMain()
      window.webContents.send('notice', tr('Дождитесь завершения операции'))
      return
    }
    quitting = true
    tray?.destroy()
  })
  app.on('window-all-closed', () => app.quit())
  app.on('will-quit', () => {
    reviews.close()
    server?.close()
  })
  app
    .whenReady()
    .then(async () => {
      if (!mac) Menu.setApplicationMenu(null)
      if (win) app.setAppUserModelId('dev.devharbor.desktop')
      if (preview) {
        engine = (await import('./tests/preview.mjs')).previewEngine()
        createWindow()
        setupTray()
        return
      }
      engine = new Engine(dir)
      if (fs.existsSync(path.join(dir, 'mcp.cjs'))) {
        try {
          syncAdapter(base, dir)
        } catch (e) {
          console.warn(e.message)
        }
      }
      server = await bridge(engine, approve, () => {
        if (window && !window.isDestroyed()) window.webContents.send('change')
        tray?.changed()
      })
      createWindow()
      setupTray()
    })
    .catch((e) => {
      if (test) console.error(e)
      else dialog.showErrorBox('DevHarbor', e.message)
      app.exit(1)
    })
}
ipcMain.handle('desktop', async (event, method, ...args) => {
  if (event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame)
    throw Error('Unknown sender')
  switch (method) {
    case 'editCommand': {
      const name = args[0]
      if (['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll'].includes(name)) event.sender[name]()
      return
    }
    case 'gitInfo':
      return preview ? engine.repo : gitInfo(engine.project(args[0]).root)
    case 'connectOrigin':
      return connectOrigin(engine.project(args[0]).root, args[1])
    case 'switchBranch': {
      if (engine.busy.has(args[0])) throw Error(tr('Дождитесь завершения операции'))
      return changeBranch(engine.project(args[0]).root, args[1])
    }
    case 'gitOpen': {
      const info = await gitInfo(engine.project(args[0]).root)
      const url = args[1] === 'branch' ? info.branchUrl : info.repo
      if (!url || !url.startsWith('https://')) throw Error(tr('Нет веб-ссылки на этот репозиторий'))
      return shell.openExternal(url)
    }
    case 'scan':
      return preview ? [] : scan(args[0])
    case 'inspectFolder':
      return preview ? null : inspectFolder(...args)
    case 'pick': {
      const [root, kind, base = '.'] = args
      const folder = kind === 'dir'
      const file = (
        await dialog.showOpenDialog(window, {
          defaultPath: path.resolve(root, base),
          properties: [folder ? 'openDirectory' : 'openFile'],
          filters: folder
            ? []
            : [
                {
                  name: kind === 'json' ? 'DevHarbor' : 'Docker Compose',
                  extensions: kind === 'json' ? ['json'] : ['yaml', 'yml'],
                },
              ],
        })
      ).filePaths[0]
      if (!file) return
      if (kind === 'json') {
        const services = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
        if (!Array.isArray(services) || !services.every((x) => typeof x?.name === 'string'))
          throw Error(tr('Нужен список сервисов DevHarbor'))
        return validate({ root, name: 'Import', services }).services
      }
      const rel = path.relative(root, file)
      return rel.startsWith('..') ? file : rel || '.'
    }
    case 'connectClient':
      if (test || !engine.data.mcp) throw reviewFailure('DISABLED')
      return connectClient(args[0], base, dir)
    case 'init':
      return {
        ...engine.data,
        appVersion: app.getVersion(),
        locale: getLanguage(),
        systemLanguage: systemLanguage(preferredLanguage()),
        trayAvailable: !!tray,
        mac,
        win,
        dir,
        mcpPath: path.join(base, 'dist/mcp.cjs'),
        connection: path.join(dir, 'bridge.json'),
      }
    case 'choose':
      return (await dialog.showOpenDialog(window, { properties: ['openDirectory', 'createDirectory'] }))
        .filePaths[0]
    case 'clone':
      return clone(...args)
    case 'discover': {
      const root = args[0],
        name = path.basename(root)
      const preset = engine.profile(root)
      if (preset) return { name: preset.name, root, services: preset.services }
      const manifest = path.join(root, 'devharbor.json')
      if (fs.existsSync(manifest) && fs.lstatSync(manifest).isFile()) {
        try {
          if (fs.statSync(manifest).size > 1000000) throw Error(tr('Файл больше 1 МБ'))
          const services = JSON.parse(fs.readFileSync(manifest, 'utf8').replace(/^\uFEFF/, ''))
          return { ...validate({ root, name, services }), manifest: true }
        } catch (e) {
          return {
            name,
            root,
            services: [],
            warning: `${tr('Не удалось прочитать devharbor.json.')} ` + e.message,
          }
        }
      }
      const project = { name, root, services: [] }
      for (const prefix of ['', 'infra/', 'docker/'])
        for (const filename of ['compose.yaml', 'compose.yml', 'docker-compose.yaml', 'docker-compose.yml']) {
          const file = prefix + filename
          if (fs.existsSync(path.join(root, file))) return { ...project, suggest: file }
        }
      return project
    }
    case 'compose': {
      const [root, file] = args
      const full = path.resolve(root, file)
      const config = JSON.parse(
        await run(
          'docker',
          ['compose', '--project-directory', path.dirname(full), '-f', full, 'config', '--format', 'json'],
          { cwd: root },
        ),
      )
      return Object.entries(config.services).map(([name, s]) => ({
        name,
        service: name,
        file,
        type: 'compose',
        group: tr('Инфраструктура'),
        description: s.image || '',
        port: Number(s.ports?.find((p) => p.published)?.published) || 0,
        env: {},
      }))
    }
    case 'status': {
      const result = await engine.status(...args)
      tray?.observe(args[0], result)
      return result
    }
    case 'logs':
      return engine.logs(...args)
    case 'tabs': {
      const changed = engine.tabs(...args)
      tray?.publish()
      return changed
    }
    case 'save': {
      const saved = await engine.save(...args)
      tray?.changed()
      return saved
    }
    case 'action':
      try {
        return await engine.action(...args)
      } finally {
        tray?.changed()
      }
    case 'reviewReady':
      rendererReady = true
      if (!test && reviews.snapshot.count) showMain()
      return reviews.snapshot
    case 'reviewShown':
      return reviews.shown(args[0])
    case 'approve':
      return reviews.answer(args[0], args[1])
    case 'settings': {
      const [interval, mcp, closeToTray = true, language = 'auto'] = args
      if (!['auto', 'ru', 'en'].includes(language)) throw Error(tr('Неизвестный язык'))
      if (![3, 5, 10, 30].includes(interval)) throw Error(tr('Недопустимый интервал'))
      engine.data.interval = interval
      engine.data.closeToTray = !!closeToTray
      engine.data.language = language
      tray?.sync()
      engine.data.mcp = !!mcp
      if (!mcp) reviews.close('DISABLED')
      write(engine.file, engine.data)
      const previous = getLanguage()
      setLanguage(language, preferredLanguage())
      if (previous !== getLanguage()) {
        tray?.localize()
        return { reload: true }
      }
      return
    }
    case 'reloadLanguage':
      setImmediate(() => loadInterface())
      return
    case 'copy':
      clipboard.writeText(args[0])
      return
    case 'folder': {
      const err = await shell.openPath(engine.project(args[0]).root)
      if (err) throw Error(err)
      return
    }
    case 'open': {
      const p = engine.project(args[0]),
        s = (await engine.status(p.id)).states.find((x) => x.name === args[1])
      if (!s?.open) throw Error(tr('Порт закрыт'))
      return shell.openExternal('http://localhost:' + Number(s.port))
    }
    case 'min':
      window.minimize()
      return
    case 'max':
      window.isMaximized() ? window.unmaximize() : window.maximize()
      return
    case 'exit':
      return tryQuit()
    case 'quit':
      window.close()
      return
  }
})
