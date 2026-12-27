import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { groupsOf, editTabs, normalizeGroups } from '../core/groups.mjs'
import { Engine } from '../core/engine.mjs'
import { combinedTone, serviceTone, summarize } from '../core/summary.mjs'

test('Existing projects acquire ordered tabs, including explicit empty ones, without deleting services', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'harbor-tabs-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const engine = new Engine(dir)
  const id = await engine.save({
    name: 'Test',
    root: dir,
    services: ['Api', 'Web', 'Web'].map((group, i) => ({
      type: 'process',
      name: 's' + i,
      command: 'echo ' + i,
      group,
    })),
  })
  const original = engine.project(id)
  const op = (type, tab, target, names) => engine.tabs(id, { type, tab, target, names })
  assert.deepEqual(groupsOf(original), ['Api', 'Web'])
  op('create', 'Jobs')
  op('order', 'Jobs', 0)
  op('rename', 'Web', 'UI')
  assert.throws(() => op('create', 'uI'))
  assert.throws(() => op('rename', 'Api', 'Все'))
  assert.throws(() => op('delete', 'UI', 'UI'))
  assert.throws(() => op('move', null, 'Jobs', ['missing']))
  assert.deepEqual(engine.project(id).groups, ['Jobs', 'Api', 'UI'])
  op('members', 'Jobs', null, ['s2', 's0'])
  op('members', 'Jobs', null, ['s0'])
  op('delete', 'UI', 'Api')
  assert.deepEqual(
    engine.project(id).services.map((s) => s.group),
    ['Jobs', 'Api', ''],
  )
  op('move', null, 'Api', ['s0'])
  await engine.save({ ...engine.project(id), groups: undefined, name: 'Updated' }, id)
  const restored = new Engine(dir).project(id)
  assert.deepEqual(restored.groups, ['Jobs', 'Api'])
  assert.deepEqual(
    restored.services.map((s) => s.group),
    ['Api', 'Api', ''],
  )
  assert.deepEqual(
    restored.services.map(({ group, ...s }) => s),
    original.services.map(({ group, ...s }) => s),
  )
})
test('Legacy tab names differing only in case are merged and reserved service views protected', () => {
  const normalized = normalizeGroups({ services: [{ group: 'A' }, { group: 'a' }, { group: '' }] })
  assert.deepEqual(normalized.groups, ['A'])
  assert.equal(normalized.services[1].group, 'A')
  assert.throws(() => editTabs(normalized, { type: 'members', tab: '', names: [] }))
  assert.throws(() => editTabs(normalized, { type: 'create', tab: '    ' }))
  assert.throws(() => editTabs(normalized, { type: 'order', tab: 'A', target: 7 }))
})
test('Project health accounts for partial outages, startup and all services stopped', () => {
  for (const [tones, expected] of [
    [[], 'grey'],
    [['grey', 'grey'], 'grey'],
    [['green', 'grey'], 'amber'],
    [['green', 'green'], 'green'],
    [['amber', 'amber'], 'amber'],
    [['red', 'green'], 'amber'],
    [['red', 'red'], 'red'],
    [['red', 'grey'], 'amber'],
  ])
    assert.equal(combinedTone(tones), expected)
  const alive = { state: 'running', active: true, port: 8081, open: true }
  assert.equal(serviceTone(alive), 'green')
  assert.equal(serviceTone({ ...alive, health: 'unhealthy' }), 'red')
  assert.equal(serviceTone({ ...alive, health: 'starting' }), 'amber')
  assert.equal(serviceTone({ ...alive, bad: true, health: 'DOWN' }), 'red')
  assert.equal(serviceTone({ ...alive, open: false }), 'amber')
  assert.equal(serviceTone({ state: 'unknown' }), 'red')
  assert.equal(serviceTone({ state: 'external' }), 'amber')
  const result = summarize(
    { services: [{ name: 'a', command: 'private', env: { TEST: 'hidden' } }, { name: 'b' }] },
    {
      states: [
        { ...alive, name: 'a', detail: 'private' },
        { state: 'stopped', name: 'b' },
      ],
    },
  )
  assert.equal(result.tone, 'amber')
  assert.equal(result.active, 1)
  assert.doesNotMatch(JSON.stringify(result), /hidden|private/)
})
