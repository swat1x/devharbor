import { build } from 'esbuild'
import { Resvg } from '@resvg/resvg-js'
import fs from 'node:fs'
import path from 'node:path'
fs.mkdirSync('dist', { recursive: true })
fs.cpSync('skills/devharbor', 'dist/skills/devharbor', { recursive: true })
const png = new Resvg(fs.readFileSync('ui/logo.svg'), { fitTo: { mode: 'width', value: 256 } })
  .render()
  .asPng()
fs.writeFileSync('dist/icon.png', png)
for (const [tone, fill] of Object.entries({
  grey: '#9aa9be',
  green: '#50ecaa',
  amber: '#ffbf52',
  red: '#ff6078',
})) {
  const logo = fs
    .readFileSync('ui/logo.svg', 'utf8')
    .replace(
      '</svg>',
      `<circle cx="38" cy="37" r="10" stroke="#101720" stroke-width="3" fill="${fill}"/></svg>`,
    )
  fs.writeFileSync(
    'dist/tray-' + tone + '.png',
    new Resvg(logo, { fitTo: { mode: 'width', value: 64 } }).render().asPng(),
  )
}
const header = Buffer.from('00000100010000000000010020000000000016000000', 'hex')
header.writeUInt32LE(png.length, 14)
fs.writeFileSync('dist/icon.ico', Buffer.concat([header, png]))
const chunk = (code, data) => {
  const start = Buffer.alloc(8)
  start.write(code)
  start.writeUInt32BE(data.length + 8, 4)
  return Buffer.concat([start, data])
}
fs.writeFileSync(
  'dist/icon.icns',
  chunk(
    'icns',
    Buffer.concat(
      [
        ['icp4', 16],
        ['icp5', 32],
        ['icp6', 64],
        ['ic07', 128],
        ['ic08', 256],
        ['ic09', 512],
        ['ic10', 1024],
      ].map(([type, width]) =>
        chunk(
          type,
          new Resvg(fs.readFileSync('ui/logo.svg'), { fitTo: { mode: 'width', value: width } })
            .render()
            .asPng(),
        ),
      ),
    ),
  ),
)
for (const name of ['manrope', 'jetbrains-mono'])
  fs.copyFileSync('node_modules/@fontsource-variable/' + name + '/LICENSE', 'dist/' + name + '-LICENSE')
for (const file of ['index.html', 'tray.html', 'logo.svg']) fs.copyFileSync('ui/' + file, 'dist/' + file)
const builds = await Promise.all([
  build({
    entryPoints: ['ui/app.js', 'ui/tray.js'],
    bundle: true,
    minify: true,
    outdir: 'dist',
    loader: { '.woff2': 'file' },
    target: ['chrome110', 'safari16.4'],
    metafile: true,
  }),
  build({
    entryPoints: ['mcp.mjs', 'agent/connect.mjs'],
    bundle: true,
    minify: true,
    metafile: true,
    outdir: 'dist',
    entryNames: '[name]',
    outExtension: { '.js': '.cjs' },
    platform: 'node',
    target: 'node22',
    format: 'cjs',
  }),
])
// Embed only WebView assets. Keep the optional stdio client and skill outside
// the WebView, available at their previous on-disk paths.
const web = 'build/web'
fs.rmSync(web, { recursive: true, force: true })
fs.mkdirSync(web, { recursive: true })
for (const name of [
  'dist/index.html',
  'dist/tray.html',
  'dist/logo.svg',
  ...Object.keys(builds[0].metafile.outputs),
]) {
  fs.copyFileSync(name, path.join(web, path.basename(name)))
}
const sources = new Set(['lucide', 'simple-icons'])
for (const name of builds.flatMap((b) => Object.keys(b.metafile.inputs))) {
  const part = name.match(/^node_modules\/((?:@[^/]+\/)?[^/]+)/)
  if (part) sources.add(part[1])
}
let notices = ''
for (const name of [...sources].sort()) {
  const dir = 'node_modules/' + name
  const file = fs.readdirSync(dir).find((x) => /^licen[cs]e(?:.md|.txt)?$/i.test(x))
  if (file) notices += name + '\n' + fs.readFileSync(dir + '/' + file, 'utf8') + '\n\n'
}
fs.writeFileSync('dist/THIRD_PARTY.txt', notices)
