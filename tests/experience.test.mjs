import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { scan } from '../core/discover.mjs'
import { gitInfo, changeBranch, connectOrigin, webLinks } from '../core/git.mjs'
import { run } from '../core/system.mjs'
import { templates, commandFor, fromPreset } from '../ui/presets.js'
import { validate } from '../core/config.mjs'

function temp(t) {
  const dir = fs.mkdtempSync(path.join(process.env.DEVHARBOR_TMP || os.tmpdir(), 'harbor-test-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 4 }))
  return dir
}
test('detect and prepare frontend and Python projects without executing packages', (t) => {
  const root = temp(t)
  for (const dir of ['web', 'api', 'infra', 'node_modules']) fs.mkdirSync(path.join(root, dir))
  fs.writeFileSync(
    path.join(root, 'web', 'package.json'),
    JSON.stringify({
      scripts: { dev: 'vite', start: 'node index.js', 'unsafe & name': 'exit' },
      devDependencies: { vite: '*' },
    }),
  )
  fs.writeFileSync(path.join(root, 'web', 'pnpm-lock.yaml'), '')
  fs.writeFileSync(path.join(root, 'api', 'main.py'), 'from fastapi import FastAPI')
  fs.writeFileSync(path.join(root, 'infra', 'compose.yml'), 'services: {}')
  fs.writeFileSync(path.join(root, 'node_modules', 'main.py'), '')
  const folders = scan(root),
    web = folders.find((f) => f.dir === 'web'),
    api = folders.find((f) => f.dir === 'api')
  assert.equal(folders.length, 4)
  assert.deepEqual(web.scripts, ['dev', 'start'])
  assert.equal(fromPreset(web.detected[0], web, true).command, 'pnpm run dev')
  assert.equal(commandFor('node', web, { task: 'start', manager: 'npm' }), 'npm run start')
  assert.equal(api.detected[0], 'fastapi')
  assert.match(commandFor('fastapi', api, { port: 8123 }), /uvicorn main:app --reload --port 8123/)
  assert.equal(folders.flatMap((x) => x.composeFiles).length, 1)
  for (const kind of Object.keys(templates)) {
    const service = fromPreset(kind, web)
    service.name = 'test'
    if (kind === 'image') service.image = 'alpine'
    if (kind === 'custom') service.command = 'echo ok'
    const [normalized] = validate({ name: 'one', root, services: [{ ...service, label: 'Тест' }] }).services
    assert.equal(normalized.label, 'Тест')
    assert.equal(normalized.preset, kind)
  }
})
test('links strip credentials and parameters', () => {
  assert.deepEqual(webLinks('git@github.com:demo/name.git', 'feature/ui'), {
    repo: 'https://github.com/demo/name',
    branchUrl: 'https://github.com/demo/name/tree/feature/ui',
  })
  assert.equal(
    webLinks('https://user:secret@gitlab.com/other/example.git?token=redacted', 'main').branchUrl,
    'https://gitlab.com/other/example/-/tree/main',
  )
  assert.equal(webLinks('/local/folder', 'main').repo, undefined)
})
test('Git inspector, explicit origin and clean-only switching in a disposable repository', async (t) => {
  const cwd = temp(t)
  const git = (...args) => run('git', args, { cwd })
  await git('init', '-b', 'main')
  const initial = await gitInfo(cwd)
  assert.equal(initial.hasOrigin, false)
  assert.equal(initial.branch, 'main')
  await connectOrigin(cwd, 'https://github.com/example/demo.git')
  await assert.rejects(connectOrigin(cwd, 'https://github.com/example/project.git'))
  await git(
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.invalid',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '--allow-empty',
    '-m',
    'Initial',
  )
  await git('branch', 'topic')
  assert.equal((await changeBranch(cwd, 'topic')).branch, 'topic')
  fs.writeFileSync(path.join(cwd, 'unsaved.txt'), 'stay')
  await assert.rejects(changeBranch(cwd, 'main'))
  assert.equal((await gitInfo(cwd)).branch, 'topic')
})
