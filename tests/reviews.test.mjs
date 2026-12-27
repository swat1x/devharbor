import test from 'node:test'
import assert from 'node:assert/strict'
import { ReviewQueue } from '../core/reviews.mjs'

test('Only an explicitly shown review at the head of the queue may be answered', async () => {
  const queue = new ReviewQueue(() => {})
  const first = queue.enqueue('start', 'first', [])
  const second = queue.enqueue('stop', 'second', [])
  const a = queue.snapshot.current.key
  assert.equal(queue.snapshot.count, 2)
  assert.equal(queue.answer(a, true), false)
  assert.ok(queue.shown(a))
  assert.ok(queue.answer(a, true))
  assert.equal(await first, true)
  const b = queue.snapshot.current.key
  assert.notEqual(a, b)
  assert.equal(queue.answer(a, true), false)
  assert.ok(queue.shown(b))
  assert.ok(queue.answer(b, false))
  await assert.rejects(second, /MCP_DECLINED/)
  assert.equal(queue.snapshot.count, 0)
})
test('MCP distinguishes waiting, manual review, closed app, disabled MCP and client cancellation', async () => {
  const queue = new ReviewQueue(() => {}, { waitMs: 30, reviewMs: 20 })
  await assert.rejects(queue.enqueue('start', 'A', []), /MCP_QUEUE_TIMEOUT/)
  const waiting = queue.enqueue('start', 'B', [])
  queue.shown(queue.snapshot.current.key)
  await assert.rejects(waiting, /MCP_TIMEOUT/)
  for (const reason of ['WINDOW_CLOSED', 'DISABLED', 'WINDOW_UNAVAILABLE']) {
    const results = [1, 2].map((n) => queue.enqueue('start', 'Test' + n, []))
    queue.close(reason)
    await Promise.all(results.map((p) => assert.rejects(p, new RegExp('MCP_' + reason))))
  }
  const controller = new AbortController()
  const cancel = queue.enqueue('stop', 'A', [], controller.signal)
  controller.abort()
  await assert.rejects(cancel, /MCP_CANCELLED/)
  assert.equal(queue.snapshot.count, 0)
})
