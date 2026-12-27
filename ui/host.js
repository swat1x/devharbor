// Only a typed IPC channel joins the local WebView with the desktop engine.
// Documentation screenshots supply an in-memory implementation instead.
import { Channel, invoke, isTauri } from '@tauri-apps/api/core'

if (isTauri()) {
  const panel = location.pathname.endsWith('/tray.html')
  const listeners = new Map()
  const listen = (event) => (fn) => listeners.set(event, fn)
  const channel = new Channel(({ event, data }) => listeners.get(event)?.(data))
  const ready = invoke('subscribe', { channel })
  const call = async (method, ...args) => {
    try {
      await ready
      if (method === 'editCommand') {
        const [action] = args
        if (action === 'paste') {
          const field = document.activeElement
          if (!field?.matches('input:not([readonly]), textarea:not([readonly])')) return
          const text = await invoke('desktop', { method: 'paste', args: [] })
          if (field === document.activeElement) document.execCommand('insertText', false, text)
          return
        }
        if (action === 'copy' || action === 'cut') {
          const field = document.activeElement
          if (field?.type === 'password') return
          const text = field?.matches('input,textarea')
            ? field.value.slice(field.selectionStart, field.selectionEnd)
            : String(getSelection())
          if (!text) return
          await call('copy', text)
          if (action === 'cut' && field === document.activeElement) document.execCommand('delete')
          return
        }
        if (['undo', 'redo', 'selectAll'].includes(action)) document.execCommand(action)
        return
      }
      const result = await invoke('desktop', { method, args })
      if (method === 'reloadLanguage') location.replace('./index.html?lang=' + result)
      return result
    } catch (reason) {
      throw reason instanceof Error ? reason : new Error(String(reason))
    }
  }
  if (panel) {
    window.panel = { call, onSummary: listen('summary') }
  } else {
    window.stack = {
      call,
      onRequest: listen('request'),
      onChange: listen('change'),
      onNavigate: listen('navigate'),
      onVisibility: listen('visibility'),
      onNotice: listen('notice'),
    }
    const bar = (e) => e.target.closest('#bar') && !e.target.closest('button,input,select,a,textarea')
    document.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || !bar(e)) return
      e.preventDefault()
      call(e.detail === 2 ? 'max' : 'dragWindow').catch(() => {})
    })
    document.addEventListener('visibilitychange', () => listeners.get('visibility')?.(!document.hidden))
  }
}
