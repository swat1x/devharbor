import { t as tr } from './lang.mjs'
import { randomUUID } from 'node:crypto'

export function reviewFailure(code) {
  const messages = {
    DECLINED: tr('Пользователь отклонил запрос в DevHarbor.'),
    TIMEOUT: tr('Время ручного подтверждения истекло. Ответ не получен.'),
    QUEUE_TIMEOUT: tr('Время ожидания в очереди истекло. Запрос не был показан.'),
    WINDOW_CLOSED: tr('Приложение DevHarbor закрыто до подтверждения.'),
    WINDOW_UNAVAILABLE: tr('Окно DevHarbor недоступно. Откройте приложение.'),
    DISABLED: tr('MCP отключён в настройках DevHarbor.'),
    CANCELLED: tr('Клиент отменил запрос до подтверждения.'),
    CHANGED: tr('Проект изменился за время ожидания. Заново прочитайте список проектов.'),
  }
  return Error('[MCP_' + code + '] ' + messages[code])
}

// Only the first item can be presented and answered. Waiting for an editor or
// a previous decision does not consume any of the time for manual review.
export class ReviewQueue {
  constructor(notify, { waitMs = 480000, reviewMs = 300000 } = {}) {
    this.notify = notify
    this.waitMs = waitMs
    this.reviewMs = reviewMs
    this.items = []
  }
  get snapshot() {
    return { current: this.items[0]?.request || null, count: this.items.length }
  }
  enqueue(label, project, data, signal) {
    if (signal?.aborted) return Promise.reject(reviewFailure('CANCELLED'))
    return new Promise((resolve, reject) => {
      const item = {
        request: { key: randomUUID(), label, project, data },
        resolve,
        reject,
        shown: false,
        signal,
      }
      item.cancel = () => this.finish(item, 'CANCELLED')
      signal?.addEventListener('abort', item.cancel, { once: true })
      item.timer = setTimeout(() => this.finish(item, 'QUEUE_TIMEOUT'), this.waitMs)
      this.items.push(item)
      this.notify(this.snapshot)
    })
  }
  shown(key) {
    const item = this.items[0]
    if (!item || key !== item.request.key) return false
    if (!item.shown) {
      item.shown = true
      clearTimeout(item.timer)
      item.timer = setTimeout(() => this.finish(item, 'TIMEOUT'), this.reviewMs)
    }
    return true
  }
  answer(key, allow) {
    const item = this.items[0]
    if (!item?.shown || key !== item.request.key || typeof allow !== 'boolean') return false
    this.finish(item, allow ? null : 'DECLINED')
    return true
  }
  finish(item, reason, silent = false) {
    const index = this.items.indexOf(item)
    if (index < 0) return
    this.items.splice(index, 1)
    item.signal?.removeEventListener('abort', item.cancel)
    clearTimeout(item.timer)
    if (reason) item.reject(reviewFailure(reason))
    else item.resolve(true)
    if (!silent) this.notify(this.snapshot)
  }
  close(reason = 'WINDOW_CLOSED') {
    for (const item of [...this.items]) this.finish(item, reason, true)
    this.notify(this.snapshot)
  }
}
