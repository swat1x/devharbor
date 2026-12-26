import { app, BrowserWindow, screen, dialog, ipcMain, shell, clipboard, Menu } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Engine } from './core/engine.mjs'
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
let window, engine, server, request
const mac = process.platform === 'darwin'
if (mac)
  process.env.PATH += ':/usr/local/bin:/opt/homebrew/bin:/Applications/Docker.app/Contents/Resources/bin'
const approve = (label, p, data) =>
  new Promise((resolve) => {
    if (request || !window || window.isDestroyed()) return resolve(false)
    const key = id()
    const timer = setTimeout(() => {
      if (request?.key === key) {
        request = null
        resolve(false)
      }
    }, 300000)
    request = {
      key,
      finish: (ok) => {
        clearTimeout(timer)
        request = null
        resolve(ok)
      },
    }
    window.show()
    window.focus()
    window.webContents.send('request', { label, key, project: p?.name, data })
  })
function createWindow() {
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
  window.webContents.on('context-menu', (_, params) => {
    if (params.isEditable)
      Menu.buildFromTemplate([
        { role: 'undo', label: 'Отменить' },
        { role: 'redo', label: 'Повторить' },
        { type: 'separator' },
        { role: 'cut', label: 'Вырезать' },
        { role: 'copy', label: 'Копировать' },
        { role: 'paste', label: 'Вставить' },
        { role: 'selectAll', label: 'Выделить всё' },
      ]).popup({ window })
    else if (params.selectionText)
      Menu.buildFromTemplate([{ role: 'copy', label: 'Копировать' }]).popup({ window })
  })
  window.webContents.on('will-navigate', (e) => e.preventDefault())
  window.on('close', (e) => {
    if (engine.busy.size) {
      e.preventDefault()
      dialog.showErrorBox('DevHarbor', 'Дождитесь завершения операции')
    } else request?.finish(false)
  })
  window.once('ready-to-show', () => {
    if (!test) window.show()
  })
  if (test) {
    window.webContents.on('console-message', (_, d) => console.log(d.message))
    window.webContents.on('did-finish-load', async () => {
      try {
        if (preview) await (await import('./tests/preview.mjs')).capture(window, engine)
        else await (await import('./tests/window.mjs')).default(window, dir)
      } catch (e) {
        console.error(e)
        app.exit(1)
      }
    })
  }
  window.loadFile(path.join(base, 'dist/index.html'))
}
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    if (window) {
      window.restore()
      window.show()
      window.focus()
    }
  })
  app.on('window-all-closed', () => app.quit())
  app.on('will-quit', () => server?.close())
  app
    .whenReady()
    .then(async () => {
      if (!mac) Menu.setApplicationMenu(null)
      if (preview) {
        engine = (await import('./tests/preview.mjs')).previewEngine()
        createWindow()
        return
      }
      engine = new Engine(dir)
      server = await bridge(engine, approve, () => {
        if (!window.isDestroyed()) window.webContents.send('change')
      })
      createWindow()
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
    case 'menu':
      return new Promise((resolve) => {
        let choice = null
        const menu = Menu.buildFromTemplate(
          args[0].map((item) =>
            item
              ? {
                  label: item[1],
                  enabled: !item[2],
                  click: () => {
                    choice = item[0]
                    resolve(choice)
                  },
                }
              : { type: 'separator' },
          ),
        )
        menu.popup({ window, callback: () => setTimeout(() => resolve(choice), 50) })
      })
    case 'gitInfo':
      return preview ? engine.repo : gitInfo(engine.project(args[0]).root)
    case 'connectOrigin':
      return connectOrigin(engine.project(args[0]).root, args[1])
    case 'switchBranch': {
      if (engine.busy.has(args[0])) throw Error('Дождитесь завершения операции')
      return changeBranch(engine.project(args[0]).root, args[1])
    }
    case 'gitOpen': {
      const info = await gitInfo(engine.project(args[0]).root)
      const url = args[1] === 'branch' ? info.branchUrl : info.repo
      if (!url || !url.startsWith('https://')) throw Error('Нет веб-ссылки на этот репозиторий')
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
          throw Error('Нужен список сервисов DevHarbor')
        return validate({ root, name: 'Import', services }).services
      }
      const rel = path.relative(root, file)
      return rel.startsWith('..') ? file : rel || '.'
    }
    case 'init':
      return {
        ...engine.data,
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
          if (fs.statSync(manifest).size > 1000000) throw Error('Файл больше 1 МБ')
          const services = JSON.parse(fs.readFileSync(manifest, 'utf8').replace(/^\uFEFF/, ''))
          return { ...validate({ root, name, services }), manifest: true }
        } catch (e) {
          return { name, root, services: [], warning: 'Не удалось прочитать devharbor.json. ' + e.message }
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
        group: 'Инфраструктура',
        description: s.image || '',
        port: Number(s.ports?.find((p) => p.published)?.published) || 0,
        env: {},
      }))
    }
    case 'status':
      return engine.status(...args)
    case 'logs':
      return engine.logs(...args)
    case 'save':
      return engine.save(...args)
    case 'action':
      return engine.action(...args)
    case 'approve':
      if (request?.key === args[0]) request.finish(args[1])
      return
    case 'settings': {
      const [interval, mcp] = args
      if (![3, 5, 10, 30].includes(interval)) throw Error('Недопустимый интервал')
      engine.data.interval = interval
      engine.data.mcp = !!mcp
      write(engine.file, engine.data)
      return
    }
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
      if (!s?.open) throw Error('Порт закрыт')
      return shell.openExternal('http://localhost:' + Number(s.port))
    }
    case 'min':
      window.minimize()
      return
    case 'max':
      window.isMaximized() ? window.unmaximize() : window.maximize()
      return
    case 'quit':
      window.close()
      return
  }
})
