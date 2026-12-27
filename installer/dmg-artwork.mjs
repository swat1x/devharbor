import { Resvg } from '@resvg/resvg-js'
import fs from 'node:fs'

const layout = JSON.parse(fs.readFileSync('installer/dmg-layout.json'))
const { width, height, appX, applicationsX, iconY } = layout
const harbor = fs.readFileSync('installer/harbor.jpg').toString('base64')
const middle = (appX + applicationsX) / 2

// Only paint the backdrop. Both drop targets and their localized labels belong to Finder.
const source = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
<defs>
  <linearGradient id="tide" x1="0" x2="0" y1="0" y2="1">
    <stop stop-color="#031123" stop-opacity="0"/>
    <stop offset=".37" stop-color="#071728"/>
    <stop offset="1" stop-color="#040f1c"/>
  </linearGradient>
  <linearGradient id="direction">
    <stop stop-color="#38bcec"/><stop offset="1" stop-color="#80f6d2"/>
  </linearGradient>
  <radialGradient id="aura">
    <stop stop-color="#289fbd" stop-opacity=".33"/><stop offset="1" stop-color="#037a9c" stop-opacity="0"/>
  </radialGradient>
  <linearGradient id="dock" x2=".28" y2="1">
    <stop stop-color="#b2ecf6" stop-opacity=".09"/>
    <stop offset=".65" stop-color="#7dc4df" stop-opacity=".045"/>
    <stop offset="1" stop-color="#5896b5" stop-opacity=".09"/>
  </linearGradient>
</defs>
<rect width="${width}" height="${height}" fill="#031021"/>
<image href="data:image/jpeg;base64,${harbor}" y="-18" width="${width}" height="308" preserveAspectRatio="xMidYMin slice"/>
<rect y="216" width="${width}" height="${height - 216}" fill="url(#tide)"/>
<text x="44" y="101" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="54" letter-spacing="-2.6" fill="#f3f8ff">Dev<tspan fill="#74f2d2">Harbor</tspan></text>
${[appX, applicationsX].map((x) => `<g transform="translate(${x} ${iconY})">
  <ellipse rx="146" ry="134" fill="url(#aura)"/>
  <rect x="-87" y="-75" width="174" height="174" rx="33" fill="url(#dock)" stroke="#97e2fa" stroke-opacity=".23"/>
</g>`).join('')}
<g transform="translate(${middle} ${iconY})" fill="none" stroke="url(#direction)" stroke-linejoin="round" stroke-linecap="round">
  <path d="M-65 0h130M39-26 65 0 39 26" stroke-width="8"/>
</g>
</svg>`
fs.mkdirSync('build/dmg', { recursive: true })
for (const scale of [1, 2]) {
  const img = new Resvg(source, { fitTo: { mode: 'width', value: width * scale } }).render()
  if (img.width !== width * scale || img.height !== height * scale) throw Error('Wrong DMG artwork size')
  fs.writeFileSync('build/dmg/harbor' + (scale === 2 ? '@2x' : '') + '.png', img.asPng())
}
