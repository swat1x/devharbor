import { t as tr } from './lang.mjs'
import { run } from './system.mjs'
const git = (cwd, ...args) =>
  run('git', ['--no-optional-locks', ...args], { cwd, timeout: 8000, env: { GIT_TERMINAL_PROMPT: '0' } })
export function webLinks(remote, branch) {
  try {
    const url = new URL(remote.replace(/^(?:[^/@:\s]+@)?([\w.-]+):([^/].*)$/, 'https://$1/$2'))
    if (!['ssh:', 'https:', 'http:'].includes(url.protocol)) return {}
    const host = url.hostname.toLowerCase()
    const base =
      'https://' +
      host +
      (url.protocol === 'https:' && url.port ? ':' + url.port : '') +
      url.pathname.replace(/\/$/, '').replace(/\.git$/, '')
    const prefix =
      host === 'github.com'
        ? '/tree/'
        : host === 'bitbucket.org'
          ? '/src/'
          : host.includes('gitlab')
            ? '/-/tree/'
            : null
    return {
      repo: base,
      branchUrl:
        prefix && branch ? base + prefix + branch.split('/').map(encodeURIComponent).join('/') : null,
    }
  } catch {
    return {}
  }
}
export async function gitInfo(root) {
  const check = (...args) => git(root, ...args).catch(() => '')
  if ((await check('rev-parse', '--is-inside-work-tree')) !== 'true')
    throw Error(tr('Это не рабочая папка Git или Git недоступен.'))
  const [branch, lines, commit, changes, origin, upstream] = await Promise.all([
    check('branch', '--show-current'),
    check('for-each-ref', '--sort=-committerdate', '--format=%(refname:short)', 'refs/heads/'),
    check('log', '-1', '--format=%h%n%cs%n%s'),
    git(root, 'status', '--porcelain=v1', '-z', '--untracked-files=normal').catch(() => null),
    check('remote', 'get-url', 'origin'),
    check('rev-parse', '--abbrev-ref', '@' + '{upstream}'),
  ])
  const [hash, date, subject] = commit.split('\n')
  const changed = changes === null ? null : changes.split('\0').filter(Boolean).length
  return {
    branch,
    branches: lines.split('\n').filter(Boolean),
    hash,
    date,
    subject,
    changed,
    upstream,
    hasOrigin: !!origin,
    ...webLinks(origin, hash ? branch : null),
  }
}
export async function connectOrigin(root, address) {
  const current = await gitInfo(root)
  if (current.hasOrigin) throw Error(tr('Для этого проекта origin уже настроен'))
  const top = await git(root, 'rev-parse', '--show-toplevel')
  const { realpathSync } = await import('node:fs')
  if (realpathSync.native(top) !== realpathSync.native(root))
    throw Error(tr('Откройте корневую папку Git для настройки origin'))
  const url = new URL(address)
  if (
    url.protocol !== 'https:' ||
    url.search ||
    url.hash ||
    url.username ||
    url.password ||
    url.pathname === '/' ||
    !/^https:\/\/[^@?#\s\\]+$/.test(address)
  )
    throw Error(tr('Укажите HTTPS-адрес репозитория без пароля и параметров'))
  await git(root, 'remote', 'add', 'origin', url.href)
}
export async function changeBranch(root, name) {
  const info = await gitInfo(root)
  if (info.changed !== 0) throw Error(tr('Сначала сохраните изменения в Git. Автоматический stash отключён.'))
  if (!info.branches.includes(name) || name.startsWith('-'))
    throw Error(tr('Выберите существующую локальную ветку'))
  await git(root, 'switch', '--no-guess', '--', name)
  return gitInfo(root)
}
