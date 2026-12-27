import { t as tr } from './lang.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { normalizeGroups } from './groups.mjs'

export const win = process.platform === 'win32'
export const id = () => randomUUID()
const token = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,80}$/
const str = (x) => (typeof x === 'string' ? x.trim() : '')
function assert(ok, msg) {
  if (!ok) throw Error(msg)
}
export function validate(data) {
  const root = str(data.root)
  assert(path.isAbsolute(root) && fs.statSync(root).isDirectory(), tr('Выберите существующую папку проекта'))
  assert(str(data.name), tr('Укажите имя проекта'))
  assert(
    Array.isArray(data.services) && data.services.length <= 150,
    tr('Укажите массив services (до 150 сервисов)'),
  )
  const seen = new Set()
  const services = data.services.map((s) => {
    const name = str(s.name),
      type = str(s.type),
      port = Number(s.port || 0),
      env = {}
    assert(
      token.test(name) && !seen.has(name.toLowerCase()),
      tr('Имя сервиса должно быть уникальным. Используйте латиницу, цифры, дефис, точку и _'),
    )
    seen.add(name.toLowerCase())
    assert(
      ['compose', 'image', 'spring', 'process'].includes(type),
      `${tr('Неизвестный тип сервиса')} ` + name,
    )
    assert(Number.isInteger(port) && port >= 0 && port <= 65535, `${tr('Недопустимый порт')} ` + name)
    assert(!s.env || (typeof s.env === 'object' && !Array.isArray(s.env)), tr('env должен быть объектом'))
    for (const [k, v] of Object.entries(s.env || {})) {
      assert(
        /^[a-zA-Z_]\w*$/.test(k) && k !== '__proto__' && typeof v === 'string' && !v.includes('\0'),
        `${tr('Недопустимая переменная')} ` + k,
      )
      env[k] = v
    }
    const health = str(s.health)
    assert(
      !health || (port && /^\/(?!\/)[^\s\\#]*$/.test(health)),
      tr('Для HTTP-проверки укажите порт и путь от /'),
    )
    const row = {
      name,
      type,
      group:
        s.group === ''
          ? ''
          : str(s.group) || (['compose', 'image'].includes(type) ? tr('Инфраструктура') : 'Backend'),
      description: str(s.description),
      port,
      health,
      env,
    }
    if (type === 'compose') {
      row.file = str(s.file)
      row.service = str(s.service) || name
      assert(row.file && token.test(row.service), tr('Нужны файл Compose и имя сервиса'))
    } else if (type === 'image') {
      row.image = str(s.image)
      row.target = Number(s.target || port)
      assert(/^[a-zA-Z0-9][a-zA-Z0-9.:@/_-]*$/.test(row.image), tr('Неверное имя образа'))
      assert(
        !port || (Number.isInteger(row.target) && row.target > 0 && row.target <= 65535),
        tr('Укажите порт контейнера'),
      )
    } else {
      row.dir = str(s.dir) || '.'
      row.command = str(s.command)
      assert(row.command && !row.command.includes('\0'), `${tr('Укажите команду запуска')} ` + name)
      if (s.prepare) {
        assert(
          typeof s.prepare === 'string' && token.test(s.prepare),
          tr('Недопустимое имя подготовительного скрипта'),
        )
        row.prepare = s.prepare
      }
    }
    if (str(s.label)) row.label = str(s.label).slice(0, 100)
    if (str(s.preset) && token.test(s.preset)) row.preset = str(s.preset)
    return row
  })
  return normalizeGroups({ name: str(data.name), root: path.resolve(root), groups: data.groups, services })
}

export function write(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file + '.tmp', JSON.stringify(data, null, 2), { mode: 0o600 })
  fs.renameSync(file + '.tmp', file)
}
export function load(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
  } catch (e) {
    if (e.code === 'ENOENT') return fallback
    throw e
  }
}
export function initial() {
  return { projects: [], interval: 5, mcp: true, closeToTray: true, language: 'auto' }
}
