import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { scan } from '../core/discover.mjs'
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
