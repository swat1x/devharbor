import { t as tr } from '../core/lang.mjs'
import {
  createElement,
  ArrowLeft,
  ArrowRight,
  Boxes,
  Check,
  Clipboard,
  Copy,
  ExternalLink,
  FilePenLine,
  FolderOpen,
  GitBranch,
  Info,
  Layers,
  ListChecks,
  Logs,
  Pencil,
  Play,
  Plus,
  Redo2,
  RotateCw,
  Scissors,
  Settings2,
  Square,
  SquareDashedMousePointer,
  Trash2,
  Undo2,
  Unlink,
  FolderInput,
  SquarePlus,
  ArrowUpRight,
} from 'lucide'
import './menu.css'

const icons = {
  undo: Undo2,
  redo: Redo2,
  cut: Scissors,
  paste: Clipboard,
  selectAll: SquareDashedMousePointer,
  copy: Copy,
  copyPort: Copy,
  open: ExternalLink,
  name: Pencil,
  config: Settings2,
  folder: FolderOpen,
  repo: GitBranch,
  add: Plus,
  compose: Boxes,
  remove: Trash2,
  details: Info,
  logs: Logs,
  restart: RotateCw,
  stop: Square,
  start: Play,
  edit: FilePenLine,
  rename: Pencil,
  clone: Copy,
  delete: Trash2,
  move: FolderInput,
  members: ListChecks,
  create: SquarePlus,
  left: ArrowLeft,
  right: ArrowRight,
  manage: Layers,
  unassign: Unlink,
  active: Check,
  switch: ArrowUpRight,
}
let close
export const closeMenu = () => close?.()
export const menuOpen = () => !!close

// The top layer works both on the dashboard and above modal form controls.
export function menu(items, anchor, title = '') {
  closeMenu()
  const box = document.createElement('div')
  box.className = 'context'
  // Early system WebKit versions need a fixed-position menu inside the active dialog.
  if (box.showPopover) box.popover = 'manual'
  box.role = 'menu'
  box.setAttribute('aria-label', title || tr('Действия'))
  const target = anchor instanceof Element ? anchor : anchor?.target
  const rect = target?.getBoundingClientRect() ?? { left: 16, bottom: 16, top: 16 }
  const point = anchor && !(anchor instanceof Element) && (anchor.clientX || anchor.clientY)
  const x = point ? anchor.clientX : rect.left
  const y = point ? anchor.clientY : rect.bottom + 5
  if (title) {
    const header = document.createElement('div')
    header.textContent = title
    header.className = 'contextTitle'
    box.append(header)
  }
  for (const item of items) {
    if (!item) {
      box.append(document.createElement('hr'))
      continue
    }
    const [key, label, disabled, iconName, shortcut] = item
    const button = document.createElement('button')
    button.type = 'button'
    button.role = 'menuitem'
    button.dataset.choice = key
    button.disabled = !!disabled
    const span = document.createElement('span')
    span.textContent = label
    button.title = label
    button.append(
      createElement(icons[iconName || key] || Layers, { width: 16, height: 16, 'stroke-width': 1.75 }),
      span,
    )
    if (shortcut) {
      const kbd = document.createElement('kbd')
      kbd.textContent = shortcut
      button.append(kbd)
    }
    box.append(button)
  }
  ;(document.querySelector('dialog[open]') || document.body).append(box)
  box.showPopover?.()
  const w = box.offsetWidth,
    h = box.offsetHeight
  const left = Math.max(9, Math.min(x, innerWidth - w - 9))
  const top =
    y + h + 9 <= innerHeight ? y : Math.max(9, Math.min(innerHeight - h - 9, (point ? y : rect.top) - h - 5))
  box.style.left = left + 'px'
  box.style.top = top + 'px'
  const controls = [...box.querySelectorAll('button:enabled')]
  let cursor = -1
  const abort = new AbortController()
  const capture = { capture: true, signal: abort.signal }
  return new Promise((resolve) => {
    close = (choice) => {
      abort.abort()
      box.hidePopover?.()
      box.remove()
      close = null
      resolve(choice)
    }
    box.addEventListener('pointerdown', (event) => event.preventDefault())
    box.addEventListener('click', (event) => {
      event.stopPropagation()
      const button = event.target.closest('button:enabled')
      if (button) close(button.dataset.choice)
    })
    box.addEventListener('pointermove', (event) => {
      const idx = controls.indexOf(event.target.closest('button'))
      if (idx !== cursor) {
        controls[cursor]?.classList.remove('highlight')
        cursor = idx
      }
    })
    document.addEventListener(
      'pointerdown',
      (event) => {
        if (!box.contains(event.target)) close()
      },
      capture,
    )
    document.addEventListener(
      'wheel',
      (event) => {
        if (!box.contains(event.target)) close()
      },
      capture,
    )
    // Only losing the window should dismiss the menu. A closing form may
    // release focus from its last input after the user has right-clicked again.
    window.addEventListener('blur', () => close?.(), { signal: abort.signal })
    window.addEventListener('resize', () => close?.(), capture)
    document.addEventListener(
      'keydown',
      (e) => {
        e.stopImmediatePropagation()
        e.preventDefault()
        if (e.key === 'Escape' || e.key === 'Tab') return close()
        if (e.key === 'Enter' || e.key === ' ') return controls[cursor]?.click()
        if (!controls.length) return
        const old = cursor
        switch (e.key) {
          case 'ArrowDown':
            cursor = (cursor + 1) % controls.length
            break
          case 'ArrowUp':
            cursor = cursor <= 0 ? controls.length - 1 : cursor - 1
            break
          case 'Home':
            cursor = 0
            break
          case 'End':
            cursor = controls.length - 1
            break
          default:
            return
        }
        controls[old]?.classList.remove('highlight')
        const next = controls[cursor]
        next.classList.add('highlight')
        if (next.offsetTop < box.scrollTop) box.scrollTop = next.offsetTop
        if (next.offsetTop + next.offsetHeight > box.scrollTop + box.clientHeight)
          box.scrollTop = next.offsetTop + next.offsetHeight - box.clientHeight
      },
      capture,
    )
  })
}

export async function textMenu(e, call) {
  const field = e.target.closest('input:not([type=checkbox],[type=radio]),textarea,[contenteditable]')
  const editable = field && !field.readOnly && !field.disabled
  const selected = field ? field.selectionStart !== field.selectionEnd : !!String(getSelection())
  if (!field && !selected) return
  const secret = field?.type === 'password'
  const mod = navigator.platform.includes('Mac') ? '⌘' : 'Ctrl+'
  const action = await menu(
    [
      ...(editable
        ? [
            ['undo', tr('Отменить'), false, null, mod + 'Z'],
            ['redo', tr('Повторить'), false, null, mod + 'Shift+Z'],
            null,
            ['cut', tr('Вырезать'), !selected || secret, null, mod + 'X'],
          ]
        : []),
      ['copy', tr('Копировать'), !selected || secret, null, mod + 'C'],
      ...(editable ? [['paste', tr('Вставить'), false, null, mod + 'V']] : []),
      ...(field ? [null, ['selectAll', tr('Выделить всё'), false, null, mod + 'A']] : []),
    ],
    e,
  )
  if (action) await call('editCommand', action)
}
