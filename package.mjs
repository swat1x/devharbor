import { packager } from '@electron/packager'
import fs from 'node:fs'
import path from 'node:path'
const pkg = JSON.parse(fs.readFileSync('package.json'))
const dir = 'build/app'
fs.mkdirSync(dir, { recursive: true })
for (const file of ['main.mjs', 'preload.cjs', 'core', 'dist'])
  fs.cpSync(file, path.join(dir, file), { recursive: true })
fs.writeFileSync(
  dir + '/package.json',
  JSON.stringify({
    name: pkg.name,
    productName: pkg.productName,
    version: pkg.version,
    main: pkg.main,
    type: pkg.type,
  }),
)
const platform = process.env.BUILD_PLATFORM || process.platform
const arch = process.env.BUILD_ARCH || process.arch
const version = JSON.parse(fs.readFileSync('node_modules/electron/package.json')).version
const result = await packager({
  dir,
  name: 'DevHarbor',
  appBundleId: 'dev.devharbor.desktop',
  out: 'release',
  platform,
  arch,
  electronVersion: version,
  overwrite: true,
  prune: false,
  asar: false,
  icon: path.resolve('dist/icon.' + (platform === 'darwin' ? 'icns' : 'ico')),
})
if (!result.length) throw Error('Missing output for ' + platform + ' ' + arch)
console.log(result)
