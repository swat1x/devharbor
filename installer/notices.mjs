import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

// Include third-party notices once per distinct license text. Development,
// test and build dependencies are not shipped with the desktop program.
export function nativeNotices(args) {
  const read = (...cmd) => execFileSync('cargo', cmd, { encoding: 'utf8', maxBuffer: 24_000_000 })
  const host = execFileSync('rustc', ['-vV'], { encoding: 'utf8' })
    .match(/^host: (.+)$/m)[1]
    .trim()
  const metadata = JSON.parse(
    read('metadata', ...args, '--format-version', '1', '--filter-platform', host, '--offline'),
  )
  const names = new Set(
    read(
      'tree',
      ...args,
      '--offline',
      '--prefix',
      'none',
      '--edges',
      'normal',
      '--no-dedupe',
      '--format',
      '{p}',
    ).split(/\r?\n/),
  )
  const notices = new Map()
  const manifest = []
  for (const entry of metadata.packages) {
    const name = entry.name + ' v' + entry.version
    if (!names.has(name)) continue
    manifest.push(name + ' / ' + (entry.license || 'see notices'))
    const root = path.dirname(entry.manifest_path)
    for (const file of fs.readdirSync(root)) {
      if (!/^(?:license|licence|notice|copyright|copying)(?:[.\-_].*)?$/i.test(file)) continue
      const origin = path.join(root, file)
      if (!fs.statSync(origin).isFile()) continue
      const data = fs.readFileSync(origin, 'utf8').replace(/\r\n/g, '\n').trim()
      if (!notices.has(data)) notices.set(data, [])
      notices.get(data).push(name)
    }
  }
  if (manifest.length < 10) throw Error('Missing native dependency notices')
  return (
    manifest.join('\n') +
    '\n\n' +
    [...notices].map(([body, names]) => names.join(', ') + '\n\n' + body).join('\n\n')
  )
}
