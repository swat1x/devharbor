import { t as tr } from './lang.mjs'
// Empty string means unassigned. "All" is a view, never a stored tab.
const key = (name) => name.trim().normalize('NFC').toLowerCase()
export function groupsOf(project) {
  const values = new Map()
  for (const name of [...(project.groups || []), ...project.services.map((s) => s.group)]) {
    if (typeof name === 'string' && name.trim() && !values.has(key(name))) values.set(key(name), name.trim())
  }
  return [...values.values()]
}
export function normalizeGroups(project) {
  if (
    project.groups !== undefined &&
    (!Array.isArray(project.groups) || project.groups.some((x) => typeof x !== 'string' || !x.trim()))
  )
    throw Error(tr('Укажите список названий вкладок'))
  const groups = groupsOf(project)
  if (groups.length > 200) throw Error(tr('Не больше 200 вкладок в проекте'))
  const names = new Map(groups.map((name) => [key(name), name]))
  const services = project.services.map((s) => ({
    ...s,
    group: s.group ? names.get(key(s.group)) || '' : '',
  }))
  return { ...project, groups, services }
}
export function checkTabName(value, names, current) {
  const name = typeof value === 'string' ? value.trim() : ''
  if (!name || name.length > 60 || /[\u0000-\u001f]/.test(name))
    throw Error(tr('Введите название от 1 до 60 символов'))
  if (['все', 'всё', 'без вкладки', 'all', 'unassigned'].includes(key(name)))
    throw Error(tr('Это название зарезервировано. Выберите другое.'))
  if (names.some((x) => x !== current && key(x) === key(name))) throw Error(tr('Такая вкладка уже есть'))
  return name
}
// Tab edits never change service identity, launch order or runtime configuration.
export function editTabs(project, action) {
  const groups = groupsOf(project)
  let services = project.services
  const { type, tab, target, names } = action
  const index = groups.indexOf(tab)
  const exists = (name) => {
    if (!groups.includes(name)) throw Error(tr('Вкладка не найдена. Обновите список.'))
  }
  const assign = (selected, dest, removeOthers = false) => {
    if (dest !== '') exists(dest)
    if (!Array.isArray(selected) || selected.some((name) => !services.some((x) => x.name === name)))
      throw Error(tr('Сервис не найден'))
    const set = new Set(selected)
    services = services.map((s) =>
      set.has(s.name) ? { ...s, group: dest } : removeOthers && s.group === dest ? { ...s, group: '' } : s,
    )
  }
  if (type === 'create') {
    const name = checkTabName(tab, groups)
    groups.push(name)
    if (names) assign(names, name)
  } else if (type === 'move') {
    assign(names, target)
  } else {
    exists(tab)
    if (type === 'members') assign(names, tab, true)
    else if (type === 'rename') {
      const name = checkTabName(target, groups, tab)
      groups[index] = name
      assign(
        services.filter((x) => x.group === tab).map((x) => x.name),
        name,
      )
    } else if (type === 'delete') {
      if (target === tab) throw Error(tr('Выберите другую вкладку'))
      groups.splice(index, 1)
      assign(
        services.filter((x) => x.group === tab).map((x) => x.name),
        target,
      )
    } else if (type === 'order') {
      if (!Number.isInteger(target) || target < 0 || target >= groups.length)
        throw Error(tr('Проверьте позицию вкладки'))
      groups.splice(index, 1)
      groups.splice(target, 0, tab)
    } else throw Error(tr('Действие с вкладкой не поддерживается'))
  }
  return normalizeGroups({ ...project, groups, services })
}
