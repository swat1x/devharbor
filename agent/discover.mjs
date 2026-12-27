import fs from 'node:fs'
import path from 'node:path'
import { parseDocument } from 'yaml'
import { scan } from '../core/discover.mjs'
import { validate } from '../core/config.mjs'
import { fromPreset } from '../ui/presets.js'

function read(file) {
  const stat = fs.lstatSync(file)
  if (!stat.isFile() || stat.size > 1000000) throw Error('Not a regular file under 1 MB')
  return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')
}
function hostPort(entry) {
  if (entry && typeof entry === 'object') return Number(entry.published) || 0
  const parts = String(entry).split('/')[0].split(':')
  return parts.length > 1 ? Number(parts.at(-2)) || 0 : 0
}
// Discovery never executes commands, resolves Compose includes, or loads a .env file.
export function suggestProject(root) {
  if (!path.isAbsolute(root)) throw Error('Pass the absolute local project directory.')
  root = path.resolve(root)
  const name = path.basename(root)
  const manifest = path.join(root, 'devharbor.json')
  const notes = []
  if (fs.existsSync(manifest)) {
    const project = validate({ root, name, services: JSON.parse(read(manifest)) })
    for (const s of project.services) {
      if (Object.keys(s.env).length)
        notes.push(s.name + ': env values omitted. Import the manifest in DevHarbor to keep local values.')
      s.env = {}
    }
    return { project, source: 'devharbor.json', notes }
  }
  const folders = scan(root),
    services = []
  function append(item) {
    if (services.length >= 150) return
    const base = item.name.slice(0, 72)
    let candidate = base
    for (let n = 2; services.some((x) => x.name.toLowerCase() === candidate.toLowerCase()); n++)
      candidate = base + '-' + n
    services.push({ ...item, name: candidate })
  }
  for (const file of folders.flatMap((f) => f.composeFiles)) {
    try {
      const doc = parseDocument(read(path.join(root, file)), { logLevel: 'silent', merge: true })
      if (doc.errors.length) throw Error('YAML')
      const parsed = doc.toJS({ maxAliasCount: 25 })
      if (parsed?.include) notes.push(file + ': review included Compose files separately.')
      for (const [service, s] of Object.entries(parsed?.services || {})) {
        if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,80}$/.test(service) || !s || s.profiles) {
          notes.push(file + ': check optional or unsupported service ' + service)
          continue
        }
        const port =
          (Array.isArray(s.ports) ? s.ports : [])
            .map(hostPort)
            .find((n) => Number.isInteger(n) && n > 0 && n <= 65535) || 0
        append({ name: service, service, file, type: 'compose', preset: 'compose', port })
      }
    } catch {
      notes.push(file + ': inspect Compose manually. No variables or includes were evaluated.')
    }
  }
  for (const folder of folders) for (const kind of folder.detected) append(fromPreset(kind, folder, true))
  if (services.length === 150) notes.push('Reached the 150-service project limit.')
  if (!services.length) notes.push('No supported entry points found. Review the project scripts and README.')
  if (services.some((s) => s.type !== 'compose'))
    notes.push(
      'Check suggested commands, health paths and ports against the local development settings. Avoid starting the same service twice.',
    )
  return { project: validate({ name, root, services }), source: 'scan', notes }
}
