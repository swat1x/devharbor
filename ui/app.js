import './host.js'
import { t as tr } from '../core/lang.mjs'
import { templates, commandFor, fromPreset, npmPresets, pyPresets } from './presets.js'
import '@fontsource-variable/manrope'
import '@fontsource-variable/jetbrains-mono'
import './app.css'
import './forms.css'
import { menu, textMenu, closeMenu, menuOpen } from './menu.js'
import { dragging } from './drag.js'
import { tabTools } from './tabs.js'
import { groupsOf, checkTabName } from '../core/groups.mjs'
import { stateLabels as states } from '../core/summary.mjs'
import {
  createElement,
  GripVertical,
  ListChecks,
  Play,
  Square,
  RotateCw,
  Plus,
  ChevronDown,
  ChevronRight,
  Settings2,
  Settings,
  Layers,
  Boxes,
  Folder,
  FolderOpen,
  FolderPlus,
  FileCode2,
  Terminal,
  ScrollText,
  Search,
  Ellipsis,
  Clock3,
  GitBranch,
  RefreshCw,
  HeartPulse,
  Check,
  Pause,
  Maximize2,
  Minimize2,
  Copy,
  X,
  Minus,
  PanelLeft,
  Trash2,
  ArrowUpRight,
  Box,
  Pencil,
  Server,
  Unplug,
  Activity,
  Info,
  ChevronUp,
  Filter,
  Download,
  ExternalLink,
  ArrowLeft,
  Plug,
  Database,
  TriangleAlert,
  Container,
  Globe,
  SlidersHorizontal,
  SquareTerminal,
  PanelBottomClose,
  PanelBottomOpen,
  ShieldCheck,
} from 'lucide'
import {
  siClaude,
  siNuxt,
  siDocker,
  siPostgresql,
  siSpring,
  siModelcontextprotocol,
  siGit,
  siRedis,
  siNodedotjs,
} from 'simple-icons'

const $ = (q) => document.querySelector(q),
  $$ = (q) => [...document.querySelectorAll(q)]
const call = window.stack.call
const esc = (value) =>
  String(value ?? '').replace(
    /[<>"'&]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
const icon = (item, size = 17) =>
  item.path
    ? `<svg viewBox="0 0 24 24" fill="currentColor" width="${size}" height="${size}"><path d="${item.path}"/></svg>`
    : createElement(item, { width: size, height: size, 'stroke-width': 1.8 }).outerHTML
const btn = (a, i, label = '', cls = '', title = '', attrs = '') =>
  `<button type="button" class="${cls} ${label ? '' : 'only'}" data-act="${a}" title="${esc(title || label)}" ${attrs}>${i ? icon(i) : ''}${label}</button>`
const dialog = $('dialog')
let config,
  p,
  report,
  group = '',
  page = 'services',
  query = '',
  source = '',
  paused = false,
  hideBefore = 0,
  expanded = false,
  collapsed = false,
  logText = '',
  timer,
  toastTimer,
  sleeping = false,
  working = false,
  version = 0,
  logVersion = 0,
  selected = '',
  formDone,
  confirmPending
const fmt = (timestamp) =>
  new Date(timestamp).toLocaleTimeString(document.documentElement.lang, { hour12: false })
function toast(text, fail = false) {
  const el = $('#toast')
  el.hidden = false
  el.classList.toggle('fail', fail)
  el.innerText = String(text.message || text)
    .replace(/^Error invoking remote method 'desktop': (?:Error: )?/, '')
    .slice(0, 900)
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => (el.hidden = true), fail ? 9000 : 3000)
}
function wave() {
  let lines = ''
  for (let i = 0; i < 48; i++) {
    const t = i / 48
    lines += `<path d="M -10 ${150 + 110 * t} C 75 ${180 - 175 * t}, 128 ${5 + 210 * t}, 250 ${75 + 55 * t}" stroke="url(#ink)" stroke-width=".8" opacity="${0.16 + 0.5 * Math.sin(t * 3.14)}"/>`
  }
  return `<svg class="wave" viewBox="0 0 230 280" fill="none"><defs><linearGradient id="ink"><stop stop-color="#298bf5"/><stop offset=".46" stop-color="#32cde0"/><stop offset="1" stop-color="#60f5bb"/></linearGradient></defs>${lines}</svg>`
}
function frame() {
  const projectScroll = $('.projects')?.scrollTop || 0
  const docker = p?.services.some((s) => ['compose', 'image'].includes(s.type))
  const issue = report?.states.some(
    (r, i) => ['compose', 'image'].includes(p.services[i]?.type) && r.state === 'unknown',
  )
  $('#bar').innerHTML =
    `<div class="brand ${config.mac ? 'mac' : ''}"><img width="29" src="logo.svg">DevHarbor</div>
 <div class="push"></div>
 ${docker ? `<div class="engine" title="${tr('Статус Docker по запросам проекта')}">${icon(siDocker, 21)} Docker <i class="dot ${issue ? 'red' : !report ? 'grey' : ''}"></i></div><i class="sep"></i>` : ''}
 <span class="sync">${report ? `${tr('Обновлено в')} ` + fmt(report.time) : 'DevHarbor / ' + esc(config.appVersion)}</span>
 ${btn('refresh', RefreshCw, '', 'refresh', tr('Обновить (Ctrl+R)'))}
 ${config.mac ? '' : `<div class="window">${btn('min', Minus, '', '', tr('Свернуть'))}${btn('max', Square, '', '', tr('Развернуть'))}${btn('quit', X, '', '', config.trayAvailable && config.closeToTray ? tr('Свернуть в трей') : tr('Закрыть'))}</div>`}`
  $('aside').innerHTML =
    `<div class="side-head">${tr('Проекты')} ${btn('add', Plus, '', '', tr('Добавить проект'))}</div>
 <div class="projects">${config.projects.map((x) => `<button class="project ${p === x ? 'current' : ''}" data-act="project" data-key="${x.id}">${icon(Box, 19)}<span>${esc(x.name)}</span></button>`).join('')}</div>
 ${btn('add', FolderPlus, tr('Добавить проект'), 'newproject')}
 ${
   p
     ? `<div class="divider"></div>
 <nav>${[
   ['services', Layers, tr('Сервисы')],
   ['journal', SquareTerminal, tr('Логи')],
   ['edit', SlidersHorizontal, tr('Настройки проекта')],
 ]
   .map(([key, i, label]) => btn(key, i, label, key === page ? 'active' : ''))
   .join('')}</nav>`
     : ''
 }
 <div class="art">${wave()}</div>
 <div class="bottom">${btn('mcp', siModelcontextprotocol, `${tr('MCP-сервер')} <i class="dot ${config.mcp ? '' : 'grey'}"></i>`, '', tr('Настройка MCP'))}
 ${btn('settings', Settings, tr('Настройки'))}</div>`
  $('.projects').scrollTop = projectScroll
}
function layout() {
  frame()
  const main = $('main')
  if (!p) {
    main.innerHTML = `<div class="welcome"><img src="logo.svg" width="72"><h1>${tr('Первый проект')}</h1><p>${tr('Откройте локальную папку или клонируйте публичный Git-репозиторий.')}</p>${btn('add', Plus, tr('Добавить проект'), 'primary')}</div>`
    return
  }
  const journal = page === 'journal'
  main.innerHTML = `<div class="hero"><div class="heading"><div class="line headingName"><h1 title="${tr('Двойной щелчок для переименования')}">${esc(p.name)}</h1>${btn('projectMenu', Ellipsis, '', '', tr('Действия проекта'))}</div>
 <div class="meta"><span id="branch"></span><button data-act="folder" title="${esc(p.root)}">${icon(Folder, 15)}<span>${esc(p.root)}</span></button></div></div>
 <div class="actions">${btn('startGroup', Play, tr('Запустить все'), 'primary')}${btn('stopGroup', Square, tr('Остановить все'), 'outline')}</div></div>
 <div id="warning"></div>
 ${
   journal
     ? ''
     : `<div class="tools"><div id="tabs" role="tablist" aria-label="${tr('Вкладки сервисов')}"></div>
 <div class="tabActions">${btn('createTab', Plus, tr('Вкладка'), 'addTab', tr('Создать вкладку'))}${btn('manageTabs', SlidersHorizontal, '', '', tr('Управление вкладками'))}</div><div class="push"></div>
 <div class="find">${btn('find', Search, '', '', tr('Поиск сервиса (Ctrl+K)'))}<input type="search" placeholder="${tr('Поиск')}" value="${esc(query)}" hidden></div>
 ${btn('newService', Plus, tr('Сервис'), 'outline', tr('Добавить сервис'))}</div>
 <section class="table glass"><div class="grid thead"><div>${tr('Сервис')}</div><div class="tabColumn">${tr('Вкладка')}</div><div>${tr('Статус')}</div><div>${tr('Готовность')}</div><div>${tr('Порт')}</div><div>${tr('Аптайм')}</div><div></div></div><div id="rows"></div></section>`
 }
 <section class="console glass ${journal ? 'journal' : ''}"><div id="logbar"></div><div id="output"></div></section>
 <footer></footer>`
  if (query && $('.find input')) $('.find input').hidden = false
  logbar()
  paint()
}
function services() {
  return p.services.filter((s) => page === 'journal' || !group || s.group === group)
}
function tech(s) {
  if (s.preset && Object.hasOwn(templates, s.preset) && !['compose', 'image', 'custom'].includes(s.preset)) {
    const t = templates[s.preset]
    return `<span class="tech" style="--tech:${t[3]}">${icon(t[2], 23)}</span>`
  }

  let t =
    s.name.toLowerCase() +
    ' ' +
    (s.image || '') +
    ' ' +
    (String(s.description || '').replaceAll('\u00b7', '/') || '').toLowerCase()
  let [i, color] = t.includes('postgres')
    ? [siPostgresql, '#70b7ff']
    : t.includes('redis')
      ? [siRedis, '#ff7467']
      : s.type === 'spring'
        ? [siSpring, '#83d858']
        : t.includes('nuxt')
          ? [siNuxt, '#32e5a5']
          : s.type === 'process'
            ? [Terminal, '#cfb0ff']
            : [siDocker, '#65afff']
  return `<span class="tech" style="--tech:${color}">${icon(i, 23)}</span>`
}
function uptime(t) {
  const mins = Math.max(0, Math.floor((Date.now() - t) / 60000))
  return mins >= 1440
    ? Math.floor(mins / 1440) + ` ${tr('д')} ` + Math.floor((mins % 1440) / 60) + ` ${tr('ч')}`
    : mins >= 60
      ? Math.floor(mins / 60) + ` ${tr('ч')} ` + (mins % 60) + ` ${tr('м')}`
      : mins
        ? mins + ` ${tr('мин')}`
        : `< ${tr('1 мин')}`
}
const stateOf = (s) => report?.states.find((x) => x.name === s.name) || { port: s.port }
function row(s) {
  const r = stateOf(s),
    port = r.port
  const disabled = working || report?.busy || !report ? 'disabled' : ''
  const issue = r.bad || r.state === 'error'
  const off = r.state === 'external' || r.state === 'unknown'
  const color = issue ? 'red' : r.health === 'starting' ? 'amber' : 'green'
  const desc =
    String(s.description || '').replaceAll('\u00b7', '/') ||
    { compose: 'Docker Compose', image: s.image, spring: 'Spring Boot', process: s.command }[s.type]
  return `<div class="grid row ${selected === s.name ? 'chosen' : ''}" data-name="${esc(s.name)}">
 <div class="serviceCell">${btn('moveTab', GripVertical, '', 'grip', tr('Перетащите на вкладку или нажмите для переноса'))}<button class="name" data-act="detail">${tech(s)}<span><b>${esc(showName(s))}</b><small>${esc(desc)}</small></span></button></div>
 <div class="tabColumn"><button data-act="moveTab" class="tabChip" title="${esc(s.group || tr('Без вкладки'))} ${tr('/ Переместить во вкладку')}"><span>${esc(s.group || tr('Без вкладки'))}</span>${icon(ChevronDown, 13)}</button></div>
 <div><span class="status ${r.state || 'stopped'}" title="${esc(r.detail)}"><i class="dot"></i>${states[r.state] || tr('Проверка')}</span></div>
 <div class="health ${color}" title="${esc(r.detail || tr('Health check не задан'))}">${r.health ? icon(HeartPulse, 16) + esc(r.health) : '<span class="muted">—</span>'}</div>
 <div>${port ? `<button class="port ${r.open ? '' : 'closed'}" data-act="${r.open ? 'port' : 'copyPort'}" title="${r.open ? tr('Открыть localhost') : tr('Порт не слушает / Скопировать')}${esc(r.ports?.length ? ' / ' + r.ports.join(', ') : '')}">:${port}${r.open ? icon(ArrowUpRight, 13) : ''}</button>` : '—'}</div>
 <div class="uptime" title="${esc(r.pid ? 'PID ' + r.pid : '')}">${r.active && r.since ? esc(uptime(r.since)) : '—'}</div>
 <div class="controls">
 ${r.active ? btn('restart', RotateCw, '', '', tr('Перезапустить'), disabled) + btn('stop', Square, '', 'stop', tr('Остановить'), disabled) : btn('start', Play, '', 'go', tr('Запустить'), off ? 'disabled' : disabled)}
 ${btn('more', Ellipsis, '', '', tr('Дополнительно'))}</div></div>`
}
function paint() {
  if (!p) return
  const busy = working || report?.busy
  const list = services()
  const all = !group || page === 'journal'
  for (const [a, verb, i] of [
    ['startGroup', all ? tr('Запустить все') : tr('Запустить вкладку'), Play],
    ['stopGroup', all ? tr('Остановить все') : tr('Остановить вкладку'), Square],
  ]) {
    const button = $('[data-act="' + a + '"]')
    button.disabled =
      busy ||
      !list.length ||
      !report ||
      (a === 'stopGroup'
        ? !list.some((s) => stateOf(s).active)
        : !list.some((s) => !stateOf(s).active && !['external', 'unknown'].includes(stateOf(s).state)))
    button.innerHTML = icon(i) + verb
    button.title = verb + (all ? '' : ' / ' + group)
  }
  $('#branch').innerHTML = report?.branch
    ? `<button data-act="repository" title="${tr('Ветка, коммиты и ссылка на репозиторий')}">` +
      icon(GitBranch, 15) +
      '<span>' +
      esc(report.branch) +
      '</span>' +
      icon(ChevronDown, 13) +
      '</button><i class="sep"></i>'
    : ''
  $('#warning').innerText = report?.legacy
    ? tr('Работает предыдущая версия стека. Остановите её в исходной консоли.')
    : ''
  if ($('#rows')) {
    tabs.render()
    $('.table').classList.toggle('allServices', all)
    const shown = list.filter((s) =>
      (showName(s) + ' ' + s.name + ' ' + s.description + ' ' + s.port)
        .toLowerCase()
        .includes(query.toLowerCase()),
    )
    $('#rows').innerHTML =
      shown.map(row).join('') ||
      `<div class="empty">${
        query
          ? tr('Ничего не найдено')
          : group
            ? `<p>${tr('Вкладка пока пуста')}</p><div>${p.services.length ? btn('members', ListChecks, tr('Выбрать сервисы'), 'outline') : ''}${btn('newService', Plus, tr('Новый сервис'), 'soft')}</div>`
            : btn('newService', Plus, tr('Добавить первый сервис'), 'outline') +
              ' ' +
              btn('import', siDocker, tr('Импорт Compose'), 'outline')
      }</div>`
  }
  const running = report?.states.filter((x) => x.active).length || 0
  const bad = report?.states.filter((x) => x.bad || ['unknown', 'error'].includes(x.state)).length || 0
  $('footer').innerHTML =
    `<i class="dot ${bad ? 'red' : running ? '' : 'grey'}"></i>${busy ? tr('Выполняется операция…') : `${tr('Запущено')} ${running} ${tr('из')} ${p.services.length}${bad ? ` ${tr('/ Проблемы:')} ` + bad : ''}`}<div class="push"></div>${icon(RefreshCw, 13)} ${tr('Автообновление /')} ${config.interval} ${tr('с')}`
}
function logbar() {
  const el = $('#logbar')
  if (!el) return
  el.innerHTML = `<strong>${icon(SquareTerminal, 18)} ${tr('Логи')}</strong><i class="sep"></i><div class="select"><select id="source"><option value="">${tr('Все сервисы')}</option>${p.services.map((s) => `<option value="${esc(s.name)}" ${s.name === source ? 'selected' : ''}>${esc(showName(s))}</option>`).join('')}</select>${icon(ChevronDown, 14)}</div>
 <div class="push"></div><span class="live ${paused ? 'muted' : ''}"><i class="dot"></i>${paused ? tr('Пауза') : tr('Онлайн')}</span>
 ${btn('pause', paused ? Play : Pause, '', '', paused ? tr('Продолжить') : tr('Пауза'))}
 ${btn('copyLogs', Copy, '', '', tr('Копировать'))}
 ${btn('clearLogs', Trash2, '', '', tr('Очистить окно'))}
 ${page === 'journal' ? btn('services', Minimize2, '', '', tr('К сервисам')) : btn('expand', expanded ? Minimize2 : Maximize2, '', '', tr('Развернуть')) + btn('collapse', collapsed ? ChevronUp : ChevronDown, '', '', tr('Свернуть'))}`
  $('main').classList.toggle('expanded', expanded && page !== 'journal')
  $('.console').classList.toggle('closed', collapsed && page !== 'journal')
}
let baseline = ''
async function logs() {
  if (!p || paused || !$('#output') || (collapsed && page !== 'journal')) return
  const id = ++logVersion
  let html = '',
    txt = ''
  if (!source) {
    const entries = (report?.events || []).filter((e) => e.time > hideBefore)
    html = entries
      .map(
        (e) =>
          `<div class="logline"><time>${fmt(e.time)}</time><span class="${e.level}">${e.level}</span><b>${esc(e.name)}</b><span>${esc(e.message)}</span></div>`,
      )
      .join('')
    txt = entries.map((e) => [fmt(e.time), e.level, e.name, e.message].join(' ')).join('\n')
  } else {
    try {
      txt = await call('logs', p.id, source)
    } catch (e) {
      txt = e.message
    }
    if (baseline && txt.startsWith(baseline)) txt = txt.slice(baseline.length)
    html = `<pre>${esc(txt)}</pre>`
  }
  if (id !== logVersion || paused || !$('#output')) return
  const box = $('#output'),
    stick = box.scrollTop + box.clientHeight >= box.scrollHeight - 10
  logText = txt
  box.innerHTML = txt
    ? html
    : `<span class="muted">${source ? tr('Нет вывода процесса') : tr('Здесь появятся события запуска и изменения статусов')}</span>`
  if (stick) box.scrollTop = box.scrollHeight
}
async function refresh() {
  clearTimeout(timer)
  if (!p || sleeping) return
  const id = ++version
  $('.refresh')?.classList.add('spin')
  try {
    const result = await call('status', p.id)
    if (id !== version) return
    report = result
    if (dragging() || menuOpen()) return
    frame()
    paint()
    await logs()
  } catch (e) {
    toast(e, true)
  } finally {
    if (id === version && !sleeping) {
      $('.refresh')?.classList.remove('spin')
      timer = setTimeout(refresh, config.interval * 1000)
    }
  }
}
async function init(key) {
  closeMenu()
  tabs.cancelDrag()
  board = null
  config = await call('init')
  p = config.projects.find((x) => x.id === (key || localStorage.project)) || config.projects[0]
  if (p) localStorage.project = p.id
  version++
  logVersion++
  const saved = p && localStorage.getItem('tab/' + p.id)
  group = saved && groupsOf(p).includes(saved) ? saved : ''
  query = source = baseline = selected = ''
  report = null
  hideBefore = 0
  paused = expanded = collapsed = false
  page = 'services'
  layout()
  await refresh()
}

const json = (x) => JSON.stringify(x, null, 2)
const field = (key, label, value = '', attrs = '') =>
  `<label>${label}<input name="${key}" value="${esc(value)}" ${attrs}></label>`
const area = (key, value, rows = 12) =>
  `<textarea rows="${rows}" name="${key}" spellcheck="false">${esc(value)}</textarea>`
const form = () => Object.fromEntries(new FormData($('form')))
function modal(title, body, ok, done, extra = '', wide = false) {
  closeMenu()
  tabs.cancelDrag()
  dialog.className = wide ? 'wide' : ''
  dialog.innerHTML = `<form><div class="modhead"><h2>${esc(title)}</h2>${btn('cancel', X, '', '', tr('Закрыть'))}</div><div class="body">${body}</div><div class="err"></div>
 <div class="modfoot">${extra}<div class="push"></div>${btn('cancel', null, ok ? tr('Отмена') : tr('Закрыть'), 'outline')}${ok ? `<button class="primary" type="submit">${ok}</button>` : ''}</div></form>`
  formDone = done
  if (!dialog.open) dialog.showModal()
  else $('.body').scrollTop = 0
  reviewNotice()
}
function cancel() {
  if (board && !dialog.querySelector('[data-act=boardAdd]') && !confirmPending) {
    projectBoard()
    return
  }
  if (confirmPending) {
    return respond(false)
  }
  board = null
  dialog.close()
}
dialog.oncancel = (e) => {
  e.preventDefault()
  cancel()
}
dialog.onsubmit = async (e) => {
  e.preventDefault()
  const b = $('button[type=submit]')
  if (!b || b.disabled || !formDone) return
  b.disabled = true
  const title = b.textContent
  b.innerText = tr('Подождите…')
  try {
    const result = await formDone(form())
    if (result !== false) dialog.close()
  } catch (e) {
    error(e)
  } finally {
    b.innerText = title
    b.disabled = false
  }
}
function error(e) {
  if (dialog.open)
    $('.err').textContent = e.message
      .replace(/^Error invoking remote method 'desktop': (?:Error: )?/, '')
      .slice(0, 800)
  else toast(e, true)
}
function addProject() {
  board = null
  modal(
    tr('Добавить проект'),
    `<p>${tr('Откройте папку с исходным кодом или загрузите публичный репозиторий. Сервисы останутся остановленными до запуска.')}</p>
 ${btn('local', FolderOpen, tr('Открыть папку'), 'choice')}${btn('git', siGit, tr('Клонировать из Git'), 'choice')}`,
  )
}
let board = null,
  folders = []
const showName = (s) => String(s.label || s.name).replaceAll('\u00b7', '/')
const cleanName = (str) =>
  String(str || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^[^a-z0-9]+|[-.]+$/g, '')
    .slice(0, 65)
const options = (list, current) =>
  [...new Set([current, ...list].filter(Boolean))]
    .map((x) => `<option ${x === current ? 'selected' : ''}>${esc(x)}</option>`)
    .join('')
const pickRow = (input, action, title = tr('Обзор')) =>
  `<div class="pickrow">${input}${btn(action, FolderOpen, title, 'outline')}</div>`
const bind = (key, fn) => {
  const el = dialog.querySelector('[data-act="' + key + '"]')
  if (el)
    el.onclick = async (e) => {
      e.stopPropagation()
      try {
        await fn(el)
      } catch (err) {
        error(err)
      }
    }
}
const bindList = (key, fn) =>
  dialog.querySelectorAll('[data-act="' + key + '"]').forEach(
    (el) =>
      (el.onclick = async (e) => {
        e.stopPropagation()
        try {
          await fn(el.dataset.index, el)
        } catch (err) {
          error(err)
        }
      }),
  )
const projectData = () => board || p
function availableName(name, list) {
  if (!name) return ''
  let result = name,
    i = 2
  while (list.some((x) => x.name.toLowerCase() === result.toLowerCase())) result = name + '-' + i++
  return result
}
function detectedServices(list, existing) {
  const result = []
  for (const f of list)
    for (const kind of f.detected) {
      const item = fromPreset(kind, f, true)
      if (existing.some((x) => x.dir === item.dir && (x.command === item.command || x.preset === kind)))
        continue
      item.name = availableName(item.name, [...existing, ...result])
      result.push(item)
    }
  return result
}
async function discover(root) {
  const data = await call('discover', root)
  await projectEdit(data)
}
async function projectEdit(data) {
  const list = await call('scan', data.root)
  folders = list
  board = structuredClone(data)
  board.off = new Set()
  board.suggest = list.flatMap((f) => f.composeFiles)[0] || board.suggest
  if (!data.id && !data.services.length && !data.manifest) board.services = detectedServices(list, [])
  projectBoard()
}
function projectBoard() {
  const d = board
  const isNew = !d.id
  modal(
    isNew ? tr('Добавить проект') : tr('Настройки проекта'),
    `${field('name', tr('Название проекта'), d.name, 'required maxlength=90')}
 ${pickRow(field('root', tr('Папка проекта'), d.root, 'readonly'), 'browseRoot')}
 ${d.manifest ? `<p class="hint">${tr('Загружено из devharbor.json. Проверьте команды и переменные перед запуском.')}</p>` : d.warning ? '<p class="amber">' + esc(d.warning) + '</p>' : ''}
 <div class="line"><strong>${isNew ? tr('Сервисы проекта') : tr('Порядок запуска')}</strong><div class="push"></div>${btn('boardScan', Search, tr('Найти в папке'), 'soft')}${btn('boardAdd', Plus, tr('Сервис'), 'outline')}</div>
 ${
   d.services.length
     ? `<p class="hint">${isNew ? tr('Выберите нужные сервисы. Проверьте команды до первого запуска.') : tr('Сначала запускаются контейнеры, затем локальные команды по порядку.')}</p>
 <div class="sortList">${d.services
   .map(
     (s, i) => `<div class="sortRow">
 ${isNew ? `<input type="checkbox" class="include" data-index="${i}" ${d.off.has(s.name) ? '' : 'checked'}>` : ''}
 ${tech(s)}<button type="button" class="sortName" data-act="boardEdit" data-index="${i}"><b>${esc(showName(s))}</b><small>${esc((s.dir && s.dir !== '.' ? s.dir + ' / ' : '') + (s.command || s.image || s.file || ''))}</small></button>
 <small>${s.port ? ':' + s.port : ''}</small>
 ${btn('up', ChevronUp, '', '', tr('Выше'), 'data-index="' + i + '" ' + (i ? '' : 'disabled'))}
 ${btn('down', ChevronDown, '', '', tr('Ниже'), 'data-index="' + i + '" ' + (i + 1 < d.services.length ? '' : 'disabled'))}
 ${btn('boardEdit', Pencil, '', '', tr('Изменить'), 'data-index="' + i + '"')}
 ${btn('boardRemove', Trash2, '', 'remove', tr('Убрать из списка'), 'data-index="' + i + '"')}</div>`,
   )
   .join('')}</div>`
     : `<p class="hint">${tr('Добавьте сервис по шаблону или сохраните пустой проект и вернитесь к нему позже.')}</p>`
 }
 <div class="line wrap">${btn('boardCompose', siDocker, d.suggest ? `${tr('Загрузить')} ` + esc(d.suggest) : tr('Импорт Compose'), 'outline')}
 ${btn('boardFile', FileCode2, tr('Из файла'), 'soft', tr('Импорт списка сервисов DevHarbor'))}</div>`,
    isNew ? tr('Создать проект') : tr('Сохранить'),
    async (f) => {
      const key = await call(
        'save',
        {
          root: d.root,
          name: f.name,
          groups: d.groups,
          services: d.services.filter((s) => !d.off.has(s.name)),
        },
        d.id,
      )
      board = null
      await init(key)
    },
    isNew ? '' : btn('removeProject', Trash2, tr('Убрать проект'), 'danger'),
    true,
  )
  $('input[name=name]').oninput = (e) => (d.name = e.target.value)
  $$('.include').forEach(
    (el) =>
      (el.onchange = () => {
        const name = d.services[el.dataset.index].name
        if (el.checked) d.off.delete(name)
        else d.off.add(name)
      }),
  )
  for (const [act, move] of [
    ['up', -1],
    ['down', 1],
  ])
    bindList(act, (i) => {
      const pos = +i + move
      ;[d.services[i], d.services[pos]] = [d.services[pos], d.services[i]]
      projectBoard()
      dialog
        .querySelector('[data-act=boardEdit][data-index="' + pos + '"]')
        .scrollIntoView({ block: 'nearest' })
    })
  bind('browseRoot', async () => {
    const folder = await call('choose')
    if (!folder) return
    if (isNew && d.root !== folder) return discover(folder)
    d.root = folder
    folders = await call('scan', folder)
    d.suggest = folders.flatMap((f) => f.composeFiles)[0]
    projectBoard()
  })
  bindList('boardEdit', (i) => serviceEdit(d.services[i]))
  bindList('boardRemove', (i) => {
    d.off.delete(d.services[i].name)
    d.services.splice(i, 1)
    projectBoard()
  })
  bind('boardAdd', () => presetPicker())
  bind('boardCompose', () => composePicker())
  bind('boardFile', () => importFile())
  bind('boardScan', async () => {
    folders = await call('scan', d.root)
    const found = detectedServices(folders, d.services)
    if (!found.length) throw Error(tr('Новых команд не найдено. Для YAML выберите «Импорт Compose».'))
    importReview(found, tr('Найдены сервисы'))
  })
}
async function importFile() {
  const list = await call('pick', projectData().root, 'json')
  if (list) importReview(list, tr('Импорт сервисов'))
}
function importReview(added, title) {
  const d = projectData()
  const names = new Set(d.services.map((x) => x.name.toLowerCase()))
  const list = added
    .filter((s) => !names.has(s.name.toLowerCase()))
    .map((s) => (!board && group ? { ...s, group } : s))
  if (!list.length) throw Error(tr('Новых сервисов не найдено. Проверьте имена и файл.'))
  modal(
    title,
    `<p>${tr('Проверьте выбранные сервисы. Запускать их можно будет после сохранения.')}</p>${!board && group ? `<p>${tr('Вкладка /')} ` + esc(group) + '</p>' : ''}
 <div class="sortList">${list.map((s, i) => `<label class="sortRow check"><input type="checkbox" class="take" checked value="${i}">${tech(s)}<span class="sortName"><b>${esc(showName(s))}</b><small>${esc(s.command || s.image || s.description || s.file)}</small></span><small>${s.port ? ':' + esc(s.port) : ''}</small></label>`).join('')}</div>`,
    tr('Добавить'),
    async () => {
      const selected = $$('.take:checked').map((el) => list[el.value])
      if (!selected.length) throw Error(tr('Выберите хотя бы один сервис'))
      if (board) {
        board.services.push(...selected)
        projectBoard()
        return false
      }
      await init(await call('save', { ...p, services: [...p.services, ...selected] }, p.id))
    },
    btn('backStep', ArrowLeft, tr('Назад')),
    true,
  )
  bind('backStep', () => (board ? projectBoard() : presetPicker()))
}
function composePicker() {
  const d = projectData()
  const files = folders.flatMap((f) => f.composeFiles)
  modal(
    tr('Импорт Docker Compose'),
    `<p>${tr('Выберите доверенный YAML. Docker Compose прочитает его, затем вы сможете отметить нужные сервисы.')}</p>
 ${pickRow(field('file', tr('Файл Compose'), d.suggest || files[0] || 'compose.yaml', 'required list="yaml"'), 'pickYaml')}
 <datalist id="yaml">${options(files)}</datalist>`,
    tr('Показать сервисы'),
    async ({ file }) => {
      const list = await call('compose', d.root, file)
      importReview(list, tr('Сервисы Docker Compose'))
      return false
    },
    btn('backStep', ArrowLeft, tr('Назад')),
  )
  bind('pickYaml', async () => {
    const file = await call('pick', d.root, 'yaml')
    if (file) $('input[name=file]').value = file
  })
  bind('backStep', () => (board ? projectBoard() : presetPicker()))
}
async function presetPicker() {
  const d = projectData()
  folders = await call('scan', d.root)
  const found = detectedServices(folders, d.services)
  const tile = (key, title, desc, i, color, prop = 'template') =>
    `<button type="button" class="tile" data-act="${prop}" data-index="${key}" title="${esc(desc)}"><span class="tech" style="--tech:${color}">${icon(i, 23)}</span><span><b>${esc(title)}</b><small>${esc(desc)}</small></span></button>`
  modal(
    tr('Добавить сервис'),
    `<div class="pickerTop"><p>${tr('Выберите технологию. DevHarbor предложит команду и порт.')}</p><input id="templateSearch" placeholder="${tr('Поиск шаблона')}" autocomplete="off"></div>
 ${found.length ? `<div class="block"><strong>${tr('Найдено в проекте')}</strong><div class="tiles">${found.map((s, i) => tile(i, s.name, s.dir + ' / ' + s.command, ...templates[s.preset].slice(2, 4), 'suggestion')).join('')}</div></div>` : ''}
 ${[
   [tr('Веб-приложения и JavaScript'), ['vite', 'next', 'nuxt', 'node', 'js']],
   [tr('Python и серверные приложения'), ['python', 'fastapi', 'django', 'flask', 'spring', 'dotnet']],
   [tr('Go, Docker и другие команды'), ['go', 'compose', 'image', 'postgres', 'redis', 'custom']],
 ]
   .map(
     ([label, keys]) =>
       `<div class="block"><strong>${label}</strong><div class="tiles">${keys.map((k) => tile(k, ...templates[k].slice(0, 4))).join('')}</div></div>`,
   )
   .join('')}
 <p id="noTemplates" hidden>${tr('Шаблон не найден. Попробуйте «Своя команда».')}</p>`,
    null,
    null,
    (board ? btn('backStep', ArrowLeft, tr('К проекту')) : '') +
      btn('fileFromPicker', FileCode2, tr('Из файла'), 'outline'),
    true,
  )
  dialog.classList.add('picker')
  bind('backStep', projectBoard)
  bind('fileFromPicker', importFile)
  bindList('template', (k) => {
    if (k === 'compose') return composePicker()
    const folder = folders.find((f) => f.detected.includes(k)) || folders[0] || {}
    const item = fromPreset(k, folder)
    if (group && !board) item.group = group
    item.name = availableName(item.name, d.services)
    serviceEdit(item, true)
  })
  bindList('suggestion', (i) => serviceEdit(!board && group ? { ...found[i], group } : found[i], true))
  const filter = $('#templateSearch')
  filter.oninput = () => {
    for (const tile of $$('.tile'))
      tile.hidden = !(tile.textContent + ' ' + tile.dataset.index)
        .toLowerCase()
        .includes(filter.value.toLowerCase())
    for (const block of $$('.block')) block.hidden = !block.querySelector('.tile:not([hidden])')
    $('#noTemplates').hidden = !!$('.tile:not([hidden])')
  }
  filter.onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      $('.tile:not([hidden])')?.click()
    }
  }
  filter.focus()
}

async function serviceEdit(s, adding = false) {
  const d = projectData(),
    kind =
      s.preset && Object.hasOwn(templates, s.preset) ? s.preset : s.type === 'process' ? 'custom' : s.type
  const def = templates[kind] || templates.custom
  const isLocal = ['spring', 'process'].includes(s.type)
  let folder = isLocal ? (await call('inspectFolder', d.root, s.dir || '.')) || {} : {}
  const automatic = adding && !s.duplicate && kind !== 'custom'
  const envRow = (key = '', value = '') =>
    `<div class="envRow"><input class="envKey" placeholder="${tr('Например, PORT')}" value="${esc(key)}" aria-label="${tr('Имя переменной')}"><input class="envValue" type="text" autocomplete="off" placeholder="${tr('Значение')}" value="${esc(value)}" aria-label="${tr('Значение переменной')}">${btn('dropEnv', X, '', '', tr('Удалить переменную'))}</div>`
  const extras = Object.entries(s.env || {})
    .map(([k, v]) => envRow(k, v))
    .join('')
  const isSpring = kind === 'spring'
  const groupOptions = [...new Set([...groupsOf(d), s.group].filter(Boolean))]
  const envPassword = adding && kind === 'postgres'
  const name = adding ? s.label || s.name : showName(s)
  modal(
    adding ? tr('Новый сервис') : tr('Изменить сервис'),
    `<div class="templateHead"><span class="tech" style="--tech:${def[3]}">${icon(def[2], 23)}</span><div><b>${esc(def[0])}</b><p>${esc(def[1])}</p></div><div class="push"></div>${adding ? btn('changeTemplate', Layers, tr('Сменить шаблон'), 'soft') : ''}</div>
 <div class="pair">${field('label', tr('Название'), name, `required maxlength=100 placeholder="${tr('Например, Каталог товаров')}"`)}
 <label>${tr('Вкладка')}<select name="group"><option value="">${tr('Без вкладки')}</option>${groupOptions.map((x) => `<option value="${esc(x)}" ${s.group === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}<option value="/new/">${tr('+ Создать вкладку…')}</option></select></label></div>
 <div id="tabField" hidden>${field('newTabName', tr('Название вкладки'), '', `maxlength=60 placeholder="${tr('Например, Мобильные приложения')}"`)}</div>
 ${
   isLocal
     ? pickRow(field('dir', tr('Рабочая папка'), s.dir || '.', 'required'), 'pickDir') +
       '<div id="helpers"></div>'
     : s.type === 'compose'
       ? pickRow(field('file', tr('Файл Compose'), s.file, 'required'), 'pickCompose') +
         field('service', tr('Имя сервиса в Compose'), s.service || s.name, 'required')
       : field(
           'image',
           tr('Образ Docker'),
           s.image,
           `required placeholder="${tr('Например, redis:7-alpine')}"`,
         )
 }
 ${envPassword ? field('dbpass', tr('Пароль базы данных'), '', 'required type=password autocomplete=new-password') + `<p class="hint">${tr('Сохранится в переменной POSTGRES_PASSWORD локального проекта. Не используйте рабочие пароли.')}</p>` : ''}
 <div class="pair">${field('port', tr('Локальный порт'), s.port || '', `type=number min=1 max=65535 placeholder="${tr('Без проверки порта')}"`)}
 ${s.type === 'image' ? field('target', tr('Порт в контейнере'), s.target || '', `type=number min=1 max=65535 placeholder="${tr('Как локальный')}"`) : field('health', tr('Путь проверки HTTP'), s.health, `placeholder="${tr('Необязательно, например /health')}"`)}</div>
 ${isLocal ? `<div class="commandBox">${field('command', tr('Команда запуска'), s.command, 'required spellcheck=false')}<span id="cmdHint" class="hint"></span></div>` : ''}
 ${field('description', tr('Назначение'), s.description?.replaceAll('\u00b7', '/'), `placeholder="${tr('Что делает этот сервис?')}"`)}
 <details class="advanced"><summary>${tr('Переменные окружения и дополнительные настройки')}</summary>
 <div class="advFields"><div id="envRows">${extras}</div>
 <div>${btn('addEnv', Plus, tr('Переменная'), 'outline')}</div>
 <p class="hint">${tr('Значения сохраняются в открытом виде на этом компьютере.')}</p>
 ${s.type === 'image' ? field('health', tr('Путь проверки HTTP'), s.health) : ''}
 ${field('name', tr('Идентификатор для MCP'), s.name, `maxlength=81 placeholder="${tr('Будет создан автоматически')}"`)}
 <p class="hint">${tr('Идентификатор связывает сервис с логами и процессом. Для переименования достаточно изменить название.')}</p>
 ${s.prepare ? `<p>${tr('Перед запуском /')} ${esc(s.prepare)}</p>` : ''}</div></details>`,
    adding ? tr('Добавить сервис') : tr('Сохранить'),
    async (f) => {
      const env = {}
      for (const row of $$('.envRow')) {
        const key = row.querySelector('.envKey').value.trim(),
          v = row.querySelector('.envValue').value
        if (!key && !v) continue
        if (!/^[a-zA-Z_]\w*$/.test(key) || key === '__proto__' || Object.hasOwn(env, key))
          throw Error(`${tr('Проверьте имя переменной:')} ` + key)
        env[key] = v
      }
      if (envPassword) env.POSTGRES_PASSWORD = f.dbpass
      const name = f.name.trim() || availableName(cleanName(f.label) || kind, d.services)
      if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,80}$/.test(name))
        throw Error(tr('Идентификатор должен начинаться с латинской буквы или цифры.'))
      if (d.services.some((x) => x !== s && x.name.toLowerCase() === name.toLowerCase()))
        throw Error(tr('Этот идентификатор уже занят. Измените его в дополнительных настройках.'))
      const next = {
        type: s.type,
        name,
        label: f.label.trim() === name ? '' : f.label.trim(),
        port: Number(f.port) || 0,
        group: f.group === '/new/' ? checkTabName(f.newTabName, groupsOf(d)) : f.group,
        description: f.description,
        env,
        health: f.health,
        prepare: s.prepare,
        preset: kind,
      }
      if (!f.label.trim()) throw Error(tr('Введите название сервиса'))
      if (next.health && !next.port) throw Error(tr('Для HTTP-проверки укажите порт.'))
      if (isLocal) Object.assign(next, { command: f.command, dir: f.dir })
      else if (s.type === 'compose') Object.assign(next, { file: f.file, service: f.service })
      else Object.assign(next, { image: f.image, target: Number(f.target || f.port) })
      const services = adding ? [...d.services, next] : d.services.map((x) => (x === s ? next : x))
      if (board) {
        board.services = services
        board.off.delete(s.name)
        projectBoard()
        return false
      }
      const key = await call('save', { ...p, services }, p.id)
      if (group || f.group === '/new/') localStorage.setItem('tab/' + key, next.group)
      await init(key)
      toast(adding ? tr('Сервис добавлен') : tr('Изменения сохранены'))
    },
    adding
      ? btn('changeBack', ArrowLeft, tr('Назад'))
      : board
        ? btn('changeBack', ArrowLeft, tr('К проекту'))
        : btn('removeService', Trash2, tr('Убрать'), 'danger'),
    true,
  )
  $('[name=group]').onchange = (e) => {
    $('#tabField').hidden = e.target.value !== '/new/'
    if (!$('#tabField').hidden) $('[name=newTabName]').focus()
  }
  bind('changeTemplate', presetPicker)
  bind('changeBack', () => (adding ? presetPicker() : projectBoard()))
  bind('pickCompose', async () => {
    const file = await call('pick', d.root, 'yaml')
    if (file) $('input[name=file]').value = file
  })
  const el = (k) => dialog.querySelector('[name="' + k + '"]')
  const removeEvents = () => bindList('dropEnv', (_, b) => b.closest('.envRow').remove())
  removeEvents()
  bind('addEnv', () => {
    $('#envRows').insertAdjacentHTML('beforeend', envRow())
    removeEvents()
    $$('.envKey').at(-1).focus()
  })
  if (adding) {
    let touched = false
    el('name').oninput = () => (touched = true)
    el('label').oninput = () => {
      if (!touched) el('name').value = availableName(cleanName(el('label').value) || kind, d.services)
    }
  }
  if (isLocal) {
    let manual = !automatic
    const hint = $('#cmdHint')
    const sync = () => {
      if (!manual) el('command').value = commandFor(kind, folder, form())
      hint.textContent = manual
        ? tr('Команда сохранится как введена.')
        : tr('Команда создана по шаблону. Если вы измените её вручную, автоподстановка остановится.')
    }
    const dropdown = (key, label, list, current) =>
      `<label>${label}<select name="${key}">${options(list, current)}</select></label>`
    function controls() {
      let html = ''
      if (npmPresets.includes(kind)) {
        html =
          dropdown(
            'manager',
            tr('Менеджер пакетов'),
            ['npm', 'pnpm', 'yarn', 'bun'],
            folder.manager || 'npm',
          ) +
          dropdown(
            'task',
            tr('Сценарий package.json'),
            folder.scripts?.length ? folder.scripts : ['dev', 'start', 'serve'],
            folder.run || folder.scripts?.[0] || (kind === 'node' ? 'start' : 'dev'),
          )
      } else if (pyPresets.includes(kind)) {
        html = dropdown(
          'python',
          tr('Интерпретатор'),
          ['python', 'python3', ...(config.win ? ['py'] : [])],
          folder.py || (config.win ? 'python' : 'python3'),
        )
        if (kind === 'fastapi')
          html += field(
            'module',
            tr('Модуль приложения'),
            (folder.pythonEntry || 'main.py').replace(/\.py$/, '') + ':app',
          )
        else if (kind !== 'django')
          html += folder.pythonFiles?.length
            ? dropdown('entry', tr('Файл запуска'), folder.pythonFiles, folder.pythonEntry)
            : field('entry', tr('Файл запуска'), 'main.py')
      } else if (kind === 'js')
        html = folder.jsFiles?.length
          ? dropdown('entry', tr('Файл запуска'), folder.jsFiles, folder.jsEntry)
          : field('entry', tr('Файл запуска'), 'index.js')
      else if (isSpring)
        html = dropdown('build', tr('Система сборки'), ['gradle', 'maven'], folder.springBuild || 'gradle')
      $('#helpers').innerHTML = html ? `<div class="pair">${html}</div>` : ''
      if (html && manual)
        $('#helpers').insertAdjacentHTML(
          'beforeend',
          btn('generateCmd', RefreshCw, tr('Подставить команду по шаблону'), 'soft'),
        )
      bind('generateCmd', () => {
        manual = false
        sync()
        dialog.querySelector('[data-act=generateCmd]')?.remove()
      })
      $('#helpers').oninput = sync
      sync()
    }
    const recheck = async () => {
      const dir = el('dir').value
      const details = await call('inspectFolder', d.root, dir)
      if (!dialog.open || !el('dir') || el('dir').value !== dir) return
      if (!details) {
        hint.innerText = tr('Папка не найдена. Проверьте путь.')
        return
      }
      folder = details
      controls()
    }
    el('command').oninput = () => {
      if (!manual) {
        manual = true
        controls()
      }
      hint.textContent = tr('Используется введённая команда.')
    }
    el('port').oninput = sync
    el('dir').onchange = () => recheck().catch(error)
    bind('pickDir', async () => {
      const value = await call('pick', d.root, 'dir', el('dir').value)
      if (value) {
        el('dir').value = value
        await recheck()
      }
    })
    controls()
  }
  el('label').focus()
  el('label').select()
}

function rename(item, project = false) {
  const value = project ? item.name : showName(item)
  modal(
    project ? tr('Переименовать проект') : tr('Переименовать сервис'),
    field('value', tr('Новое название'), value, 'required maxlength=90') +
      `<p>${tr('Папки, команды и запущенные процессы останутся без изменений.')}</p>`,
    tr('Переименовать'),
    async (f) => {
      const name = f.value.trim()
      if (!name) throw Error(tr('Введите название'))
      const data = project
        ? { ...item, name }
        : { ...p, services: p.services.map((x) => (x === item ? { ...x, label: name } : x)) }
      await init(await call('save', data, data.id))
    },
  )
  $('input[name=value]').select()
}
async function repository() {
  const info = await call('gitInfo', p.id)

  const branch = info.branch || tr('Отдельный коммит')
  modal(
    'Git / ' + p.name,
    `<div class="repoTitle">${icon(GitBranch, 22)}<b>${esc(branch)}</b><div class="push"></div>${info.branch ? btn('copyBranch', Copy, tr('Копировать ветку'), 'soft') : ''}</div>
 <div class="details">${[
   [tr('Репозиторий'), info.repo || tr('Локальный проект без веб-ссылки')],
   [tr('Отслеживает'), info.upstream || tr('Не настроено')],
   [
     tr('Последний коммит'),
     info.hash ? info.hash + ' / ' + info.date + ' / ' + info.subject : tr('Пока нет коммитов'),
   ],
   [
     tr('Рабочие файлы'),
     info.changed === 0
       ? tr('Без изменений')
       : info.changed === null
         ? tr('Не удалось проверить')
         : tr('Есть локальные изменения'),
   ],
 ]
   .map(([key, v]) => `<div>${key}</div><b>${esc(v)}</b>`)
   .join('')}</div>
 ${!info.hash ? `<p class="hint">${tr('Git выбрал имя ветки. После первого коммита появится история и станет доступно переключение.')}</p>` : ''}
 <div class="line wrap">${info.repo ? btn('openRemote', ExternalLink, tr('Репозиторий'), 'outline') + btn('copyRemote', Copy, tr('Ссылка'), 'soft') : !info.hasOrigin ? btn('connectOrigin', Plus, tr('Привязать репозиторий'), 'outline') : ''}
 ${info.branchUrl ? btn('openBranch', GitBranch, tr('Открыть ветку'), 'outline') + btn('copyBranchUrl', Copy, tr('Ссылка на ветку'), 'soft') : ''}</div>
 ${
   info.branches.length
     ? `<div class="line"><strong>${tr('Локальные ветки')}</strong><small>${info.branches.length}</small></div>
 <div class="branchList">${info.branches.map((name, i) => `<button type="button" data-act="changeBranch" data-index="${i}" ${info.changed !== 0 || name === branch ? 'disabled' : ''}>${icon(GitBranch, 16)}<span>${esc(name)}</span><div class="push"></div>${name === branch ? tr('Текущая') : info.changed === 0 ? tr('Переключиться') : tr('Заблокировано')}</button>`).join('')}</div>
 <p class="hint">${info.changed === 0 ? tr('При переключении Git обновит файлы в папке проекта.') : tr('Сохраните изменения в Git перед переключением ветки.')}</p>`
     : ''
 }`,
    null,
    null,
    btn('repoFolder', FolderOpen, tr('Открыть папку'), 'outline'),
    true,
  )
  bind('repoFolder', () => call('folder', p.id))
  bind('connectOrigin', () => {
    modal(
      tr('Привязать репозиторий'),
      field(
        'url',
        tr('Адрес origin'),
        '',
        'type=url required placeholder="https://github.com/team/project.git"',
      ) +
        `<p>${tr('DevHarbor добавит адрес в локальные настройки Git для этой папки. Файлы останутся на компьютере. Push и загрузка изменений не выполняются.')}</p>`,
      tr('Привязать'),
      async (f) => {
        await call('connectOrigin', p.id, f.url.trim())
        await repository()
        return false
      },
      btn('returnRepo', ArrowLeft, tr('Назад')),
    )
    bind('returnRepo', repository)
  })
  bind('openRemote', () => call('gitOpen', p.id, 'repo'))
  bind('openBranch', () => call('gitOpen', p.id, 'branch'))
  for (const [a, text] of [
    ['copyBranch', branch],
    ['copyBranchUrl', info.branchUrl],
    ['copyRemote', info.repo],
  ])
    bind(a, async (b) => {
      await call('copy', text)
      b.innerText = tr('Скопировано')
    })
  bindList('changeBranch', (index) => {
    const name = info.branches[index]
    modal(
      tr('Переключить ветку?'),
      `<code>${esc(branch)} → ${esc(name)}</code><p>${tr('Git обновит файлы проекта. Работающие сервисы могут автоматически перезагрузиться.')}</p>`,
      tr('Переключить'),
      async () => {
        await call('switchBranch', p.id, name)
        await refresh()
        toast(`${tr('Текущая ветка /')} ` + name)
      },
      btn('returnRepo', ArrowLeft, tr('Назад')),
    )
    bind('returnRepo', repository)
  })
}
function removeService(s) {
  modal(
    tr('Убрать сервис из проекта?'),
    `<p>${esc(showName(s))} ${tr('будет исключён из списка. Файлы останутся на диске.')}</p>`,
    tr('Убрать'),
    async () => await init(await call('save', { ...p, services: p.services.filter((x) => x !== s) }, p.id)),
  )
}
function removeProject(item) {
  modal(
    tr('Убрать проект из списка?'),
    `<p>${tr('Файлы')} ${esc(item.name)} ${tr('останутся на диске.')}</p>`,
    tr('Убрать'),
    async () => {
      await call('save', null, item.id, true)
      await init()
    },
  )
}
async function projectMenu(item, anchor) {
  if (!item) return
  const choice = await menu(
    [
      ...(p === item ? [] : [['open', tr('Открыть проект')]]),
      ['name', tr('Переименовать…')],
      ['config', tr('Настройки проекта…')],
      null,
      ['folder', tr('Открыть папку')],
      ['copy', tr('Копировать путь')],
      ['repo', tr('Git и ветки…')],
      null,
      ['add', tr('Добавить сервис…')],
      ['compose', tr('Импорт Compose…')],
      null,
      ['remove', tr('Убрать из списка…')],
    ],
    anchor,
    item.name,
  )
  if (!choice) return
  if (choice === 'folder') return call('folder', item.id)
  if (choice === 'copy') {
    await call('copy', item.root)
    return toast(tr('Путь скопирован'))
  }
  if (choice === 'name') return rename(item, true)
  if (choice === 'remove') return removeProject(item)
  if (item !== p) await init(item.id)
  board = null
  if (choice === 'config') return projectEdit(p)
  if (choice === 'repo') return repository()
  if (choice === 'add') return presetPicker()
  if (choice === 'compose') {
    folders = await call('scan', p.root)
    return composePicker()
  }
}
async function serviceMenu(s, anchor) {
  if (!s) return
  const r = stateOf(s)
  const blocked = working || report?.busy || !report
  const choice = await menu(
    [
      ['details', tr('Подробности')],
      ['logs', tr('Показать логи')],
      null,
      ...(r.active
        ? [
            ['restart', tr('Перезапустить'), blocked],
            ['stop', tr('Остановить…'), blocked],
          ]
        : [['start', tr('Запустить'), blocked || ['external', 'unknown'].includes(r.state)]]),
      ...(r.port
        ? [
            ['open', tr('Открыть localhost:') + r.port, !r.open],
            ['copyPort', tr('Копировать порт')],
          ]
        : []),
      null,
      ['move', tr('Переместить во вкладку…')],
      ['edit', tr('Изменить…')],
      ['rename', tr('Переименовать…')],
      ['clone', tr('Дублировать…')],
      ['copy', tr('Копировать имя')],
      null,
      ['delete', tr('Убрать из проекта…')],
    ],
    anchor,
    showName(s),
  )
  if (!choice) return
  selected = s.name
  board = null
  switch (choice) {
    case 'move':
      return tabs.moveMenu(s, anchor)
    case 'details':
      return detail(s)
    case 'logs':
      return showLogs(selected)
    case 'start':
    case 'restart':
    case 'stop':
      return control(choice, [s])
    case 'open':
      return call('open', p.id, s.name)
    case 'edit':
      return serviceEdit(s)
    case 'rename':
      return rename(s)
    case 'clone':
      return serviceEdit(
        {
          ...s,
          name: availableName(s.name.slice(0, 68) + '-copy', p.services),
          label: showName(s) + ` ${tr('(копия)')}`,
          port: 0,
          health: '',
          duplicate: true,
        },
        true,
      )
    case 'delete':
      return removeService(s)
    case 'copyPort':
    case 'copy':
      await call('copy', choice === 'copy' ? s.name : String(r.port))
      toast(tr('Скопировано'))
      return
  }
}
function chooseTab(name) {
  const change = group !== name
  group = name
  localStorage.setItem('tab/' + p.id, name)
  if (change) {
    selected = query = ''
    if ($('.find input')) $('.find input').value = ''
    if ($('#rows')) $('#rows').scrollTop = 0
  }
  paint()
}
const tabs = tabTools({
  project: () => p,
  current: () => group,
  choose: chooseTab,
  async commit(action, next, message) {
    const key = p.id
    const updated = await call('tabs', key, action)
    config.projects = config.projects.map((item) => (item.id === key ? updated : item))
    if (p.id !== key) return
    p = updated
    if (next && !p.services.some((s) => s.name === selected && s.group === next)) selected = ''
    chooseTab(next)
    if (message) toast(message)
  },
  showName,
  modal,
  field,
  btn,
  esc,
  icon,
  tech,
  bind,
  bindList,
  control,
  error,
  canControl: (type, list) =>
    report &&
    !working &&
    !report.busy &&
    list.some((s) =>
      type === 'stop'
        ? stateOf(s).active
        : !stateOf(s).active && !['unknown', 'external'].includes(stateOf(s).state),
    ),
  addService: () => {
    board = null
    return presetPicker()
  },
})
document.addEventListener('contextmenu', (e) => {
  e.preventDefault()
  const at = (q) => e.target.closest(q)
  if (at('.context')) return
  closeMenu()
  if (at('input,textarea,pre,#output,code') || String(getSelection())) return textMenu(e, call).catch(error)
  if (dialog.open || dragging()) return
  const row = at('.row'),
    project = at('.project'),
    tab = at('.tabBox')
  if (tab) return tabs.tabMenu(tab.dataset.group, e).catch(error)
  if (row)
    return serviceMenu(
      p.services.find((s) => s.name === row.dataset.name),
      e,
    ).catch(error)
  if (project)
    return projectMenu(
      config.projects.find((x) => x.id === project.dataset.key),
      e,
    ).catch(error)
  if (at('.headingName')) return projectMenu(p, e).catch(error)
  if (at('.tools,.table')) return tabs.tabMenu(group, e).catch(error)
})

function detail(s) {
  const r = stateOf(s)
  modal(
    showName(s),
    `<div class="details">${[
      [tr('Назначение'), s.description?.replaceAll('\u00b7', '/')],
      [tr('Состояние'), states[r.state]],
      [tr('Готовность'), r.health],
      [tr('Порт'), r.port ? ':' + r.port + (r.open ? ` ${tr('/ открыт')}` : ` ${tr('/ закрыт')}`) : null],
      ['PID', r.pid],
      [
        tr('Запущен'),
        r.active && r.since ? new Date(r.since).toLocaleString(document.documentElement.lang) : null,
      ],
      [tr('Источник'), s.command || s.image || s.file + ' → ' + s.service],
      [tr('Каталог'), s.dir],
      ['HTTP', s.health],
      [tr('Подготовка'), s.prepare],
    ]
      .filter(([, v]) => v)
      .map(([k, v]) => `<div>${k}</div><b>${esc(v)}</b>`)
      .join('')}</div>
 ${r.detail ? `<pre class="reason">${esc(r.detail)}</pre>` : ''}`,
    null,
    null,
    btn('viewLogs', Terminal, tr('Логи'), 'outline') + btn('editService', Pencil, tr('Изменить'), 'outline'),
  )
}
function mcp() {
  const command = { command: 'node', args: [config.mcpPath, config.connection] }
  const client = (name, key, syntax, logo) => `<div class="agentCard">
    <strong>${icon(logo, 20)} ${name}</strong><code>${syntax}</code>
    ${btn(key, Plug, tr('Подключить'), 'outline', tr('Установить навык и зарегистрировать MCP'), config.mcp ? '' : 'disabled')}
    </div>`
  modal(
    tr('MCP-сервер'),
    `<p>${config.mcp ? tr('Подключите агенту навык DevHarbor и локальный MCP через установленный CLI. Нужен Node.js 22+. Настройки сохранятся для текущего пользователя.') : tr('Сначала включите MCP в настройках.')}</p>
    <div class="agentGrid">${client('Codex', 'connectCodex', '$devharbor', SquareTerminal)}${client('Claude Code', 'connectClaude', '/devharbor', siClaude)}</div>
    <p id="connectState" role="status">${tr('«Подними этот проект через DevHarbor и проверь логи»')}</p>
    <p class="hint">${tr('Агент видит пути и команды. Значения переменных скрыты. Изменения, запуск, остановка и передача логов требуют вашего подтверждения. Оставьте DevHarbor в трее.')}</p>
    <details class="advanced"><summary>${tr('Ручная настройка и другие клиенты')}</summary><div class="advFields">
    <label>${tr('Конфигурация JSON')}${area('json', json({ mcpServers: { devharbor: command } }), 6)}</label>
    <label>Codex / config.toml${area('toml', '[mcp_servers.devharbor]\ncommand = "node"\nargs = ' + JSON.stringify(command.args) + '\ntool_timeout_sec = 900', 5)}</label>
    <div class="line">${btn('copyJSON', Copy, 'JSON', 'outline')}${btn('copyToml', Copy, 'TOML', 'outline')}</div></div></details>`,
    null,
    null,
    '',
    true,
  )
  for (const [key, name] of [
    ['connectCodex', 'codex'],
    ['connectClaude', 'claude'],
  ])
    bind(key, async (button) => {
      button.disabled = true
      const status = $('#connectState')
      status.textContent = tr('Подключение…')
      $('.err').textContent = ''
      try {
        await call('connectClient', name)
        button.innerHTML = icon(Check) + tr('Подключено')
        status.textContent = tr('Готово. Откройте новую сессию клиента, чтобы использовать навык и MCP.')
      } catch (e) {
        button.disabled = false
        status.textContent = ''
        throw e
      }
    })
}
function settings() {
  const lang = config.language || 'auto'
  const systemName = config.systemLanguage === 'ru' ? 'Русский' : 'English'
  modal(
    tr('Настройки'),
    `<div class="pair"><label>${tr('Язык интерфейса')}<select name="language"><option value="auto" ${lang === 'auto' ? 'selected' : ''}>${tr('Системный /')} ${systemName}</option><option value="ru" ${lang === 'ru' ? 'selected' : ''}>Русский</option><option value="en" ${lang === 'en' ? 'selected' : ''}>English</option></select></label>
    <label>${tr('Интервал обновления')}<select name="interval">${[3, 5, 10, 30].map((n) => `<option value="${n}" ${config.interval === n ? 'selected' : ''}>${n} ${tr('с')}</option>`).join('')}</select></label></div><label class="check"><input name="mcp" type="checkbox" ${config.mcp ? 'checked' : ''}> ${tr('Включить локальный MCP-сервер')}</label>
 <label class="check"><input name="closeToTray" type="checkbox" ${config.closeToTray ? 'checked' : ''} ${config.trayAvailable ? '' : 'disabled'}> ${tr('Скрывать окно в трей при закрытии')}</label>
 <p class="hint">${config.trayAvailable ? tr('Щёлкните правой кнопкой по значку DevHarbor, чтобы проверить статусы, открыть логи или выйти.') : tr('Панель быстрого доступа недоступна на этой системе.')}</p>
 <p>DevHarbor ${esc(config.appVersion)} / ${tr('Конфигурация и логи')}</p><code>${esc(config.dir)}</code><p>${tr('Закрытие окна оставляет запущенные сервисы в работе.')}</p>`,
    tr('Сохранить'),
    async (f) => {
      const result = await call('settings', Number(f.interval), !!f.mcp, !!f.closeToTray, f.language)
      if (result?.reload) {
        dialog.close()
        await call('reloadLanguage')
        return false
      }
      const next = await call('init')
      const active = next.projects.find((x) => x.id === p?.id)
      // The project list may have changed while the settings form was open.
      // Never reuse a previous project's report with a missing selection.
      if (!active && (p || next.projects.length)) return init()
      config = next
      p = active
      frame()
      await refresh()
    },
    btn('exit', Unplug, tr('Выйти из DevHarbor'), 'soft'),
  )
}
async function operate(type, list) {
  if (working) return
  working = true
  paint()
  const key = p.id
  try {
    const request = call(
      'action',
      key,
      type,
      list.map((x) => x.name),
    )
    setTimeout(refresh, 200)
    await request
    toast(tr('Команда выполнена'))
  } finally {
    working = false
    await refresh()
  }
}
function control(type, list) {
  const active = list.filter((s) => stateOf(s).active)
  if (type === 'start') {
    const available = list.filter(
      (s) => !stateOf(s).active && !['external', 'unknown'].includes(stateOf(s).state),
    )
    if (!available.length) return toast(tr('Свободных сервисов для запуска нет'))
    return operate(type, available)
  }
  if (!active.length) return toast(tr('Нет запущенных сервисов под управлением'))
  const title = type === 'stop' ? tr('Остановить') : tr('Перезапустить')
  modal(
    title + ` ${tr('сервисы?')}`,
    `<p>${esc(p.name)} / ${active.length}</p><pre class="reason">${esc(active.map(showName).join('\n'))}</pre><p>${tr('Внешние процессы останутся в работе. Данные и тома Docker сохранятся.')}</p>`,
    title,
    () => {
      dialog.close()
      operate(type, active).catch(error)
    },
  )
}
function showLogs(name) {
  source = name
  paused = false
  baseline = ''
  hideBefore = 0
  collapsed = false
  logbar()
  logs()
  paint()
}
document.addEventListener('change', (e) => {
  if (e.target.id === 'source') showLogs(e.target.value)
})
document.addEventListener('input', (e) => {
  if (e.target.matches('.find input')) {
    query = e.target.value
    paint()
  }
})
document.addEventListener('dblclick', (e) => {
  const tab = e.target.closest('.tabBox')?.dataset.group
  if (tab) return tabs.rename(tab)
  if (e.target.closest('h1') && p) rename(p, true)
})
document.addEventListener('click', async (e) => {
  const button = e.target.closest('button'),
    a = button?.dataset.act
  if (!a) {
    const row = e.target.closest('.row')
    if (row && !dialog.open) {
      selected = row.dataset.name
      detail(p.services.find((x) => x.name === selected))
    }
    return
  }
  if (button.closest('.row')) selected = button.closest('.row').dataset.name
  const s = p?.services.find((x) => x.name === selected)
  try {
    switch (a) {
      case 'exit':
      case 'min':
      case 'max':
      case 'quit':
        return await call(a)
      case 'refresh':
        return refresh()
      case 'mcp':
        return mcp()
      case 'settings':
        return settings()
      case 'project':
        return await init(button.dataset.key)
      case 'journal':
      case 'services':
        page = a
        expanded = collapsed = false
        layout()
        return logs()
      case 'folder':
        return await call('folder', p.id)
      case 'filter':
        return chooseTab(button.dataset.group)
      case 'createTab':
        return tabs.members('')
      case 'members':
        return tabs.members(group)
      case 'manageTabs':
        return tabs.manage()
      case 'tabMenu':
        return await tabs.tabMenu(button.closest('.tabBox').dataset.group, button)
      case 'moveTab':
        return await tabs.moveMenu(s, button)
      case 'find': {
        const input = $('.find input')
        input.hidden = !input.hidden
        input.focus()
        if (input.hidden) {
          input.value = query = ''
          paint()
        }
        return
      }
      case 'add':
        return addProject()
      case 'local': {
        const root = await call('choose')
        if (root) await discover(root)
        return
      }
      case 'git':
        return modal(
          tr('Клонировать из Git'),
          field(
            'url',
            tr('Публичный HTTPS URL'),
            '',
            'type=url required placeholder="https://github.com/org/repo"',
          ) +
            `<p>${tr('После выбора папки проект будет загружен в новый подкаталог. Команды репозитория не запускаются.')}</p>`,
          tr('Выбрать папку'),
          async ({ url }) => {
            const dest = await call('choose')
            if (dest) await discover(await call('clone', url.trim(), dest))
            return false
          },
        )
      case 'import':
        board = null
        folders = await call('scan', p.root)
        return composePicker()
      case 'edit':
        return await projectEdit(p)
      case 'removeProject':
        return removeProject(board || p)
      case 'removeService':
        return removeService(s)
      case 'newService':
        board = null
        return await presetPicker()
      case 'editService':
        board = null
        return await serviceEdit(s)
      case 'projectMenu':
        return await projectMenu(p, button)
      case 'repository':
        return await repository()
      case 'cancel':
        return cancel()
      case 'more':
        return await serviceMenu(s, button)
      case 'detail':
        return detail(s)
      case 'start':
      case 'stop':
      case 'restart':
        return await control(a, [s])
      case 'stopGroup':
      case 'startGroup':
        return await control(a === 'stopGroup' ? 'stop' : 'start', services())
      case 'port':
        return await call('open', p.id, s.name)
      case 'viewLogs':
        dialog.close()
        return showLogs(selected)
      case 'pause':
        paused = !paused
        logbar()
        return logs()
      case 'expand':
        expanded = !expanded
        collapsed = false
        logbar()
        return logs()
      case 'collapse':
        collapsed = !collapsed
        expanded = false
        logbar()
        return logs()
      case 'clearLogs':
        hideBefore = Date.now()
        baseline += logText
        logText = ''
        $('#output').innerHTML = ''
        return
      case 'copyName':
      case 'copyLogs':
      case 'copyJSON':
      case 'copyToml':
      case 'copyPort':
        await call(
          'copy',
          a === 'copyName'
            ? s.name
            : a === 'copyLogs'
              ? logText
              : a === 'copyPort'
                ? String(stateOf(s).port)
                : a === 'copyJSON'
                  ? form().json
                  : form().toml,
        )
        toast(tr('Скопировано'))
        return
    }
  } catch (e) {
    error(e)
  }
})
document.addEventListener('keydown', (e) => {
  if (dialog.open || e.target.closest('input,textarea,select')) return
  const tab = e.target.closest('.tabBox')
  if (tab && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
    e.preventDefault()
    const names = ['', ...groupsOf(p)]
    const next =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? names.length - 1
          : (names.indexOf(tab.dataset.group) + (e.key === 'ArrowLeft' ? -1 : 1) + names.length) %
            names.length
    chooseTab(names[next])
    $('#tabs .active [role=tab]')?.focus({ preventScroll: true })
    return
  }
  if (e.key === 'F2' && p) {
    e.preventDefault()
    const s = p.services.find((x) => x.name === selected)
    if (tab?.dataset.group || (!s && group)) return tabs.rename(tab?.dataset.group || group)
    if (tab && !tab.dataset.group) return
    rename(s || p, !s)
    return
  }
  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyR') {
    e.preventDefault()
    refresh()
  }
  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyK' && $('.find input')) {
    e.preventDefault()
    $('.find input').hidden = false
    $('.find input').focus()
  }
})
function approvalBody(req) {
  if (req.data?.kind === 'logs')
    return `<p>${esc(req.project)} / <strong>${esc(req.data.name)}</strong></p><p>${tr('Передать клиенту MCP последние строки логов (до')} ${req.data.lines}${tr(')? Переменные окружения и типовые токены маскируются. В тексте могут остаться личные данные и другие секреты.')}</p>`
  if (Array.isArray(req.data))
    return `<p>${esc(req.project)} ${tr('/ Выбранные сервисы')}</p><pre class="reason">${esc(req.data.join('\n'))}</pre>`
  return `<p>${tr('Проверьте конфигурацию проекта')} <b>${esc(req.data.name)}</b> ${tr('перед заменой.')}</p><code>${esc(req.data.root)}</code>
 ${req.data.services
   .map(
     (
       s,
     ) => `<div class="approval"><strong>${esc(showName(s))}</strong> / ${esc(s.group)} ${s.port ? ' / :' + s.port : ''}
 <pre class="reason">${esc([s.dir, s.command, s.image, s.file, s.service, s.health, s.prepare].filter(Boolean).join('\n'))}</pre>
 ${Object.keys(s.env || {}).length ? `<small>${tr('Переменные /')} ${esc(Object.keys(s.env).join(', '))}</small>` : ''}</div>`,
   )
   .join('')}
 <details><summary>${tr('Все параметры, включая значения переменных')}</summary><pre class="reason">${esc(json(req.data))}</pre></details>`
}
let queued = { current: null, count: 0 }
function reviewNotice() {
  dialog.querySelector('.reviewNotice')?.remove()
  if (!dialog.open || !queued.current) return
  const remaining = queued.count - (confirmPending ? 1 : 0)
  if (remaining <= 0) return
  const note = document.createElement('div')
  note.className = 'reviewNotice'
  note.setAttribute('role', 'status')
  note.textContent = confirmPending
    ? `${tr('Ещё запросов в очереди MCP /')} ` + remaining
    : `${tr('Ожидают подтверждения MCP /')} ` +
      remaining +
      tr('. Сохраните изменения или закройте эту форму.')
  dialog.querySelector('.modhead').after(note)
}
function respond(allowed) {
  const key = confirmPending
  if (!key) return
  confirmPending = null
  queued = { current: null, count: 0 }
  dialog.close()
  call('approve', key, allowed)
    .then((ok) => {
      if (!ok) toast(tr('Запрос MCP уже завершён'), true)
    })
    .catch(error)
}
function showReview() {
  const req = queued.current
  if (!req || dialog.open || confirmPending) return reviewNotice()
  confirmPending = req.key
  modal(
    `${tr('Запрос MCP /')} ` + req.label,
    approvalBody(req),
    tr('Разрешить'),
    () => {
      respond(true)
      return false
    },
    '',
    true,
  )
  dialog.querySelector('.modfoot [data-act=cancel]').textContent = tr('Отклонить')
  call('reviewShown', req.key).catch(error)
}
function updateReviews(snapshot) {
  queued = snapshot
  if (confirmPending && confirmPending !== snapshot.current?.key) {
    confirmPending = null
    dialog.close()
    toast(tr('Запрос MCP больше не активен'))
  }
  showReview()
}
dialog.addEventListener('close', showReview)
window.stack.onRequest(updateReviews)
window.addEventListener('resize', () => tabs.reveal())
window.stack.onVisibility((visible) => {
  sleeping = !visible
  if (sleeping) {
    clearTimeout(timer)
    closeMenu()
    tabs.cancelDrag()
  } else if (config) refresh()
})
window.stack.onNotice((message) => toast(message, true))
let nextNavigation,
  pendingSync = false
async function navigate() {
  if (dialog.open || queued.current) return
  if (!nextNavigation) {
    if (pendingSync) {
      pendingSync = false
      await init(p?.id)
    }
    return
  }
  const { projectId, service } = nextNavigation
  nextNavigation = null
  pendingSync = false
  try {
    await init(projectId)
    if (service && p?.services.some((s) => s.name === service)) {
      selected = service
      const target = p.services.find((s) => s.name === service)
      if (group && group !== target.group) chooseTab(target.group || '')
      showLogs(service)
    }
  } catch (e) {
    error(e)
  }
}
window.stack.onNavigate((target) => {
  nextNavigation = target
  navigate().catch(error)
})
window.stack.onChange(() => {
  pendingSync = true
  navigate().catch(error)
})
dialog.addEventListener('close', () => navigate().catch(error))
init()
  .then(() => call('reviewReady'))
  .then(updateReviews)
  .catch(error)
