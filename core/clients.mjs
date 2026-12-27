import { t as tr } from './lang.mjs'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { promisify } from 'node:util'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'

const exec = promisify(execFile)
const clientNames = ['codex', 'claude']

function safeCopy(source, target) {
  const payload = fs.readFileSync(source)
  if (fs.existsSync(target)) {
    if (!fs.lstatSync(target).isFile()) throw Error(tr('Выберите обычный файл вместо символической ссылки'))
    if (fs.readFileSync(target).equals(payload)) return
  }
  fs.mkdirSync(path.dirname(target), { recursive: true })
  const tmp = target + '.' + randomUUID() + '.tmp'
  fs.writeFileSync(tmp, payload, { mode: 0o600, flag: 'wx' })
  fs.renameSync(tmp, target)
}

export function syncAdapter(base, dir) {
  const adapter = path.join(dir, 'mcp.cjs')
  safeCopy(path.join(base, 'dist', 'mcp.cjs'), adapter)
  return adapter
}

export function installSkill(client, base, env = process.env, home = os.homedir()) {
  if (!clientNames.includes(client)) throw Error(tr('Неизвестный клиент'))
  const config =
    client === 'codex'
      ? env.CODEX_HOME || path.join(home, '.codex')
      : env.CLAUDE_CONFIG_DIR || path.join(home, '.claude')
  const dest = path.join(config, 'skills', 'devharbor')
  const src = path.join(base, 'dist', 'skills', 'devharbor')
  if (fs.existsSync(dest) && !fs.lstatSync(dest).isDirectory())
    throw Error(tr('Проверьте папку навыка DevHarbor'))
  const target = path.join(dest, 'SKILL.md')
  if (
    fs.existsSync(target) &&
    !fs.readFileSync(target).equals(fs.readFileSync(path.join(src, 'SKILL.md'))) &&
    !fs.existsSync(path.join(dest, '.devharbor-managed'))
  )
    throw Error(tr('Уже есть пользовательский навык devharbor. Сохраните его под другим именем.'))
  safeCopy(path.join(src, 'SKILL.md'), target)
  if (client === 'codex')
    safeCopy(path.join(src, 'agents', 'openai.yaml'), path.join(dest, 'agents', 'openai.yaml'))
  if (!fs.existsSync(path.join(dest, '.devharbor-managed')))
    fs.writeFileSync(path.join(dest, '.devharbor-managed'), 'DevHarbor\n', { flag: 'wx' })
  return dest
}

// Use each client's registration command so unrelated settings are preserved.
// Resolve npm shims directly on Windows, with no interpolation through cmd.
function launcher(client) {
  if (process.platform === 'win32') {
    const pkg =
      client === 'codex'
        ? ['@openai', 'codex', 'bin', 'codex.js']
        : ['@anthropic-ai', 'claude-code', 'cli.js']
    for (const dir of (process.env.PATH || '').split(path.delimiter)) {
      if (!path.isAbsolute(dir)) continue
      const program = path.join(dir, client + '.exe')
      if (fs.existsSync(program)) return [program]
      const entry = path.join(dir, 'node_modules', ...pkg)
      if (fs.existsSync(entry)) return ['node', entry]
    }
  }
  return [client]
}

export async function connectClient(client, base, dir) {
  if (!clientNames.includes(client)) throw Error(tr('Неизвестный клиент'))
  const [cmd, ...prefix] = launcher(client)
  const options = { windowsHide: true, timeout: 30000, cwd: dir, maxBuffer: 256000 }
  const run = (args) => exec(cmd, [...prefix, ...args], options)
  try {
    const { stdout } = await exec('node', ['--version'], options)
    if (parseInt(stdout.slice(1)) < 22) throw Error()
    await run(['--version'])
  } catch {
    throw Error(
      tr('Для подключения установите Node.js 22+ и CLI выбранного клиента. Затем перезапустите DevHarbor.'),
    )
  }
  const adapter = syncAdapter(base, dir)
  const connection = path.join(dir, 'bridge.json')
  let current
  try {
    current = (await run(['mcp', 'get', 'devharbor'])).stdout
  } catch (e) {
    if (
      !/no mcp server|not found|does not exist|not configured/i.test(
        String(e.stderr) + ' ' + String(e.stdout),
      )
    )
      throw Error(tr('Не удалось проверить настройки MCP клиента.'))
  }
  if (current && !current.replaceAll('\\\\', '\\').includes(adapter))
    throw Error(tr('Имя devharbor уже занято в клиенте. Проверьте конфигурацию MCP.'))
  const skill = installSkill(client, base)
  if (!current) {
    try {
      await run([
        'mcp',
        'add',
        ...(client === 'claude' ? ['--scope', 'user'] : []),
        'devharbor',
        '--',
        'node',
        adapter,
        connection,
      ])
    } catch {
      throw Error(tr('Навык сохранён. Зарегистрируйте MCP вручную по инструкции ниже.'))
    }
  }
  return { skill, adapter, connection }
}
