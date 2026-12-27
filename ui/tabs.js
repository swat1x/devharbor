import { t as tr } from '../core/lang.mjs'
import { ChevronDown, ChevronUp, ListChecks, Pencil, Plus, Trash2, Search, Layers, ArrowRight } from 'lucide'
import { groupsOf, checkTabName } from '../core/groups.mjs'
import { menu } from './menu.js'
import { wireDrag } from './drag.js'
import './tabs.css'

export function tabTools({
  project,
  current,
  choose,
  commit,
  showName,
  modal,
  field,
  btn,
  esc,
  icon,
  tech,
  bind,
  bindList,
  addService,
  control,
  canControl,
  error,
}) {
  const tabs = () => groupsOf(project())
  const list = (tab) => project().services.filter((s) => !tab || s.group === tab)
  const $ = (q) => document.querySelector(q)
  const selectName = () => {
    const input = $('[name=tabName]')
    input.focus()
    input.select()
  }
  const input = (value = '') =>
    field(
      'tabName',
      tr('Название вкладки'),
      value,
      `required maxlength=60 autocomplete=off placeholder="${tr('Например, Фоновые задачи')}"`,
    )

  function render() {
    const strip = $('#tabs')
    const names = ['', ...tabs()]
    const markup = names
      .map((name) => {
        const active = current() === name
        const title = esc(name || tr('Все'))
        const count = list(name).length
        return `<div class="tabBox ${active ? 'active' : ''}" data-group="${esc(name)}">
        <button data-act="filter" role="tab" aria-selected="${active}" data-group="${esc(name)}" title="${title}"><b>${title}</b><span>${count}</span></button>
        ${name ? btn('tabMenu', ChevronDown, '', 'tabMore', tr('Действия вкладки «') + name + '»', 'aria-haspopup="menu"') : ''}</div>`
      })
      .join('')
    if (strip._markup !== markup) {
      const offset = strip.scrollLeft
      strip.innerHTML = markup
      strip._markup = markup
      strip.scrollLeft = offset
      reveal()
    }
    strip.onwheel = (e) => {
      if (!e.deltaY || e.ctrlKey || strip.scrollWidth <= strip.clientWidth) return
      e.preventDefault()
      strip.scrollLeft += e.deltaY
    }
  }
  function reveal() {
    const strip = $('#tabs')
    const tab = strip?.querySelector('.active')
    if (!tab) return
    const l = tab.offsetLeft,
      r = l + tab.offsetWidth
    if (l < strip.scrollLeft) strip.scrollLeft = l
    else if (r > strip.scrollLeft + strip.clientWidth) strip.scrollLeft = r - strip.clientWidth
  }
  function rename(tab) {
    modal(tr('Переименовать вкладку'), input(tab), tr('Сохранить'), async (f) => {
      const target = checkTabName(f.tabName, tabs(), tab)
      await commit(
        { type: 'rename', tab, target },
        current() === tab ? target : current(),
        tr('Название вкладки сохранено'),
      )
    })
    selectName()
  }
  function members(tab, include = []) {
    const create = !tab
    const all = list()
    const rows = all
      .map((s) => {
        const checked = create ? include.includes(s.name) : s.group === tab
        return `<label class="sortRow check member" data-search="${esc((showName(s) + ' ' + s.name + ' ' + (s.group || '')).toLowerCase())}">
        <input type="checkbox" class="membership" value="${esc(s.name)}" ${checked ? 'checked' : ''}>
        ${tech(s)}<span class="sortName"><b>${esc(showName(s))}</b><small>${esc(s.name)}${s.port ? ' / :' + s.port : ''}</small></span>
        <span class="origin">${esc(s.group || tr('Без вкладки'))}</span></label>`
      })
      .join('')
    const description = create
      ? tr('Можно оставить вкладку пустой. Выбранные сервисы перейдут в неё из текущих вкладок.')
      : tr('Выбранные сервисы перейдут в эту вкладку. Если снять отметку, сервис останется только в «Все».')
    modal(
      create ? tr('Новая вкладка') : `${tr('Сервисы /')} ` + tab,
      (create ? input() : '') +
        (rows
          ? `<div class="memberHeader"><strong>${tr('Сервисы')}</strong><span id="totalMembers"></span><div class="push"></div>${btn('toggleMembers', ListChecks, tr('Выбрать все'), 'soft')}</div>
        <p class="hint">${description} ${tr('Порядок запуска сохранится.')}</p>
        ${all.length > 5 ? `<div class="memberFilter">${icon(Search, 15)}<input placeholder="${tr('Найти сервис или вкладку')}" aria-label="${tr('Поиск сервиса')}" id="memberSearch"></div>` : ''}
        <div class="sortList membershipList">${rows}<p class="hint" id="noMembers" hidden>${tr('Ничего не найдено')}</p></div>`
          : `<p>${tr('После создания вкладки можно добавить в неё сервисы.')}</p>`),
      create ? tr('Создать вкладку') : tr('Сохранить'),
      async (f) => {
        const name = create ? checkTabName(f.tabName, tabs()) : tab
        const names = [...document.querySelectorAll('.membership:checked')].map((el) => el.value)
        await commit(
          { type: create ? 'create' : 'members', tab: name, names },
          name,
          create ? tr('Вкладка создана') : tr('Состав вкладки сохранён'),
        )
      },
    )
    if (create) selectName()
    if (!rows) return
    const choices = [...document.querySelectorAll('.membership')]
    const visible = () => choices.filter((el) => !el.closest('.member').hidden)
    const update = () => {
      const scope = visible()
      $('#totalMembers').textContent =
        choices.filter((el) => el.checked).length + ` ${tr('из')} ` + choices.length
      $('#noMembers').hidden = !!scope.length
      const button = $('[data-act=toggleMembers]')
      button.disabled = !scope.length
      button.lastChild.textContent =
        scope.length && scope.every((el) => el.checked) ? tr('Снять выбор') : tr('Выбрать все')
    }
    choices.forEach((el) => (el.onchange = update))
    bind('toggleMembers', () => {
      const scope = visible()
      const on = !scope.every((el) => el.checked)
      scope.forEach((el) => (el.checked = on))
      update()
    })
    const filter = $('#memberSearch')
    if (filter)
      filter.oninput = () => {
        document
          .querySelectorAll('.member')
          .forEach((el) => (el.hidden = !el.dataset.search.includes(filter.value.trim().toLowerCase())))
        update()
      }
    update()
  }
  function remove(tab) {
    const count = list(tab).length
    const options = tabs()
      .filter((x) => x !== tab)
      .map((x) => `<option value="${esc(x)}">${esc(x)}</option>`)
      .join('')
    modal(
      tr('Удалить вкладку «') + tab + '»?',
      count
        ? `<p>${tr('Сервисов во вкладке /')} ${count}${tr('. Все они останутся в проекте и продолжат работать.')}</p>
        <label>${tr('Куда поместить сервисы')}<select name="destination"><option value="">${tr('Без вкладки / показывать в «Все»')}</option>${options}</select></label>`
        : `<p>${tr('Эта вкладка пуста. Остальные вкладки сохранятся.')}</p>`,
      tr('Удалить вкладку'),
      async (f) => {
        const target = f.destination || ''
        await commit(
          { type: 'delete', tab, target },
          tab === current() ? target : current(),
          tr('Вкладка удалена'),
        )
      },
    )
  }
  async function move(s, target) {
    if (target === s.group) return
    await commit(
      { type: 'move', names: [s.name], target },
      current(),
      showName(s) + ' → ' + (target || tr('Без вкладки')),
    )
  }
  async function moveMenu(s, anchor) {
    const names = tabs()
    const choice = await menu(
      [
        ...names.map((name, i) => [
          String(i),
          name,
          name === s.group,
          name === s.group ? 'active' : 'manage',
        ]),
        ...(names.length ? [null] : []),
        ['create', tr('В новую вкладку…')],
        ...(s.group ? [['unassign', tr('Убрать из вкладки')]] : []),
      ],
      anchor,
      `${tr('Переместить /')} ` + showName(s),
    )
    if (!choice) return
    if (choice === 'create') return members('', [s.name])
    return move(s, choice === 'unassign' ? '' : names[Number(choice)])
  }
  async function order(tab, target) {
    return commit({ type: 'order', tab, target }, current())
  }
  function manage() {
    const names = tabs()
    modal(
      tr('Вкладки проекта'),
      `<p>${tr('Перетаскивайте вкладки для изменения порядка. Для переноса сервисов используйте «Состав» или перетащите строку на вкладку.')}</p>
      ${
        names.length
          ? `<div class="sortList">${names
              .map((name, i) => {
                const at = 'data-index="' + i + '"'
                return `<div class="sortRow tabSetting">
          ${icon(Layers)}<button type="button" class="sortName" data-act="tabOpen" ${at} title="${tr('Перейти во вкладку')}"><b>${esc(name)}</b><small>${tr('Сервисов /')} ${list(name).length}</small></button>
          ${btn('tabMembers', ListChecks, tr('Состав'), 'soft', tr('Выбрать сервисы'), at)}
          ${btn('tabUp', ChevronUp, '', '', tr('Выше'), at + (i === 0 ? ' disabled' : ''))}
          ${btn('tabDown', ChevronDown, '', '', tr('Ниже'), at + (i === names.length - 1 ? ' disabled' : ''))}
          ${btn('tabRename', Pencil, '', '', tr('Переименовать вкладку'), at)}
          ${btn('tabDelete', Trash2, '', 'remove', tr('Удалить вкладку'), at)}
        </div>`
              })
              .join('')}</div>`
          : `<p class="hint">${tr('Пока видна только вкладка «Все». Создайте первую вкладку и выберите нужные сервисы.')}</p>`
      }`,
      null,
      null,
      btn('addTab', Plus, tr('Новая вкладка'), 'primary'),
      true,
    )
    bind('addTab', () => members(''))
    bindList('tabMembers', (i) => members(names[i]))
    bindList('tabRename', (i) => rename(names[i]))
    bindList('tabDelete', (i) => remove(names[i]))
    bindList('tabOpen', (i) => {
      $('dialog').close()
      choose(names[i])
    })
    for (const [act, step] of [
      ['tabUp', -1],
      ['tabDown', 1],
    ])
      bindList(act, async (i) => {
        const offset = $('.sortList').scrollTop
        await order(names[i], Number(i) + step)
        manage()
        $('.sortList').scrollTop = offset
      })
  }
  async function tabMenu(tab, anchor) {
    const index = tabs().indexOf(tab)
    const selected = list(tab)
    const choice = await menu(
      [
        ...(tab
          ? [
              ['members', tr('Выбрать сервисы…')],
              ['rename', tr('Переименовать вкладку…'), false, null, 'F2'],
              null,
            ]
          : []),
        ['add', tab ? tr('Новый сервис во вкладке…') : tr('Добавить сервис…')],
        ['start', tab ? tr('Запустить вкладку') : tr('Запустить все'), !canControl('start', selected)],
        ['stop', tab ? tr('Остановить вкладку…') : tr('Остановить все…'), !canControl('stop', selected)],
        null,
        ...(tab && tabs().length > 1
          ? [
              ['left', tr('Сдвинуть влево'), index === 0],
              ['right', tr('Сдвинуть вправо'), index === tabs().length - 1],
            ]
          : []),
        ['create', tr('Создать вкладку…')],
        ['manage', tr('Управление вкладками…')],
        ...(tab ? [null, ['delete', tr('Удалить вкладку…')]] : []),
      ],
      anchor,
      (tab || tr('Все сервисы')) + ' / ' + selected.length,
    )
    switch (choice) {
      case 'members':
        return members(tab)
      case 'rename':
        return rename(tab)
      case 'delete':
        return remove(tab)
      case 'left':
        return order(tab, index - 1)
      case 'right':
        return order(tab, index + 1)
      case 'manage':
        return manage()
      case 'create':
        return members('')
      case 'add':
        choose(tab)
        return addService()
      case 'start':
      case 'stop':
        return control(choice, selected)
    }
  }
  const cancelDrag = wireDrag({
    error,
    start(source) {
      if (source.dataset.name) {
        const service = list().find((s) => s.name === source.dataset.name)
        return service && { service, tab: service.group, label: showName(service) }
      }
      return { tab: source.dataset.group, label: source.dataset.group }
    },
    async finish(drag, target) {
      if (!drag.service) return order(drag.tab, tabs().indexOf(target.dataset.group))
      if (target.dataset.act === 'createTab') return members('', [drag.service.name])
      await move(drag.service, target.dataset.group)
    },
  })
  return { render, tabMenu, members, rename, manage, moveMenu, reveal, cancelDrag }
}
