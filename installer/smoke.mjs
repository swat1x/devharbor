// Launch only in a clean, disposable runner. No user services or profiles are touched.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

if (process.env.GITHUB_ACTIONS !== 'true') throw Error('Use an isolated GitHub Actions runner')
const win = process.platform === 'win32'
const dir = path.join(
  win ? process.env.APPDATA : path.join(os.homedir(), 'Library/Application Support'),
  'DevHarbor',
)
assert.ok(!fs.existsSync(path.join(dir, 'projects.json')), 'Expected a clean runner')
const exe = path.resolve(process.argv[2])
const installed = path.resolve(path.dirname(exe), win ? 'resources/app' : '../Resources/app')
for (const part of [
  'tray.mjs',
  'tray.cjs',
  'dist/app.js',
  'dist/tray.html',
  'dist/skills/devharbor/SKILL.md',
  'dist/mcp.cjs',
]) {
  assert.ok(fs.existsSync(path.join(installed, part)), 'Missing ' + part)
}
const runtime = spawn(exe, [], { cwd: path.dirname(exe), stdio: 'inherit', windowsHide: true })
const client = new Client({ name: 'package-smoke', version: '1' })
const bridge = path.join(dir, 'bridge.json')
try {
  for (let n = 0; n < 100 && !fs.existsSync(bridge) && runtime.exitCode === null; n++) await delay(200)
  assert.ok(fs.existsSync(bridge), 'Packaged app did not create its local bridge')
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [path.join(installed, 'dist/mcp.cjs'), bridge],
    }),
  )
  const result = await client.callTool({ name: 'list_projects', arguments: {} })
  assert.ok(!result.isError)
  assert.deepEqual(JSON.parse(result.content[0].text), [])
  const tools = await client.listTools()
  assert.ok(tools.tools.some((x) => x.name === 'service_logs'))
  await delay(1100)
  assert.equal(runtime.exitCode, null)
  console.log('Packaged desktop launch and bundled MCP connection passed.')
} finally {
  await client.close().catch(() => {})
  if (runtime.exitCode === null) {
    const ended = once(runtime, 'exit')
    runtime.kill('SIGTERM')
    await Promise.race([ended, delay(4000, {}, { ref: false })])
    if (runtime.exitCode === null && !runtime.signalCode) runtime.kill('SIGKILL')
  }
}
