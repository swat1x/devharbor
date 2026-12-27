// Compare locally with GitHub's published release digests. Never send file bytes or names.
;(() => {
  const box = document.querySelector('.file-picker')
  if (!box || !window.crypto?.subtle || !File.prototype.arrayBuffer || !window.AbortController) return
  const picker = box.querySelector('input')
  const result = box.querySelector('output')
  const labels = new Map([
    ['DevHarbor-macOS-Apple-Silicon.dmg', 'Apple silicon'],
    ['DevHarbor-macOS-Intel.dmg', 'Mac Intel'],
  ])
  const copy = {
    en: {
      wrong: 'Choose a downloaded .dmg file for Mac.',
      busy: 'Checking the DMG on this device…',
      retry: 'Could not verify this file. Compare the SHA-256 checksum manually.',
      mismatch: 'No match in the latest release. Do not open this file. Download the latest DMG again.',
      ok: (info) => 'SHA-256 matches ' + info + '. Apple has not notarized this build.',
    },
    ru: {
      wrong: 'Выберите скачанный файл .dmg для Mac.',
      busy: 'Проверяем DMG на вашем устройстве…',
      retry: 'Проверка недоступна. Сверьте SHA-256 вручную.',
      mismatch: 'Файл не совпадает с последним релизом. Не открывайте его. Скачайте новый DMG.',
      ok: (info) => 'SHA-256 совпадает с релизом ' + info + '. Проверку Apple сборка не проходила.',
    },
  }
  let state = ''
  let detail = ''
  let current
  function render() {
    const message = copy[document.documentElement.lang][state]
    result.textContent = typeof message === 'function' ? message(detail) : message || ''
    result.dataset.state = state
  }
  function report(code, info = '') {
    state = code
    detail = info
    render()
  }
  box.hidden = false
  document.addEventListener('devharbor:language', render)
  picker.addEventListener('change', async () => {
    const file = picker.files[0]
    picker.value = ''
    if (!file) return
    current?.abort()
    const request = new AbortController()
    current = request
    if (!/\.dmg$/i.test(file.name) || !file.size) return report('wrong')
    report('busy')
    const timeout = setTimeout(() => request.abort(), 12000)
    try {
      const response = await fetch('https://api.github.com/repos/swat1x/devharbor/releases/latest', {
        signal: request.signal,
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        cache: 'no-store',
      })
      if (!response.ok) throw Error()
      const release = await response.json()
      clearTimeout(timeout)
      if (current !== request) return
      const assets = release.assets.filter((asset) => labels.has(asset.name) && asset.state === 'uploaded')
      if (
        release.draft ||
        release.prerelease ||
        !/^v\d+\.\d+\.\d+$/.test(release.tag_name) ||
        assets.length !== labels.size ||
        assets.some((asset) => !/^sha256:[a-f0-9]{64}$/.test(asset.digest))
      )
        throw Error()
      // Only read files of a published DMG size. A renamed download is fine.
      const candidates = assets.filter((asset) => asset.size === file.size)
      if (!candidates.length) return report('mismatch')
      if (file.size > 300 * 1024 * 1024) return report('retry')
      const bytes = await file.arrayBuffer()
      if (current !== request) return
      const sum = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
      if (current !== request) return
      const digest = 'sha256:' + Array.from(sum, (n) => n.toString(16).padStart(2, '0')).join('')
      const found = candidates.find((asset) => asset.digest === digest)
      if (!found) return report('mismatch')
      report('ok', release.tag_name + ' / ' + labels.get(found.name))
    } catch {
      if (current === request) report('retry')
    } finally {
      clearTimeout(timeout)
      if (current === request) current = undefined
    }
  })
})()
