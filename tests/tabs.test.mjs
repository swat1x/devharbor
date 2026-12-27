import { test } from 'node:test'
import assert from 'node:assert/strict'
import { groupsOf, editTabs, normalizeGroups } from '../core/groups.mjs'
import { combinedTone, serviceTone, summarize } from '../core/summary.mjs'

test('Tab memberships keep launch order in the renderer', () => {
  const p = normalizeGroups({ services: ['Api', 'Web', 'Web'].map((group, i) => ({ name: 's' + i, group })) })
  assert.deepEqual(groupsOf(p), ['Api', 'Web'])
  const next = editTabs(p, { type: 'create', tab: 'Jobs', names: ['s0', 's2'] })
  assert.deepEqual(
    next.services.map((s) => s.name),
    ['s0', 's1', 's2'],
  )
  assert.deepEqual(
    next.services.map((s) => s.group),
    ['Jobs', 'Web', 'Jobs'],
  )
  assert.deepEqual(
    p.services.map((s) => s.group),
    ['Api', 'Web', 'Web'],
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
