import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

// In-memory demo data for documentation. Never executes project commands.
export function previewEngine() {
  const en = process.env.DEVHARBOR_LANGUAGE?.startsWith('en')
  const root = 'C:\\Projects\\marketplace'
  const services = [
    {
      name: 'postgres',
      description: en ? 'PostgreSQL / Order storage' : 'PostgreSQL / Данные заказов',
      type: 'compose',
      file: 'compose.yaml',
      service: 'postgres',
      port: 5432,
    },
    {
      name: 'redis',
      description: en ? 'Redis / Catalog cache' : 'Redis / Кэш каталога',
      type: 'image',
      image: 'redis:7-alpine',
      port: 6379,
    },
    {
      name: 'catalog-api',
      description: en ? 'Product catalog' : 'Каталог товаров',
      type: 'spring',
      port: 8081,
    },
    {
      name: 'orders-api',
      description: en ? 'Order processing' : 'Оформление заказов',
      type: 'spring',
      port: 8082,
    },
    {
      name: 'storefront',
      description: en ? 'Nuxt / Customer storefront' : 'Nuxt / Витрина магазина',
      type: 'process',
      command: 'pnpm dev',
      dir: 'web',
      port: 3000,
    },
  ].map((s, i) => ({
    ...s,
    group: i < 2 ? (en ? 'Infrastructure' : 'Инфраструктура') : i < 4 ? 'Backend' : 'Frontend',
    ...(s.type === 'spring'
      ? { dir: 'backend', command: 'gradlew.bat :' + s.name + ':bootRun', health: '/actuator/health' }
      : {}),
    env: {},
  }))
  const p = { name: 'marketplace', root, id: 'example', services }
  const projects = [
    p,
    ...['analytics', 'notifications'].map((name) => ({
      name,
      id: name,
      root: 'C:\\Projects\\' + name,
      services: [],
    })),
  ]
  const start = Date.now()
  const states = services.map(({ name, port }, i) => ({
    name,
    port,
    open: true,
    active: true,
    state: 'running',
    since: start - [79, 78, 62, 54, 31][i] * 60000,
    health: ['healthy', 'healthy', 'UP', 'UP', null][i],
    pid: [null, null, 14220, 15836, 21632][i],
    detail: [
      'accepting connections',
      'PONG',
      '/actuator/health / HTTP 200 / UP',
      '/actuator/health / HTTP 200 / UP',
      '',
    ][i],
  }))
  const events = states.map(({ name, port, detail }, i) => ({
    name,
    level: 'INFO',
    message:
      ['Docker Compose', 'Docker', 'Spring Boot', 'Spring Boot', 'Nuxt'][i] +
      '  /  TCP :' +
      port +
      (en ? ' open' : ' доступен') +
      (detail ? '  /  ' + detail : ''),
    time: start - 30000 + i * 2000,
  }))
  return {
    busy: new Map(),
    repo: {
      branch: 'main',
      branches: ['main', 'feature/checkout', 'release/1.0'],
      hash: '4ad87f3',
      date: '2026-10-28',
      subject: 'Add order readiness check',
      changed: 0,
      upstream: 'origin/main',
      repo: 'https://github.com/example/marketplace',
      branchUrl: 'https://github.com/example/marketplace/tree/main',
      hasOrigin: true,
    },
    data: { projects, interval: 5, mcp: true, closeToTray: true, language: 'auto' },
    status: async () => ({ states, events, time: Date.now(), branch: 'main' }),
    failure: () => {
      Object.assign(states[3], { health: 'DOWN', bad: true, detail: '/actuator/health / HTTP 503 / DOWN' })
      events.push({
        time: Date.now(),
        name: 'orders-api',
        level: 'ERROR',
        message:
          'Spring Boot  /  TCP :8082 ' +
          (en ? 'open' : 'доступен') +
          '  /  /actuator/health / HTTP 503 / DOWN',
      })
    },
  }
}

export async function capture(win, engine, tray) {
  const dest = path.resolve('docs/images', process.env.DEVHARBOR_LANGUAGE?.startsWith('en') ? '' : 'ru')
  fs.mkdirSync(dest, { recursive: true })
  const js = (code) => win.webContents.executeJavaScript(code)
  const click = (selector) => js('document.querySelector(' + JSON.stringify(selector) + ').click()')
  const shot = async (name) => {
    await wait(1150)
    await js('document.activeElement?.blur()')
    await wait(200)
    fs.writeFileSync(path.join(dest, name + '.png'), (await win.webContents.capturePage()).toPNG())
  }
  await js('document.fonts.ready.then(()=>true)')
  await shot('overview')
  await click('[data-act=tabMenu]')
  await shot('tabs')
  await js("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))")
  await click('[data-act=mcp]')
  await shot('mcp')
  await click('[data-act=cancel]')
  await click('[data-act=repository]')
  await shot('git')
  await click('[data-act=cancel]')
  await click('[data-act=newService]')
  await shot('presets')
  await click('[data-act=cancel]')
  engine.failure()
  await click('[data-act=refresh]')
  await wait(300)
  await click('[data-name=orders-api] [data-act=detail]')
  await shot('health')
  await click('[data-act=editService]')
  await shot('service')
  await tray.refresh(true)
  const panel = await tray.createPanel()
  await wait(450)
  await panel.webContents.executeJavaScript("document.querySelector('[data-toggle]').click()")
  await wait(800)
  fs.writeFileSync(path.join(dest, 'tray.png'), (await panel.webContents.capturePage()).toPNG())
  app.exit(0)
}
