import { t as tr } from './lang.mjs'
import { reviewFailure } from './reviews.mjs'
import { getLanguage } from './lang.mjs'
import { logExcerpt } from './logs.mjs'
import net from 'node:net'
import path from 'node:path'
import fs from 'node:fs'
import { win, id, write, validate } from './config.mjs'
const mask = (p) => ({
  ...p,
  services: p.services.map((s) => ({
    ...s,
    env: Object.fromEntries(Object.keys(s.env).map((k) => [k, '***'])),
  })),
})
export async function bridge(engine, approve, changed = () => {}) {
  const pipe = win ? '\\\\.\\pipe\\devharbor-' + id() : path.join(engine.dir, 'mcp.sock')
  const token = id()
  if (!win && fs.existsSync(pipe)) fs.unlinkSync(pipe)
  async function confirm(label, p, data, signal) {
    const allowed = await approve(label, p, data, signal)
    if (!engine.data.mcp) throw reviewFailure('DISABLED')
    if (signal.aborted) throw reviewFailure('CANCELLED')
    if (!allowed) throw reviewFailure('DECLINED')
    if (p && engine.data.projects.find((item) => item.id === p.id) !== p) throw reviewFailure('CHANGED')
  }
  async function handle({ token: key, tool, args }, signal) {
    if (key !== token)
      throw Error('[MCP_CONNECTION] Invalid DevHarbor connection. Reconnect using bridge.json.')
    if (!engine.data.mcp) throw reviewFailure('DISABLED')
    if (tool === 'list_projects') return engine.data.projects.map(mask)
    if (tool === 'language') return getLanguage()
    const p = args.projectId ? engine.project(args.projectId) : null
    if (tool === 'project_status') return (await engine.status(p.id)).states.map(({ detail, ...s }) => s)
    if (tool === 'service_logs') {
      const service = p.services.find((x) => x.name === args.name)
      if (!service) throw Error(tr('Сервис не найден'))
      const lines = Math.max(1, Math.min(250, Number.isInteger(args.lines) ? args.lines : 80))
      await confirm(tr('Передать логи'), p, { kind: 'logs', name: service.name, lines }, signal)
      let raw
      try {
        raw = await engine.logs(p.id, service.name)
      } catch {
        throw Error(tr('Не удалось прочитать логи сервиса'))
      }
      if (!engine.data.mcp) throw reviewFailure('DISABLED')
      return { service: service.name, ...logExcerpt(raw, lines, p) }
    }
    if (tool === 'configure_project') {
      const next = validate({ ...args, groups: args.groups ?? p?.groups })
      for (const s of next.services)
        for (const [k, v] of Object.entries(s.env)) {
          if (v === '***') {
            const prev = p?.services.find((x) => x.name === s.name)?.env
            if (!prev || !Object.hasOwn(prev, k)) throw Error(`${tr('Не найдено значение')} ` + k)
            s.env[k] = prev[k]
          }
        }
      await confirm(tr('Изменить конфигурацию'), p, next, signal)
      const key = await engine.save(next, p?.id)
      changed()
      return { id: key }
    }
    if (tool === 'control_services') {
      await confirm(args.operation, p, args.names || p.services.map((x) => x.name), signal)
      await engine.action(p.id, args.operation, args.names)
      return { ok: true }
    }
    throw Error('Unknown method')
  }
  const server = net.createServer((socket) => {
    const controller = new AbortController()
    socket.once('close', () => controller.abort())
    let msg = ''
    socket.setTimeout(900000, () => socket.destroy())
    socket.on('error', () => {})
    socket.setEncoding('utf8')
    socket.on('data', async (data) => {
      msg += data
      if (msg.length > 500000) return socket.destroy()
      if (!msg.includes('\n')) return
      socket.removeAllListeners('data')
      socket.on('end', () => controller.abort())
      try {
        socket.end(JSON.stringify({ data: await handle(JSON.parse(msg), controller.signal) }))
      } catch (e) {
        socket.end(JSON.stringify({ error: e.message }))
      }
    })
  })
  await new Promise((ok, fail) => server.once('error', fail).listen(pipe, ok))
  write(path.join(engine.dir, 'bridge.json'), { pipe, token })
  return server
}
