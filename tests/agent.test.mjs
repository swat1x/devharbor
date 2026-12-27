import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { suggestProject } from '../agent/discover.mjs'
import { logExcerpt } from '../core/logs.mjs'
import { installSkill, syncAdapter } from '../core/clients.mjs'

const folder = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'harbor-agent-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}
test('Static discovery finds four Compose services and package scripts without executing them', (t) => {
  const root = folder(t)
  fs.writeFileSync(
    path.join(root, 'compose.yml'),
    `services:
  db:
    image: postgres:17-alpine
    environment:
      POSTGRES_PASSWORD: hidden-value
    ports:
      - "127.0.0.1:5532:5432"
  cache:
    image: redis
    ports:
      - target: 6379
        published: "6380"
  api: { build: ./api }
  web: { build: ./web }
  backup: { image: alpine, profiles: ["maintenance"] }
`,
  )
  fs.writeFileSync(
    path.join(root, 'package.json'),
    JSON.stringify({
      name: 'web',
      scripts: { dev: `node -e "require('node:fs').writeFileSync('ran','yes')"` },
      dependencies: { vite: '*' },
    }),
  )
  const { project, notes } = suggestProject(root)
  assert.equal(project.services.length, 5)
  assert.deepEqual(
    project.services.map((s) => s.name),
    ['db', 'cache', 'api', 'web', 'web-2'],
  )
  assert.deepEqual(
    project.services.slice(0, 2).map((s) => s.port),
    [5532, 6380],
  )
  assert.equal(project.services.at(-1).command, 'npm run dev')
  assert.match(notes.join(' '), /backup/)
  assert.doesNotMatch(JSON.stringify(project), /hidden-value/)
  assert.equal(fs.existsSync(path.join(root, 'ran')), false)
})
test('MCP log excerpts have line and character limits and mask values and common secrets', () => {
  const raw =
    'obsolete\nhttps://person:hunter2@localhost/\nAUTHORIZATION: Bearer token123\n{"password": "top-secret"}\nPrivate: xYz-123\n'
  const result = logExcerpt(raw, 4, { services: [{ env: { AUTH: 'xYz-123' } }] })
  assert.ok(result.truncated)
  assert.doesNotMatch(result.text, /obsolete|person|hunter2|token123|top-secret|xYz-123/)
  assert.match(result.text, /localhost/)
  assert.equal(logExcerpt('m'.repeat(25000), 10, { services: [] }).text.length, 24000)
})
test('Client setup only writes its own skill and uses a stable adapter path', (t) => {
  const home = folder(t)
  const base = process.cwd()
  for (const client of ['claude', 'codex']) {
    const dir = installSkill(client, base, {}, home)
    assert.ok(fs.existsSync(path.join(dir, 'SKILL.md')))
    assert.equal(installSkill(client, base, {}, home), dir)
    assert.equal(fs.existsSync(path.join(dir, 'agents/openai.yaml')), client === 'codex')
  }
  assert.throws(() => installSkill('something', base, {}, home))
  const target = path.join(home, '.codex', 'skills', 'devharbor')
  fs.unlinkSync(path.join(target, '.devharbor-managed'))
  fs.writeFileSync(path.join(target, 'SKILL.md'), 'custom instructions')
  assert.throws(() => installSkill('codex', base, {}, home))
  assert.equal(fs.readFileSync(path.join(target, 'SKILL.md'), 'utf8'), 'custom instructions')
  assert.equal(syncAdapter(base, home), path.join(home, 'mcp.cjs'))
})
