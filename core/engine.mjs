import { t as tr } from './lang.mjs'
import path from 'node:path'
import fs from 'node:fs'
import { stripVTControlCharacters } from 'node:util'
import { createHash } from 'node:crypto'
import { win, load, write, validate, id, initial } from './config.mjs'
import { editTabs, normalizeGroups } from './groups.mjs'
import { run, tail, probe, identities, launch, killTree, delay } from './system.mjs'

const docker = (s) => ['compose', 'image'].includes(s.type)
const compose = (p, s) => {
  const file = path.resolve(p.root, s.file)
  return ['compose', '--project-directory', path.dirname(file), '-f', file]
}
export const container = (p, s) =>
  'devharbor-' +
  p.id +
  '-' +
  s.name +
  '-' +
  createHash('sha256')
    .update(JSON.stringify([s.image, s.port, s.target, s.env]))
    .digest('hex')
    .slice(0, 12)
const pretty = (e) => String(e.message || e).slice(-1800)
const cli = (p, s, args, options = {}) =>
  run('docker', [...(s.type === 'compose' ? compose(p, s) : []), ...args], {
    cwd: p.root,
    env: s.env,
    ...options,
  })
async function inspectGroup(p, s) {
  const ids = (
    await cli(
      p,
      s,
      s.type === 'compose'
        ? ['ps', '-a', '-q']
        : ['ps', '-a', '-q', '--filter', 'name=^/' + container(p, s).replaceAll('.', '\\.') + '$'],
    )
  )
    .split(/\s+/)
    .filter((x) => /^[a-f0-9]{12,64}$/.test(x))
  if (!ids.length) return []
  const out = await run(
    'docker',
    [
      'inspect',
      '--format',
      'service:{{if .Config.Labels}}{{index .Config.Labels "com.docker.compose.service"}}{{end}}\t{{json .State}}\t{{json .NetworkSettings.Ports}}',
      ...ids,
    ],
    { cwd: p.root, env: s.env },
  )
  return out.split(/\r?\n/).map((line) => {
    const [service, ...parts] = line.split('\t')
    const [state, ports] = parts.map(JSON.parse)
    const health = state.Health?.Status
    return {
      service: service.slice(8),
      running: state.Running,
      health,
      starting: state.Restarting || state.Status === 'created',
      since: Date.parse(state.StartedAt),
      failed: state.Dead || state.Paused || (!state.Running && state.ExitCode > 0),
      bad: health === 'unhealthy',
      detail: state.Error || state.Health?.Log?.at(-1)?.Output?.trim().slice(-800) || state.Status,
      ports: [
        ...new Set(
          Object.values(ports || {})
            .flat()
            .filter(Boolean)
            .map((x) => Number(x.HostPort)),
        ),
      ],
    }
  })
}
async function inspect(p, s, cache = new Map()) {
  const key = s.type === 'compose' ? JSON.stringify([s.file, s.env]) : s.name
  if (!cache.has(key)) cache.set(key, inspectGroup(p, s))
  const rows = (await cache.get(key)).filter((x) => s.type === 'image' || x.service === s.service)
  return rows.find((x) => x.failed || x.bad) || rows.find((x) => x.health === 'starting') || rows[0] || {}
}
async function prepare(dir, p, s, cwd) {
  if (
    s.prepare === 'nuxt' &&
    !fs.existsSync(path.join(cwd, 'node_modules/.bin', win ? 'nuxt.cmd' : 'nuxt'))
  ) {
    const cmd = ['pnpm.cmd', 'install', '--frozen-lockfile']
    await run(win ? 'cmd.exe' : 'pnpm', win ? ['/d', '/c', ...cmd] : cmd.slice(1), { cwd, timeout: 240000 })
  }
  if (!s.prepare || s.prepare === 'nuxt') return
  const hook = path.join(dir, 'hooks', s.prepare + '.mjs')
  if (!fs.existsSync(hook)) throw Error(`${tr('Не найден подготовительный скрипт')} ` + hook)
  await run(process.execPath, [hook, p.id, s.name], {
    cwd,
    timeout: 240000,
    env: { ELECTRON_RUN_AS_NODE: '1' },
  })
}

export class Engine {
  constructor(dir, defaults = initial) {
    this.dir = dir
    this.file = path.join(dir, 'projects.json')
    this.profiles = load(path.join(dir, 'profiles.json'), [])
    this.data = load(this.file, null)
    if (!this.data) {
      this.data = defaults()
      write(this.file, this.data)
    }
    this.data.projects = this.data.projects.map(normalizeGroups)
    this.data.closeToTray ??= true
    this.data.language ??= 'auto'
    this.events = {}
    this.busy = new Map()
    this.history = new Map()
    this.errors = new Map()
    this.pending = new Map()
  }
  project(key) {
    const p = this.data.projects.find((x) => x.id === key)
    if (!p) throw Error(tr('Проект не найден'))
    return p
  }
  log(p, name, message, level = 'INFO') {
    const entries = (this.events[p.id] ??= [])
    entries.push({ name, message, level, time: Date.now() })
    if (entries.length > 600) entries.shift()
  }
  profile(root) {
    const normalize = (x) => (win ? path.resolve(x).toLowerCase() : path.resolve(x))
    return this.profiles.find((x) => normalize(x.root) === normalize(root))
  }
  paths(p, s) {
    const folder = this.profile(p.root)?.runtime?.folder
    const dir = folder ? path.join(p.root, folder) : path.join(this.dir, 'runtime', p.id)
    const base = path.join(dir, s.name)
    return { dir, record: base + '.json', log: base + '.log', err: base + '.err.log' }
  }
  async records(p, useCache = false) {
    const names = p.services.filter((s) => !docker(s)).map((s) => s.name)
    const guard = this.profile(p.root)?.runtime?.guard
    if (guard) names.push(guard)
    const records = names
      .map((name) => [name, load(this.paths(p, { name }).record, null)])
      .filter(([, r]) => r?.StartTicks && r?.Id)
    const starts = await identities(
      records.map(([, r]) => r.Id),
      useCache,
    )
    return Object.fromEntries(records.filter(([, r]) => starts[r.Id] === r.StartTicks))
  }
  tabs(key, action) {
    const old = this.project(key)
    const next = editTabs(old, action)
    const projects = this.data.projects.map((x) => (x === old ? next : x))
    write(this.file, { ...this.data, projects })
    this.data.projects = projects
    return next
  }
  async save(data, key, remove = false) {
    const old = key && this.project(key)
    if (this.busy.size) throw Error(tr('Дождитесь завершения операции'))
    const p = remove
      ? null
      : {
          ...validate({ ...data, groups: data.groups ?? old?.groups }),
          id: key || id(),
        }
    if (
      p &&
      this.profile(p.root) &&
      this.data.projects.some((x) => x.id !== key && this.profile(x.root) === this.profile(p.root))
    )
      throw Error(tr('Этот локальный профиль уже добавлен'))
    if (old) {
      if (p && this.profile(old.root) && p.root !== old.root)
        throw Error(tr('Для смены папки создайте новый проект'))
      const live = await this.records(old)
      for (const s of old.services) {
        const replacement = p?.services.find((x) => x.name === s.name)
        if (
          (!replacement ||
            s.type !== replacement.type ||
            p.root !== old.root ||
            (s.type === 'image' && container(old, s) !== container(p, replacement))) &&
          (live[s.name] || (s.type === 'image' && (await inspect(old, s)).running))
        )
          throw Error(`${tr('Сначала остановите')} ` + s.name)
      }
    }
    if (this.busy.size || (old && this.project(key) !== old))
      throw Error(tr('Проект изменился. Обновите список'))
    const projects = this.data.projects.slice()
    if (old) projects.splice(projects.indexOf(old), 1, ...(p ? [p] : []))
    else projects.push(p)
    write(this.file, { ...this.data, projects })
    this.data.projects = projects
    return p?.id
  }
  status(key) {
    if (this.pending.has(key)) return this.pending.get(key)
    const task = this.scan(this.project(key)).finally(() => this.pending.delete(key))
    this.pending.set(key, task)
    return task
  }
  async scan(p) {
    const runtime = this.profile(p.root)?.runtime
    const records = this.records(p, true)
    const dockerCache = new Map()
    const branch = run('git', ['branch', '--show-current'], { cwd: p.root, timeout: 3500 }).catch(() => '')
    const states = await Promise.all(
      p.services.map(async (s) => {
        const k = p.id + '/' + s.name
        const rec = (await records)[s.name]
        let info = {},
          error = ''
        if (docker(s)) {
          try {
            info = await inspect(p, s, dockerCache)
          } catch (e) {
            error = pretty(e)
          }
        }
        const port = s.port || info.ports?.[0]
        const tcp = await probe(port, s.health)
        const active = !!(rec || info.running)
        const external = !active && tcp.open
        const op = this.busy.get(p.id)?.ops.get(s.name)
        const failure = this.errors.get(k)
        const legacy = !!(runtime?.version && rec && rec.Stack !== runtime.version)
        const state =
          op ||
          (error
            ? 'unknown'
            : legacy
              ? 'legacy'
              : external
                ? 'external'
                : info.failed
                  ? 'error'
                  : info.starting
                    ? 'starting'
                    : active
                      ? !docker(s) && port && !tcp.open
                        ? 'starting'
                        : 'running'
                      : failure
                        ? 'error'
                        : 'stopped')
        const since = rec
          ? win
            ? Number(rec.StartTicks) / 1e4 - 62135596800000
            : Date.parse(rec.StartTicks)
          : info.since
        const health = active || external ? info.health || tcp.health : undefined
        const detail = [
          error,
          failure,
          legacy ? tr('Предыдущая версия профиля') : null,
          external ? tr('Порт занят внешним процессом') : null,
          info.detail,
          tcp.detail,
        ]
          .filter(Boolean)
          .join('\n')
        const bad = !!(info.bad || tcp.bad || info.failed)
        const row = {
          name: s.name,
          state,
          active,
          port,
          open: tcp.open,
          ports: info.ports,
          health,
          bad,
          detail,
          since,
          pid: rec?.Id,
          host: tcp.host,
        }
        const previous = this.history.get(k)
        if (
          previous?.active &&
          !active &&
          !docker(s) &&
          !op &&
          !previous.stopping &&
          !external &&
          !failure &&
          !this.busy.has(p.id)
        ) {
          row.state = 'error'
          row.detail = tr('Процесс завершился. Проверьте логи')
          this.errors.set(k, row.detail)
        }
        const stamp = [row.state, health, tcp.open, bad].join(':')
        if (previous?.stamp !== stamp) {
          this.history.set(k, { stamp, active, stopping: op === 'stopping' })
          const message =
            error ||
            failure ||
            [
              docker(s)
                ? s.type === 'compose'
                  ? 'Docker Compose'
                  : 'Docker'
                : s.type === 'spring'
                  ? 'Spring Boot'
                  : tr('Процесс'),
              rec ? 'PID ' + rec.Id : null,
              port ? 'TCP :' + port + (tcp.open ? ` ${tr('доступен')}` : ` ${tr('закрыт')}`) : null,
              info.health ? 'Health: ' + info.health : null,
              tcp.detail,
              {
                stopped: tr('Остановлен'),
                external: tr('Внешний процесс'),
                starting: tr('Запускается'),
                stopping: tr('Останавливается'),
                legacy: tr('Старая версия'),
                error: tr('Ошибка'),
              }[row.state],
            ]
              .filter(Boolean)
              .join('  /  ')
          this.log(
            p,
            s.name,
            message,
            error || failure || bad || row.state === 'error' ? 'ERROR' : external ? 'WARN' : 'INFO',
          )
        }
        return row
      }),
    )
    return {
      states,
      branch: await branch,
      events: this.events[p.id] || [],
      busy: this.busy.has(p.id),
      legacy: !!(runtime?.guard && (await records)[runtime.guard]),
      time: Date.now(),
    }
  }
  async logs(key, name) {
    const p = this.project(key),
      s = p.services.find((x) => x.name === name)
    if (!s) throw Error(tr('Сервис не найден'))
    if (docker(s))
      return stripVTControlCharacters(
        await cli(
          p,
          s,
          s.type === 'compose'
            ? ['logs', '--no-color', '--tail', '250', s.service]
            : ['logs', '--tail', '250', container(p, s)],
          { merge: true },
        ),
      )
    const files = this.paths(p, s)
    return [tail(files.log), tail(files.err)].filter(Boolean).join('\n')
  }
  async action(key, op, names) {
    const p = this.project(key)
    if (this.busy.has(key)) throw Error(tr('Проект занят'))
    if (!['start', 'stop', 'restart'].includes(op)) throw Error(tr('Неизвестная операция'))
    const selection = p.services.filter((s) => !names || names.includes(s.name))
    if (!selection.length || (names && selection.length !== names.length))
      throw Error(tr('Проверьте список сервисов'))
    const ops = new Map()
    this.busy.set(key, { ops })
    const errors = []
    try {
      const runtime = this.profile(p.root)?.runtime
      if (op !== 'stop' && runtime) {
        const live = await this.records(p)
        if (
          (runtime.guard && live[runtime.guard]) ||
          (runtime.version && Object.values(live).some((x) => x.Stack !== runtime.version))
        )
          throw Error(tr('Остановите прежний стек в исходной консоли'))
      }
      const perform = async (s, start) => {
        const k = key + '/' + s.name
        this.errors.delete(k)
        ops.set(s.name, start ? 'starting' : 'stopping')
        this.log(p, s.name, start ? tr('Запрос запуска') : tr('Запрос остановки'))
        try {
          if (docker(s)) await this.dockerAction(p, s, start)
          else if (start) await this.startLocal(p, s)
          else {
            const rec = (await this.records(p))[s.name]
            if (rec) {
              await killTree(rec)
              const f = this.paths(p, s).record
              if (load(f, null)?.StartTicks === rec.StartTicks) fs.rmSync(f, { force: true })
            }
          }
          if (!start) this.history.delete(k)
        } catch (e) {
          errors.push(s.name + ': ' + pretty(e))
          this.errors.set(k, pretty(e))
          this.log(p, s.name, pretty(e), 'ERROR')
        } finally {
          ops.delete(s.name)
        }
      }
      const infra = selection.filter(docker),
        local = selection.filter((s) => !docker(s))
      if (op !== 'start') for (const s of [...infra, ...local].reverse()) await perform(s, false)
      if (op !== 'stop' && !errors.length) {
        for (const s of infra) {
          await perform(s, true)
          if (errors.length) break
        }
        if (!errors.length) for (const s of local) await perform(s, true)
      }
      if (errors.length) throw Error(errors.join('\n'))
    } finally {
      this.busy.delete(key)
      await this.pending.get(key)?.catch(() => {})
    }
  }
  async startLocal(p, s) {
    if ((await this.records(p))[s.name]) return
    if ((await probe(s.port)).open) throw Error(`${tr('Порт')} ` + s.port + ` ${tr('уже занят')}`)
    const cwd = path.resolve(p.root, s.dir)
    await prepare(this.dir, p, s, cwd)
    const files = this.paths(p, s)
    fs.mkdirSync(files.dir, { recursive: true })
    const proc = await launch(s.command, cwd, s.env, files.log, files.err)
    const Id = proc.pid
    try {
      const StartTicks = (await identities([Id]))[Id]
      if (!StartTicks || proc.exitCode !== null)
        throw Error(tr('Процесс завершился при запуске. Проверьте логи'))
      write(files.record, { Id, StartTicks, Stack: this.profile(p.root)?.runtime?.version || 'devharbor-v1' })
    } catch (e) {
      if (proc.exitCode === null) {
        if (win) await run('taskkill.exe', ['/PID', String(Id), '/T', '/F']).catch(() => {})
        else
          try {
            process.kill(-Id, 'SIGTERM')
          } catch {}
      }
      throw e
    }
    proc.on('exit', (code) => {
      const k = p.id + '/' + s.name
      if (!this.busy.has(p.id) && load(files.record, null)?.Id === Id) {
        const msg = `${tr('Процесс завершился, код')} ` + code
        if (code !== 0) this.errors.set(k, msg)
        this.log(p, s.name, msg, code ? 'ERROR' : 'INFO')
      }
    })
  }
  async dockerAction(p, s, start) {
    const options = { timeout: 300000 }
    if (s.type === 'compose') {
      await cli(
        p,
        s,
        start ? ['up', '-d', '--wait', '--wait-timeout', '120', s.service] : ['stop', s.service],
        options,
      )
      return
    }
    const name = container(p, s)
    let status = await inspect(p, s)
    if (!start) {
      if (status.running) await cli(p, s, ['stop', name], options)
      return
    }
    if (!status.running) {
      if (status.detail) await cli(p, s, ['start', name], options)
      else
        await cli(
          p,
          s,
          [
            'run',
            '-d',
            '--name',
            name,
            ...(s.port ? ['-p', '127.0.0.1:' + s.port + ':' + s.target] : []),
            ...Object.keys(s.env).flatMap((k) => ['-e', k]),
            s.image,
          ],
          options,
        )
      status = await inspect(p, s)
    }
    const until = Date.now() + 120000
    while (status.health === 'starting' && Date.now() < until) {
      await delay(1200)
      status = await inspect(p, s)
    }
    if (!status.running || (status.health && status.health !== 'healthy'))
      throw Error(`${tr('Контейнер не готов:')} ` + status.detail)
  }
}
