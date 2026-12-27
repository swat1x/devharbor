import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { createServer } from 'node:http'
import { Engine, container } from '../core/engine.mjs'
import { validate } from '../core/config.mjs'
import { probe, delay, run, clone } from '../core/system.mjs'
import { bridge } from '../core/bridge.mjs'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

const setup = (t) => {
  const root = fs.mkdtempSync(path.join(process.env.DEVHARBOR_TMP || os.tmpdir(), 'devharbor-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 4 }))
  return new Engine(root, () => ({ projects: [], interval: 5, mcp: true }))
}
const listen = async (t) => {
  const server = createServer((_, res) => {
    res.statusCode = 503
    res.end('{"status":"DOWN"}')
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  return server.address().port
}
test('validate and reject unsafe configuration', async (t) => {
  const e = setup(t)
  const s = { name: 'foo', type: 'process', command: 'echo hi' }
  for (const row of [
    { ...s, port: 68000 },
    { ...s, name: '../foo' },
    { ...s, port: 80, health: '//example.org' },
    s,
  ])
    assert.throws(() => validate({ root: e.dir, name: 'test', services: [s, row] }))
  await assert.rejects(clone('https://user:pass@github.com/org/repo', e.dir))
  await assert.rejects(clone('file:///etc', e.dir))
})
test('unhealthy listener remains external and is never terminated', async (t) => {
  const e = setup(t),
    port = await listen(t)
  const s = { name: 'test', type: 'spring', port, command: 'exit 1', health: '/actuator/health' }
  const id = await e.save({ name: 'External', root: e.dir, services: [s] })
  const state = (await e.status(id)).states[0]
  assert.equal(state.state, 'external')
  assert.equal(state.health, 'DOWN')
  assert.ok(state.bad)
  await assert.rejects(e.action(id, 'start'), /занят/)
  await e.action(id, 'stop')
  assert.ok((await probe(port)).open)
})
test('process launch, env, logs, recovery, restart, stop', async (t) => {
  const e = setup(t)
  fs.writeFileSync(
    path.join(e.dir, 'test.cjs'),
    `const server=require('node:http').createServer((req,res)=>res.end(JSON.stringify({status:'UP'})));server.listen(0,'127.0.0.1',()=>console.log(process.env.TEXT,server.address().port))`,
  )
  const s = { name: 'test', type: 'process', command: 'node test.cjs', env: { TEXT: 'hello' } }
  const id = await e.save({ name: 'Test', root: e.dir, services: [s] })
  const restored = new Engine(e.dir)
  try {
    await e.action(id, 'start')
    await delay(350)
    const first = (await restored.status(id)).states[0]
    assert.equal(first.state, 'running')
    assert.ok(Math.abs(Date.now() - first.since) < 10000)
    const log = await e.logs(id, s.name)
    assert.match(log, /hello \d+/)
    const port = Number(log.split(' ')[1])
    assert.equal((await probe(port, '/health')).health, 'UP')
    await assert.rejects(e.save(null, id, true), /остановите/)
    await restored.action(id, 'restart')
    assert.notEqual((await e.status(id)).states[0].pid, first.pid)
    assert.equal((await probe(port)).open, false)
  } finally {
    await restored.action(id, 'stop')
  }
  assert.equal((await restored.status(id)).states[0].state, 'stopped')
})
test('real MCP stdio transport, approval and masked env', async (t) => {
  const e = setup(t)
  let allow = false
  const server = await bridge(e, async () => allow)
  const client = new Client({ name: 'test', version: '1' })
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.resolve('dist/mcp.cjs'), path.join(e.dir, 'bridge.json')],
  })
  try {
    await client.connect(transport)
    assert.deepEqual((await client.listTools()).tools.map((x) => x.name).sort(), [
      'configure_project',
      'control_services',
      'discover_project',
      'list_projects',
      'project_status',
      'service_logs',
    ])
    const args = {
      name: 'test',
      root: e.dir,
      services: [{ name: 'a', command: 'echo hello', type: 'process', env: { X: 'secret' } }],
    }
    const tool = (name, args = {}) => client.callTool({ name, arguments: args })
    assert.ok((await tool('configure_project', args)).isError)
    allow = true
    const created = await tool('configure_project', args)
    assert.ok(!created.isError, created.content[0].text)
    const projectId = JSON.parse(created.content[0].text).id
    const paths = e.paths(e.project(projectId), { name: 'a' })
    fs.mkdirSync(paths.dir, { recursive: true })
    fs.writeFileSync(paths.log, 'first line\nTest value secret\nAuthorization: Bearer abc.d.123\n')
    const logs = await tool('service_logs', { projectId, name: 'a', lines: 2 })
    assert.ok(!logs.isError, logs.content[0].text)
    assert.doesNotMatch(logs.content[0].text, /first line|secret|abc.d.123/)
    assert.match(logs.content[0].text, /Test value/)
    const suggestion = await tool('discover_project', { root: path.resolve('examples/health-lab') })
    assert.ok(!suggestion.isError, suggestion.content[0].text)
    assert.equal(JSON.parse(suggestion.content[0].text).project.services[0].health, '/health')
    const result = await tool('list_projects')
    assert.doesNotMatch(result.content[0].text, /secret/)
    assert.match(result.content[0].text, /\*\*\*/)
    assert.match((await tool('project_status', { projectId })).content[0].text, /stopped/)
    allow = false
    assert.match((await tool('service_logs', { projectId, name: 'a' })).content[0].text, /MCP_DECLINED/)
    assert.ok((await tool('control_services', { projectId, operation: 'start' })).isError)
  } finally {
    await client.close()
    server.close()
  }
})
test('health lab keeps the same PID across UP, DOWN and recovery', async (t) => {
  const engine = setup(t)
  const root = path.resolve('examples/health-lab')
  const services = JSON.parse(fs.readFileSync(path.join(root, 'devharbor.json'), 'utf8'))
  const [service] = services
  assert.equal(String(service.port), service.env.PORT)
  const server = createServer()
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  await new Promise((resolve) => server.close(resolve))
  service.port = port
  service.env.PORT = String(port)
  const id = await engine.save({ root, name: 'Health Lab', services })
  const state = async () => (await engine.status(id)).states[0]
  try {
    await engine.action(id, 'start')
    let active = await state()
    for (let i = 0; !active.open && i < 30; i++) {
      await delay(100)
      active = await state()
    }
    assert.equal(active.health, 'UP')
    for (const expected of ['DOWN', 'UP']) {
      const response = await fetch('http://127.0.0.1:' + port + '/toggle', {
        method: 'POST',
        redirect: 'manual',
      })
      assert.equal(response.status, 303)
      const row = await state()
      assert.equal(row.state, 'running')
      assert.equal(row.pid, active.pid)
      assert.equal(row.open, true)
      assert.equal(row.health, expected)
      assert.equal(row.bad, expected === 'DOWN')
    }
  } finally {
    await engine.action(id, 'stop')
  }
})
test('private hooks and runtime files remain outside the project', async (t) => {
  const original = setup(t)
  const root = path.join(original.dir, 'demo')
  fs.mkdirSync(root)
  const hooks = path.join(original.dir, 'hooks')
  fs.mkdirSync(hooks)
  fs.writeFileSync(
    path.join(hooks, 'init.mjs'),
    "import fs from 'node:fs';fs.writeFileSync(new URL('./ran',import.meta.url),process.argv[3])",
  )
  fs.writeFileSync(
    path.join(original.dir, 'profiles.json'),
    JSON.stringify([{ root, runtime: { version: 'test', folder: 'local-state' } }]),
  )
  const engine = new Engine(original.dir)
  const id = await engine.save({
    root,
    name: 'Local',
    services: [
      { name: 'example', type: 'process', command: 'node -e "setInterval(()=>{},1000)"', prepare: 'init' },
    ],
  })
  try {
    await engine.action(id, 'start')
    assert.equal(fs.readFileSync(path.join(hooks, 'ran'), 'utf8'), 'example')
    assert.equal((await engine.status(id)).states[0].state, 'running')
    assert.equal(
      JSON.parse(fs.readFileSync(path.join(root, 'local-state', 'example.json'), 'utf8')).Stack,
      'test',
    )
  } finally {
    await engine.action(id, 'stop')
  }
})
test('isolated Compose and Docker image lifecycle', { skip: !process.env.DEVHARBOR_DOCKER }, async (t) => {
  const engine = setup(t)
  const name = 'devharbortest' + Date.now()
  fs.writeFileSync(
    path.join(engine.dir, 'compose.yaml'),
    `name: ${name}
services:
  probe:
    image: alpine:3.22
    command: sh -c 'echo ready && sleep 180'
    healthcheck:
      test: ["CMD", "true"]
      interval: 1s
`,
  )
  const id = await engine.save({
    name,
    root: engine.dir,
    services: [
      { type: 'compose', file: 'compose.yaml', name: 'probe' },
      { type: 'image', image: 'nginx:stable-alpine', name: 'web' },
    ],
  })
  try {
    await engine.action(id, 'start')
    const rows = (await engine.status(id)).states
    assert.equal(rows[0].health, 'healthy')
    assert.ok(rows.every((x) => x.active))
    assert.match(await engine.logs(id, 'probe'), /ready/)
    await engine.action(id, 'stop')
    assert.ok((await engine.status(id)).states.every((x) => !x.active))
  } finally {
    await run('docker', ['compose', 'down'], { cwd: engine.dir })
    await run('docker', ['rm', '-f', container(engine.project(id), engine.project(id).services[1])]).catch(
      () => {},
    )
  }
})
