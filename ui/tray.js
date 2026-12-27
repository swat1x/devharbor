import './host.js'
import { t as tr } from '../core/lang.mjs'
import '@fontsource-variable/manrope'
import '@fontsource-variable/jetbrains-mono'
import './tray.css'
import { createElement, RefreshCw, Power, ArrowUpRight, ChevronRight, LogIn, Terminal } from 'lucide'

const $ = (q) => document.querySelector(q)
const { call, onSummary } = window.panel
const escapeText = (value) =>
  String(value ?? '').replace(
    /[<>"'&]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
const icon = (i, n = 16) => createElement(i, { width: n, height: n, 'stroke-width': 1.8 }).outerHTML
const expanded = new Set()
const labels = {
  green: tr('Работает'),
  red: tr('Ошибка'),
  grey: tr('Остановлен'),
  amber: tr('Требует внимания'),
}
let state
function serviceRow(s) {
  const status = s.status + (s.health ? ' / ' + s.health : '')
  return `<button data-service="${escapeText(s.name)}" class="service ${s.tone}" title="${escapeText(s.label + ' / ' + status)}">
    <i></i><div><b>${escapeText(s.label)}</b><small>${escapeText(status)}</small></div>
    <code>${s.port ? ':' + s.port : ''}</code>${icon(Terminal, 14)}</button>`
}
function projectRow(p) {
  const active = expanded.has(p.id)
  const summary = !p.services.length ? tr('Нет сервисов') : !p.time ? tr('Проверка…') : labels[p.tone]
  return `<article data-project="${escapeText(p.id)}" class="${p.tone}">
    <div class="row"><button class="project" aria-expanded="${active}" data-toggle>
       ${icon(ChevronRight, 15)}<i></i><div><b>${escapeText(p.name)}</b><small>${escapeText(summary)}</small></div>
       <span>${p.active} / ${p.services.length}</span></button>
       <button class="only" data-open title="${tr('Открыть проект')}">${icon(ArrowUpRight, 17)}</button></div>
    ${active ? `<div class="services">${p.services.map(serviceRow).join('') || `<p>${tr('Добавьте сервисы в основном окне.')}</p>`}</div>` : ''}
    </article>`
}
function render(data) {
  state = data
  const scroll = $('section').scrollTop
  const focused = document.activeElement
  const id = focused?.closest('article')?.dataset.project
  const kind = focused?.dataset
  const updated = data.projects.map((p) => p.time).filter(Boolean)
  const stamp = updated.length
    ? new Date(Math.max(...updated)).toLocaleTimeString(document.documentElement.lang, {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : ''
  $('header').innerHTML = `<img src="./logo.svg" width="25"><strong>DevHarbor</strong><time>${stamp}</time>
    <button class="only" data-refresh ${data.updating ? 'disabled' : ''} title="${tr('Обновить')}">${icon(RefreshCw)}</button>`
  $('section').innerHTML =
    data.projects.map(projectRow).join('') || `<p>${tr('Добавьте проект в DevHarbor.')}</p>`
  $('footer').innerHTML =
    `<button data-open>${icon(LogIn)} ${tr('Открыть DevHarbor')}</button><button data-quit title="${tr('Выйти из DevHarbor')}">${icon(Power)} ${tr('Выйти')}</button>`
  $('section').scrollTop = scroll
  const replace = [...document.querySelectorAll('button')].find(
    (el) =>
      el.closest('article')?.dataset.project === id &&
      Object.keys(kind || {}).some((key) => el.dataset[key] === kind[key]),
  )
  replace?.focus({ preventScroll: true })
  const height =
    $('header').offsetHeight + $('footer').offsetHeight + Math.min(528, $('section').scrollHeight) + 14
  if (height !== innerHeight) call('resize', height)
}
document.addEventListener('contextmenu', (e) => e.preventDefault())
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') call('hide')
})
document.addEventListener('click', (e) => {
  const button = e.target.closest('button')
  if (!button) return
  const id = button.closest('article')?.dataset.project
  if (button.hasAttribute('data-toggle')) {
    if (expanded.has(id)) expanded.delete(id)
    else expanded.add(id)
    render(state)
  } else if (button.hasAttribute('data-refresh')) call('refresh')
  else if (button.hasAttribute('data-quit')) call('exit')
  else call('open', id, button.dataset.service)
})
onSummary(render)
call('init').then(render)
document.fonts.ready.then(() => {
  if (state) render(state)
})
