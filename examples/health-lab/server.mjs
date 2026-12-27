import { createServer } from 'node:http'

const port = Number(process.env.PORT || 18761)
let ready = true
const status = () => (ready ? 'UP' : 'DOWN')

createServer((req, res) => {
  const ru = /^ru(?:[-_,;]|$)/i.test(req.headers['accept-language'] || '')
  const label = ru
    ? ready
      ? 'Имитировать сбой'
      : 'Восстановить сервис'
    : ready
      ? 'Simulate failure'
      : 'Restore service'
  res.setHeader('Cache-Control', 'no-store')
  if (req.url === '/health') {
    res.writeHead(ready ? 200 : 503, { 'Content-Type': 'application/json' })
    return res.end(JSON.stringify({ status: status() }))
  }
  if (req.method === 'POST' && req.url === '/toggle') {
    ready = !ready
    console.log(new Date().toISOString(), '/health', ready ? 200 : 503, status())
    res.writeHead(303, { Location: '/' })
    return res.end()
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
  res.end(`<!doctype html><html lang="${ru ? 'ru' : 'en'}"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>DevHarbor / Health lab</title><style>
    body{background:#0e131d;color:#eef6ff;font:18px/1.6 system-ui;margin:12vh auto;padding:24px;max-width:620px}
    strong{color:${ready ? '#60ebc3' : '#ff8294'}}button{padding:12px 20px;font:inherit;border:0;border-radius:12px;background:#67e7ce;color:#0c202a;cursor:pointer}
    </style><h1>DevHarbor / Health lab</h1>
    <p>${ru ? 'Порт ' + port + ' открыт. Проверка /health возвращает' : 'Port ' + port + ' is open. The /health endpoint returns'} <strong>${ready ? 200 : 503} / ${status()}</strong>.</p>
    <form method="post" action="/toggle"><button>${label}</button></form>
    <p>${ru ? 'Вернитесь в DevHarbor и обновите статусы. PID останется прежним.' : 'Refresh the status in DevHarbor. The process ID stays the same.'}</p></html>`)
}).listen(port, '127.0.0.1', () => console.log('Health lab on http://127.0.0.1:' + port))
