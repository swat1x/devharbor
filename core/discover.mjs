import fs from 'node:fs'
import path from 'node:path'
import { win } from './config.mjs'
const ignore = new Set([
  'node_modules',
  'build',
  'coverage',
  'target',
  'dist',
  'vendor',
  'venv',
  'out',
  'env',
  '__pycache__',
])
const allowed = /^[\w][\w:.-]*$/
const source = /^[\w][\w.-]*$/
export function inspectFolder(root, dir = '.') {
  const folder = path.resolve(root, dir)
  let entries
  try {
    entries = fs.readdirSync(folder, { withFileTypes: true })
  } catch {
    return null
  }
  const files = entries.filter((x) => x.isFile()).map((x) => x.name)
  const read = (file) => {
    try {
      if (files.includes(file) && fs.statSync(path.join(folder, file)).size < 1000000)
        return fs.readFileSync(path.join(folder, file), 'utf8').replace(/^\uFEFF/, '')
    } catch {}
    return ''
  }
  let pkg = {}
  try {
    pkg = JSON.parse(read('package.json')) || {}
  } catch {}
  const has = (name) => files.includes(name)
  const scripts = Object.keys(pkg.scripts || {}).filter(
    (x) => allowed.test(x) && typeof pkg.scripts[x] === 'string',
  )
  const manager =
    ['pnpm', 'yarn', 'bun', 'npm'].find((m) => String(pkg.packageManager || '').startsWith(m + '@')) ||
    (has('pnpm-lock.yaml')
      ? 'pnpm'
      : has('yarn.lock')
        ? 'yarn'
        : has('bun.lock') || has('bun.lockb')
          ? 'bun'
          : 'npm')
  const deps = { ...pkg.dependencies, ...pkg.devDependencies }
  const web = ['nuxt', 'next', 'vite', 'react', 'vue', '@angular/core', '@sveltejs/kit'].find((k) =>
    Object.hasOwn(deps, k),
  )
  const composeFiles = files
    .filter((n) => /^(docker-)?compose\.ya?ml$/i.test(n))
    .map((n) => path.join(dir, n))
  const jsFiles = files.filter((n) => source.test(n) && /\.[cm]?js$/.test(n))
  const pythonFiles = files.filter((n) => source.test(n) && /\.py$/.test(n))
  const pythonEntry = ['main.py', 'app.py', 'server.py'].find(has) || pythonFiles[0]
  const jsEntry = ['server.mjs', 'index.js', 'server.js', 'app.js', 'index.mjs'].find(has) || jsFiles[0]
  const venv = ['.venv', 'venv']
    .map((n) => (win ? n + '\\Scripts\\python.exe' : './' + n + '/bin/python'))
    .find((n) => fs.existsSync(path.join(folder, n)))
  const py = venv || (win ? 'python' : 'python3')
  const pythonHints = [
    read('requirements.txt'),
    read('pyproject.toml'),
    pythonEntry ? read(pythonEntry) : '',
  ].join('\n')
  function wrapper(binary, fallback) {
    if (has(binary)) return win ? binary : './' + binary
    if (dir !== '.' && fs.existsSync(path.resolve(folder, '..', binary))) return path.join('..', binary)
    return fallback
  }
  const gradle = wrapper(win ? 'gradlew.bat' : 'gradlew', 'gradle')
  const mvn = wrapper(win ? 'mvnw.cmd' : 'mvnw', 'mvn')
  const springBuild = has('pom.xml') ? 'maven' : 'gradle'
  const title = path.basename(folder)
  const name =
    String(pkg.name || title)
      .split('/')
      .pop()
      .replace(/[^a-zA-Z0-9_.-]+/g, '-')
      .replace(/^[^a-z0-9]+/i, '')
      .slice(0, 65) || 'service'
  const run = ['dev', 'start', 'serve', 'start:dev', 'preview'].find((x) => scripts.includes(x))
  const detected = []
  if (run) detected.push(web === 'nuxt' ? 'nuxt' : web === 'next' ? 'next' : web ? 'vite' : 'node')
  else if (jsEntry && ['server.mjs', 'server.js', 'app.js', 'index.js', 'index.mjs'].includes(jsEntry))
    detected.push('js')
  if (has('manage.py')) detected.push('django')
  else if (/fastapi/i.test(pythonHints)) detected.push('fastapi')
  else if (/flask/i.test(pythonHints)) detected.push('flask')
  else if (pythonEntry && ['main.py', 'app.py', 'server.py'].includes(pythonEntry)) detected.push('python')
  if (
    ['build.gradle', 'build.gradle.kts', 'pom.xml'].some((file) =>
      /spring-boot|org\.springframework\.boot/.test(read(file)),
    )
  )
    detected.push('spring')
  if (has('go.mod')) detected.push('go')
  if (files.some((n) => n.endsWith('.csproj'))) detected.push('dotnet')
  return {
    name,
    title,
    dir,
    detected,
    composeFiles,
    manager,
    scripts,
    run,
    pythonFiles,
    jsFiles,
    pythonEntry,
    jsEntry,
    py,
    gradle,
    mvn,
    springBuild,
  }
}
export function scan(root) {
  const folders = [],
    queue = ['.']
  for (let i = 0; i < queue.length && i < 70; i++) {
    const dir = queue[i]
    const found = inspectFolder(root, dir)
    if (!found) continue
    if (dir === '.' || found.detected.length || found.composeFiles.length || found.scripts.length)
      folders.push(found)
    if (
      dir === '.' ||
      ['apps', 'services', 'packages', 'backend', 'frontend', 'src', 'examples', 'modules'].includes(
        dir.toLowerCase(),
      )
    ) {
      const entries = fs.readdirSync(path.join(root, dir), { withFileTypes: true })
      for (const e of entries)
        if (e.isDirectory() && !e.name.startsWith('.') && !ignore.has(e.name) && queue.length < 70)
          queue.push(path.join(dir, e.name))
    }
  }
  return folders
}
