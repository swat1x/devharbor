import fs from 'node:fs'
import { Resvg } from '@resvg/resvg-js'

const logo = fs
  .readFileSync('ui/logo.svg', 'utf8')
  .replace(/^<svg[^>]*>/, '')
  .replace('</svg>', '')
const waves = Array.from({ length: 54 }, (_, i) => {
  const t = i / 54
  return `<path d="M-50 ${185 + 115 * t} C 22 ${139 + 136 * t} 95 ${340 - 95 * t} 215 ${158 + 69 * t}" fill="none" stroke="url(#aqua)" stroke-opacity="${0.17 + 0.54 * Math.sin(t * Math.PI)}" stroke-width=".58"/>`
}).join('')
const source = `<svg xmlns="http://www.w3.org/2000/svg" width="656" height="1256" viewBox="0 0 164 314">
  <defs>
    <radialGradient id="sky" cx="48%" cy="28%" r="80%"><stop stop-color="#173c47"/><stop offset="1" stop-color="#0e121c"/></radialGradient>
    <linearGradient id="aqua"><stop stop-color="#2a7af7"/><stop offset="1" stop-color="#3ff5c9"/></linearGradient>
  </defs>
  <rect width="164" height="314" fill="url(#sky)"/>
  <g transform="translate(49 61) scale(1.375)">${logo}</g>
  ${waves}
</svg>`
fs.mkdirSync('build', { recursive: true })
fs.writeFileSync('build/welcome.png', new Resvg(source).render().asPng())
