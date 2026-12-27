import { t as tr } from './lang.mjs'
import { spawn } from 'node:child_process'
import { createConnection } from 'node:net'
import fs from 'node:fs'
import path from 'node:path'
import { win } from './config.mjs'
import { stripVTControlCharacters } from 'node:util'
export const delay = (ms) => new Promise((r) => setTimeout(r, ms))

export function run(bin, args, { cwd, env, timeout = 12000, input, merge = false } = {}) {
  return new Promise((ok, fail) => {
    const child = spawn(bin, args, {
      cwd,
      env: env ? { ...process.env, ...env } : process.env,
      windowsHide: true,
      timeout,
    })
    let out = '',
      err = ''
    child.stdout.on('data', (d) => (out = (out + d).slice(-6000000)))
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (d) => {
      if (merge) out = (out + d).slice(-6000000)
      else err = (err + d).slice(-100000)
    })
    child.on('error', fail)
    child.on('close', (code, signal) =>
      code === 0
        ? ok(out.trim())
        : fail(
            Error(stripVTControlCharacters((err || out || bin + ' ' + (signal || code)).trim()).slice(-1800)),
          ),
    )
    child.stdin.on('error', () => {})
    child.stdin.end(input)
  })
}
function connect(host, port) {
  return new Promise((resolve, reject) => {
    const conn = createConnection({ host, port, timeout: 480 })
    const done = (fn) => () => {
      conn.destroy()
      fn(host)
    }
    conn.once('connect', done(resolve)).once('timeout', done(reject)).once('error', done(reject))
  })
}
export async function probe(port, health) {
  if (!port) return { open: null }
  let host
  try {
    host = await Promise.any(['127.0.0.1', '::1'].map((ip) => connect(ip, port)))
  } catch {
    return { open: false }
  }
  const res = { open: true, host }
  if (!health) return res
  try {
    const r = await fetch('http://' + (host === '::1' ? '[::1]' : host) + ':' + port + health, {
      signal: AbortSignal.timeout(1800),
      redirect: 'manual',
    })
    const json = await r.json().catch(() => ({}))
    const value = typeof json?.status === 'string' ? json.status.slice(0, 40).toUpperCase() : ''
    res.health = value || (r.ok ? 'OK' : 'HTTP ' + r.status)
    res.bad =
      !r.ok || ['DOWN', 'OUT_OF_SERVICE', 'UNKNOWN', 'UNHEALTHY', 'ERROR', 'FAIL', 'FAILED'].includes(value)
    res.detail = health + ' / HTTP ' + r.status + ' / ' + res.health
  } catch (e) {
    res.health = tr('Ошибка')
    res.bad = true
    res.detail = health + ' / ' + e.message
  }
  return res
}
export function tail(file) {
  if (!fs.existsSync(file)) return ''
  const fd = fs.openSync(file, 'r')
  try {
    const size = fs.fstatSync(fd).size
    const buf = Buffer.alloc(Math.min(size, 48000))
    fs.readSync(fd, buf, 0, buf.length, size - buf.length)
    return stripVTControlCharacters(buf.toString()).trim().split(/\r?\n/).slice(-300).join('\n')
  } finally {
    fs.closeSync(fd)
  }
}

const pidCache = new Map()
export async function identities(ids, useCache = false) {
  const pids = [...new Set(ids.filter((i) => Number.isSafeInteger(i) && i > 1))]
  if (!pids.length) return {}
  if (win) {
    if (
      useCache &&
      pids.every((pid) => {
        if (Date.now() - (pidCache.get(pid)?.at || 0) > 30000) return false
        try {
          process.kill(pid, 0)
          return true
        } catch {
          return false
        }
      })
    )
      return Object.fromEntries(pids.map((pid) => [pid, pidCache.get(pid).ticks]))
    const code =
      'Get-Process -Id ' +
      pids.join(',') +
      ' -ErrorAction SilentlyContinue | ForEach-Object { if ($_.StartTime) { "$($_.Id) $($_.StartTime.ToUniversalTime().Ticks)" } }; exit 0'
    const out = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', code])
    const starts = Object.fromEntries(out.split(/\r?\n/).map((x) => x.split(' ')))
    for (const [pid, r] of pidCache) if (Date.now() - r.at > 30000) pidCache.delete(pid)
    for (const pid of pids) if (starts[pid]) pidCache.set(pid, { at: Date.now(), ticks: starts[pid] })
    return starts
  }
  const out = await run('ps', ['-p', pids.join(','), '-o', 'pid=,lstart='], { env: { LC_ALL: 'C' } }).catch(
    () => '',
  )
  return Object.fromEntries(
    out
      .split('\n')
      .map((l) =>
        l
          .trim()
          .match(/^(\d+)\s+(.+)$/)
          ?.slice(1),
      )
      .filter(Boolean),
  )
}

export async function killTree(record) {
  const pid = record.Id
  if (!record.StartTicks || (await identities([pid]))[pid] !== record.StartTicks) return
  if (win) await run('taskkill.exe', ['/PID', String(pid), '/T', '/F'])
  else {
    const send = (sig) => {
      try {
        process.kill(-pid, sig)
        return true
      } catch (e) {
        if (e.code !== 'ESRCH') throw e
        return false
      }
    }
    send('SIGTERM')
    for (let i = 0; i < 30 && send(0); i++) await delay(100)
    if (send(0)) send('SIGKILL')
  }
}
export function launch(cmd, cwd, env, log, err) {
  const out = fs.openSync(log, 'w', 0o600),
    error = fs.openSync(err, 'w', 0o600)
  try {
    const proc = spawn(
      win ? process.env.ComSpec || 'cmd.exe' : '/bin/sh',
      win ? ['/d', '/s', '/c', '"' + cmd + '"'] : ['-c', cmd],
      {
        windowsHide: true,
        windowsVerbatimArguments: win,
        detached: !win,
        cwd,
        env: { ...process.env, ...env },
        stdio: ['ignore', out, error],
      },
    )
    proc.unref()
    return new Promise((ok, fail) => {
      proc.once('error', fail)
      proc.once('spawn', () => ok(proc))
    })
  } finally {
    fs.closeSync(out)
    fs.closeSync(error)
  }
}

export async function clone(url, parent) {
  const u = new URL(url)
  if (
    u.protocol !== 'https:' ||
    u.username ||
    u.password ||
    u.search ||
    u.hash ||
    !/^https:\/\/[^@?#\s\\]+$/.test(url)
  )
    throw Error(tr('Нужен публичный HTTPS URL без авторизации'))
  const name = path.posix.basename(u.pathname).replace(/\.git$/, '')
  if (!/^[a-zA-Z0-9_.-]+$/.test(name) || /^\.+$/.test(name)) throw Error(tr('Проверьте имя репозитория'))
  const dest = path.join(parent, name)
  if (fs.existsSync(dest)) throw Error(tr('Папка уже существует'))
  await run(
    'git',
    [
      '-c',
      'credential.helper=',
      '-c',
      'core.askPass=',
      '-c',
      'http.extraHeader=',
      'clone',
      '--depth',
      '1',
      '--',
      u.href,
      dest,
    ],
    {
      env: {
        GIT_TERMINAL_PROMPT: '0',
        GIT_ASKPASS: '',
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_CONFIG_GLOBAL: win ? 'NUL' : '/dev/null',
        GIT_ALLOW_PROTOCOL: 'https',
      },
      timeout: 240000,
    },
  )
  return dest
}
