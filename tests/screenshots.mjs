import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import electron from 'electron'
const profile = mkdtempSync(path.join(os.tmpdir(), 'devharbor-screens-'))
try {
  const ui = process.argv.includes('--ui')
  for (const language of ui ? ['ru-RU'] : ['en-US', 'ru-RU']) {
    const result = spawnSync(electron, ['.'], {
      env: {
        ...process.env,
        DEVHARBOR_LANGUAGE: language,
        DEVHARBOR_SCREENSHOTS: process.argv.includes('--ui') ? '' : '1',
        DEVHARBOR_TEST_DIR: profile,
      },
      stdio: 'inherit',
      timeout: 100000,
    })
    process.exitCode = result.status ?? 1
    if (process.exitCode) break
  }
} finally {
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
}
