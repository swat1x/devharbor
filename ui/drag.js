import { t as tr } from '../core/lang.mjs'
// Track pointer motion ourselves so Chromium doesn't auto-scroll the document or start an OS drag.
let pending
export const dragging = () => !!pending
export function wireDrag({ start, finish, error }) {
  const end = (cancel = true) => {
    const drag = pending
    if (!drag) return
    pending = null
    if (!drag.ghost) return
    document.documentElement.classList.remove('dragging')
    drag.source.classList.remove('dragSource')
    drag.ghost.remove()
    drag.over?.classList.remove('dropTarget', 'beforeTab', 'afterTab')
    if (drag.source.hasPointerCapture?.(drag.id)) drag.source.releasePointerCapture(drag.id)
    if (!cancel && drag.over) finish(drag, drag.over).catch(error)
    // A real pointer release still sends a click to the captured row.
    const block = (e) => {
      e.preventDefault()
      e.stopImmediatePropagation()
    }
    document.addEventListener('click', block, { capture: true, once: true })
    setTimeout(() => document.removeEventListener('click', block, true), 0)
  }
  document.addEventListener('dragstart', (e) => {
    if (!e.target.closest('input,textarea')) e.preventDefault()
  })
  document.addEventListener('mousedown', (e) => {
    if (e.button === 1) e.preventDefault()
  })
  document.addEventListener('auxclick', (e) => {
    if (e.button === 1) e.preventDefault()
  })
  window.addEventListener('blur', () => end())
  document.addEventListener(
    'keydown',
    (e) => {
      if (pending && e.key === 'Escape') {
        e.preventDefault()
        e.stopImmediatePropagation()
        end()
      }
    },
    true,
  )
  document.addEventListener('pointercancel', () => end())
  document.addEventListener('pointerdown', (e) => {
    if (pending) end()
    if (e.button !== 0 || !e.isPrimary || document.querySelector('dialog[open]')) return
    if (e.target.closest('.controls,.port,.tabMore,.tabChip,.context')) return
    const source = e.target.closest('.row,.tabBox[data-group]:not([data-group=""])')
    if (!source) return
    const info = start(source)
    if (info) pending = { ...info, id: e.pointerId, x: e.clientX, y: e.clientY, source }
  })
  document.addEventListener('pointermove', (e) => {
    const d = pending
    if (!d || d.id !== e.pointerId) return
    if (!(e.buttons & 1)) return end()
    if (!d.ghost) {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return
      if (!d.source.isConnected) return end()
      // This remains usable on WebKit if focus changed before capture.
      try {
        d.source.setPointerCapture?.(d.id)
      } catch (error) {
        if (error.name !== 'NotFoundError') throw error
      }
      document.documentElement.classList.add('dragging')
      d.source.classList.add('dragSource')
      d.ghost = document.createElement('div')
      d.ghost.className = 'dragGhost'
      d.ghost.innerHTML = '<b></b><small></small>'
      d.ghost.querySelector('b').textContent = d.label
      document.body.append(d.ghost)
    }
    e.preventDefault()
    const hit = document.elementFromPoint(e.clientX, e.clientY)
    let target = hit?.closest('.tabBox,[data-act=createTab]')
    if (d.service ? target?.dataset.group === d.tab : !target?.dataset.group || target === d.source)
      target = null
    if (d.over !== target) {
      d.over?.classList.remove('dropTarget', 'beforeTab', 'afterTab')
      d.over = target
      if (target) {
        const after = target.offsetLeft > d.source.offsetLeft
        target.classList.add(d.service ? 'dropTarget' : after ? 'afterTab' : 'beforeTab')
      }
    }
    d.ghost.classList.toggle('ready', !!target)
    const name = target?.dataset.group
    d.ghost.querySelector('small').textContent = d.service
      ? !target
        ? tr('Перетащите на вкладку')
        : name === undefined
          ? tr('Создать вкладку')
          : name
            ? tr('Переместить в «') + name + '»'
            : tr('Убрать из вкладки')
      : !target
        ? tr('Изменить порядок вкладок')
        : tr('На место «') + name + '»'
    const left = Math.min(innerWidth - d.ghost.offsetWidth - 8, e.clientX + 13)
    const top = Math.min(innerHeight - d.ghost.offsetHeight - 8, e.clientY + 15)
    d.ghost.style.transform = 'translate(' + left + 'px,' + top + 'px)'
  })
  document.addEventListener('pointerup', (e) => {
    if (e.pointerId === pending?.id) end(false)
  })
  return end
}
