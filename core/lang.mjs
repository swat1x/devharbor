import translations from './en.json' with { type: 'json' }

export function systemLanguage(value) {
  return /^ru(?:[-_.]|$)/i.test(String(value || '').trim()) ? 'ru' : 'en'
}
const renderer = typeof document !== 'undefined'
let current = renderer
  ? systemLanguage(new URLSearchParams(location.search).get('lang') || window.__DEVHARBOR_LOCALE__ || navigator.language)
  : 'ru'
if (renderer) document.documentElement.lang = current

export function setLanguage(preference, system) {
  current = ['ru', 'en'].includes(preference) ? preference : systemLanguage(system)
  return current
}
export const getLanguage = () => current
export function t(text) {
  return current === 'en' && Object.hasOwn(translations, text) ? translations[text] : text
}
