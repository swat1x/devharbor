// Runtime-free documentation renderer. Only the Desktop UI tests exercise
// real project actions. These pages use in-memory fixtures for every request.
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
import { previewEngine } from './preview.mjs'
import { summarize, combinedTone } from '../core/summary.mjs'
import { setLanguage } from '../core/lang.mjs'

const options = process.env.DEVHARBOR_CHROMIUM
  ? { executablePath: process.env.DEVHARBOR_CHROMIUM }
  : fs.existsSync(chromium.executablePath())
    ? {}
    : { channel: process.platform === 'win32' ? 'msedge' : 'chrome' }
const browser = await chromium.launch({ headless: true, ...options })
const base = path.resolve(process.env.DEVHARBOR_SCREENSHOT_DIR || 'docs/images')
const version = JSON.parse(fs.readFileSync('package.json')).version
async function render(lang) {
  const ru = lang === 'ru'
  setLanguage(lang)
  const dest = ru ? path.join(base, 'ru') : base
  fs.mkdirSync(dest, { recursive: true })
  const engine = previewEngine(lang)
  const context = await browser.newContext({
    locale: ru ? 'ru-RU' : 'en-US',
    viewport: { width: 1400, height: 910 },
  })
  try {
    await context.exposeFunction('demo', async (method, ...args) => {
      switch (method) {
        case 'init':
          return {
            ...engine.data,
            locale: lang,
            systemLanguage: lang,
            mac: false,
            win: true,
            trayAvailable: true,
            appVersion: version,
            dir: 'C:\\Users\\Developer\\AppData\\Roaming\\DevHarbor',
            mcpPath: 'C:\\DevHarbor\\resources\\app\\dist\\mcp.cjs',
            connection: 'C:\\Users\\Developer\\AppData\\Roaming\\DevHarbor\\bridge.json',
          }
        case 'status':
          return engine.status()
        case 'reviewReady':
          return { count: 0, current: null }
        case 'scan':
          return []
        case 'inspectFolder':
          return null
        case 'gitInfo':
          return engine.repo
        case 'summary': {
          const reports = await engine.status()
          const projects = engine.data.projects.map((p, i) => summarize(p, i ? undefined : reports))
          return { projects, updating: false, tone: combinedTone([projects[0].tone]) }
        }
        default:
          throw Error('Unavailable in preview: ' + method + ' ' + args.length)
      }
    })
    await context.addInitScript(() => {
      const empty = () => {}
      window.stack = {
        call: window.demo,
        onRequest: empty,
        onChange: empty,
        onNavigate: empty,
        onVisibility: empty,
        onNotice: empty,
      }
      window.panel = {
        call: (method) => (method === 'init' ? window.demo('summary') : undefined),
        onSummary: empty,
      }
    })
    const page = await context.newPage()
    page.setDefaultTimeout(7500)
    const open = async (name) => {
      await page.goto(pathToFileURL(path.resolve('build/web', name + '.html')).href + '?lang=' + lang)
      await page.evaluate(() => document.fonts.ready)
    }
    const shot = async (name) => {
      await page.evaluate(() => document.activeElement?.blur())
      await page.waitForTimeout(380)
      await page.screenshot({ path: path.join(dest, name + '.png'), animations: 'disabled' })
    }
    const click = (selector) => page.locator(selector).first().click()
    await open('index')
    await page.locator('.row[data-name=orders-api]').waitFor()
    await shot('overview')
    await click('[data-act=tabMenu]')
    await shot('tabs')
    await page.keyboard.press('Escape')
    for (const [act, name] of [
      ['mcp', 'mcp'],
      ['repository', 'git'],
      ['newService', 'presets'],
    ]) {
      await click('[data-act=' + act + ']')
      await page.locator('dialog[open]').waitFor()
      await shot(name)
      await click('[data-act=cancel]')
    }
    engine.failure()
    await click('[data-act=refresh]')
    await click('[data-name=orders-api] [data-act=detail]')
    await shot('health')
    await click('[data-act=editService]')
    await shot('service')
    await page.setViewportSize({ width: 392, height: 490 })
    await open('tray')
    await click('[data-toggle]')
    const height = await page.locator('main').evaluate((el) => el.offsetHeight + 12)
    await page.setViewportSize({ width: 392, height })
    await shot('tray')
    console.log(lang + ' documentation views rendered')
  } finally {
    await context.close()
  }
}
try {
  for (const lang of ['en', 'ru']) await render(lang)
} finally {
  await browser.close()
}
