// Run only when the user explicitly connects an installed CLI.
import { connectClient } from '../core/clients.mjs'
import { setLanguage } from '../core/lang.mjs'
const [client, base, dir, lang] = process.argv.slice(2)
setLanguage(lang)
connectClient(client, base, dir).then(
  (data) => console.log(JSON.stringify(data)),
  (err) => {
    console.error(err.message)
    process.exitCode = 1
  },
)
