import { t as tr } from './lang.mjs'
export const stateLabels = {
  get running() {
    return tr('Запущен')
  },
  get starting() {
    return tr('Запускается')
  },
  get stopping() {
    return tr('Остановка')
  },
  get stopped() {
    return tr('Остановлен')
  },
  get external() {
    return tr('Внешний')
  },
  get unknown() {
    return tr('Недоступен')
  },
  get error() {
    return tr('Ошибка')
  },
  get legacy() {
    return tr('Устарел')
  },
}
export function serviceTone(s) {
  if (!s || s.state === 'stopped') return 'grey'
  if (s.bad || s.health === 'unhealthy' || ['unknown', 'error'].includes(s.state)) return 'red'
  if (s.state !== 'running' || s.health === 'starting' || (s.port && !s.open)) return 'amber'
  return 'green'
}
export function combinedTone(tones) {
  if (!tones.length || tones.every((t) => t === 'grey')) return 'grey'
  if (tones.every((t) => t === 'green')) return 'green'
  if (tones.every((t) => t === 'red')) return 'red'
  return 'amber'
}
export function summarize(p, report) {
  const byName = new Map(report?.states?.map((s) => [s.name, s]))
  const services = p.services.map((s) => {
    const row = byName.get(s.name)
    const tone = report?.failed ? 'red' : serviceTone(row)
    return {
      name: s.name,
      label: s.label || s.name,
      group: s.group || '',
      port: row?.port || s.port || 0,
      tone,
      active: !!row?.active,
      status: report?.failed ? tr('Нет данных') : stateLabels[row?.state] || tr('Проверка…'),
      health: String(
        row?.health ||
          (row?.bad
            ? tr('Ошибка')
            : row?.state === 'running' && row.port && !row.open
              ? tr('Порт закрыт')
              : ''),
      ).slice(0, 40),
    }
  })
  return {
    id: p.id,
    name: p.name,
    services,
    tone: combinedTone(services.map((s) => s.tone)),
    active: services.filter((s) => s.active).length,
    problems: services.filter((s) => s.tone === 'red').length,
    time: report?.time || 0,
  }
}
