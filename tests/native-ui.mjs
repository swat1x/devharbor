// Drives the native WebView over a pair of inherited pipes. The host command
// is only compiled into the debug feature, never present in signed/release files.
import { spawn } from 'node:child_process'
import { once, EventEmitter } from 'node:events'
import { createInterface } from 'node:readline'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import test from './window.mjs'

const dir = mkdtempSync(path.join(process.env.DEVHARBOR_TMP || tmpdir(), 'devharbor-ui-'))
writeFileSync(path.join(dir, '.ui-test'), 'test')
const binary = path.resolve(
  process.env.CARGO_TARGET_DIR || 'native/target',
  'debug',
  process.platform === 'win32' ? 'devharbor.exe' : 'devharbor',
)
const proc = spawn(binary, [], {
  env: { ...process.env, DEVHARBOR_LANGUAGE: 'ru-RU', DEVHARBOR_TEST_DIR: dir },
  stdio: ['pipe', 'pipe', 'inherit'],
  windowsHide: true,
})
const events = new EventEmitter()
const pending = new Map()
let serial = 0
const done = once(proc, 'exit')
const io = createInterface({ input: proc.stdout })
io.on('line', (line) => {
  if (!line.startsWith('DH-TEST ')) {
    console.log(line)
    return
  }
  const msg = JSON.parse(line.slice(8))
  if (msg.event) {
    events.emit(msg.window || msg.event)
    return
  }
  const item = pending.get(msg.id)
  if (!item) return
  pending.delete(msg.id)
  clearTimeout(item.timer)
  if (msg.error) item.reject(Error(msg.error))
  else item.resolve(msg.value)
})
const call = (op, code, window = 'main') =>
  new Promise((resolve, reject) => {
    const id = ++serial
    const timer = setTimeout(
      () => reject(Error('Timed out in ' + op + ' ' + (code || '').slice(0, 120))),
      15000,
    )
    timer.unref()
    pending.set(id, { resolve, reject, timer })
    proc.stdin.write(JSON.stringify({ id, op, window, code }) + '\n')
  })
const evalPage = (code, window) => call('eval', code, window)
const loaded = (name = 'main') => once(events, name, { signal: AbortSignal.timeout(30000) })
proc.stdin.on('error', () => {})
try {
  const suite = async () => {
    await loaded()
    await test({ evaluate: evalPage, loaded, call }, dir)
  }
  await Promise.race([
    suite(),
    done.then(([code]) => {
      throw Error('Desktop exited early, code ' + code)
    }),
  ])
} finally {
  if (proc.exitCode === null) {
    proc.stdin.end(JSON.stringify({ op: 'exit' }) + '\n')
    await Promise.race([done, wait(5000, undefined, { ref: false })])
    if (proc.exitCode === null) {
      proc.kill()
      await done
    }
  }
  io.close()
  if (
    path.basename(dir).startsWith('devharbor-ui-') &&
    path.dirname(dir) === path.resolve(process.env.DEVHARBOR_TMP || tmpdir())
  ) {
    await rm(dir, { recursive: true, force: true, maxRetries: 12, retryDelay: 220 })
  }
}
