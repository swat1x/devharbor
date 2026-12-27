const language = document.querySelector('.language')
const screenLink = document.querySelector('.screen')
const screenshot = screenLink.querySelector('img')
const lightbox = document.querySelector('dialog')
const large = lightbox.querySelector('img')
const captions = {
  en: screenshot.alt,
  ru: 'DevHarbor показывает сервисы проекта, порты и проверки здоровья Postgres, Redis, двух API на Spring и фронтенда на Nuxt.',
}
const titles = {
  en: document.title,
  ru: 'DevHarbor — Локальная среда разработки для Windows и macOS',
}
const text = Array.from(document.querySelectorAll('[data-ru]'), (node) => [node, node.textContent])
const labels = Array.from(document.querySelectorAll('[data-ru-label]'), (node) => [
  node,
  node.getAttribute('aria-label'),
])
const links = Array.from(document.querySelectorAll('[data-ru-url]'), (node) => [node, node.href])
function setLanguage(lang) {
  const ru = lang === 'ru'
  document.documentElement.lang = lang
  document.title = titles[lang]
  for (const [node, english] of text) node.textContent = ru ? node.dataset.ru : english
  for (const [node, english] of labels) node.setAttribute('aria-label', ru ? node.dataset.ruLabel : english)
  for (const [node, english] of links) node.href = ru ? node.dataset.ruUrl : english
  language.querySelector('span').textContent = ru ? 'EN' : 'RU'
  language.title = ru ? 'English' : 'Русский'
  language.setAttribute('aria-label', ru ? 'Switch to English' : 'Переключить на русский')
  language.lang = ru ? 'en' : 'ru'
  language.hidden = false
  screenLink.href = 'assets/app-' + lang + '.png'
  if (screenshot.src !== screenLink.href) screenshot.src = screenLink.href
  screenshot.alt = captions[lang]
}
let preferred = /^ru(?:-|$)/i.test(navigator.language) ? 'ru' : 'en'
try {
  const saved = localStorage.getItem('devharbor.language')
  if (saved === 'en' || saved === 'ru') preferred = saved
} catch {}
setLanguage(preferred)
language.addEventListener('click', () => {
  const lang = document.documentElement.lang === 'ru' ? 'en' : 'ru'
  setLanguage(lang)
  try {
    localStorage.setItem('devharbor.language', lang)
  } catch {}
})
if (typeof lightbox.showModal === 'function') {
  screenLink.addEventListener('click', (event) => {
    if (event.ctrlKey || event.shiftKey || event.metaKey || event.altKey || event.button) return
    event.preventDefault()
    large.src = screenshot.src
    large.alt = screenshot.alt
    lightbox.showModal()
  })
  lightbox.addEventListener('click', (event) => {
    if (event.target === lightbox) lightbox.close()
  })
  lightbox.addEventListener('close', () => screenLink.focus({ preventScroll: true }))
}
