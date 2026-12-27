import fs from 'node:fs'
import path from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'
export default async function test(host, dir) {
  const js = (code) => host.evaluate(code)
  const api = (method, ...args) => js('window.stack.call(...' + JSON.stringify([method, ...args]) + ')')
  const find = (selector) => 'document.querySelector(' + JSON.stringify(selector) + ')'
  const click = (selector) => js(find(selector) + '.click()')
  const act = (key) => click('[data-act="' + key + '"]')
  const value = (key) => js(find('[name="' + key + '"]') + '.value')
  const set = (key, v) =>
    js(
      '(()=>{const el=' +
        find('[name="' + key + '"]') +
        ';el.value=' +
        JSON.stringify(v) +
        ';el.dispatchEvent(new Event("input",{bubbles:true}))})()',
    )
  const until = async (selector) => {
    for (let i = 0; i < 80; i++) {
      if (await js('!!' + find(selector))) return
      await wait(70)
    }
    throw Error('Timed out: ' + selector + ' / ' + (await js('document.body.innerText.slice(-650)')))
  }
  {
    await until('[data-act=add]')
    await act('add')
    await act('local')
    await until('.sortList')
    assert.match(await js("document.querySelector('.sortList').textContent"), /node server.mjs/)
    await click('button[type=submit]')
    await until('.row[data-name=health-lab]')
    await until('dialog:not([open])')
    const example = (await api('init')).projects[0]
    assert.equal(example.services[0].health, '/health')
    await api('save', null, example.id, true)
  }
  const root = path.join(dir, 'sample')
  fs.mkdirSync(root)
  fs.writeFileSync(path.join(root, 'main.py'), 'print(1)')
  fs.writeFileSync(
    path.join(root, 'sample.cjs'),
    'console.log("hello from DevHarbor");setInterval(()=>{},1000)',
  )
  const key = await api('save', {
    root,
    name: 'Sample',
    services: [
      { name: 'sample', type: 'process', command: 'node sample.cjs', env: { DEMO_SECRET: 'keep-masked' } },
    ],
  })
  await until('[data-act=add]')
  await act('settings')
  await click('button[type=submit]')
  await until('dialog:not([open])')
  await until('.row[data-name=sample]')
  await act('project')
  await until('.row[data-name=sample]')
  await act('newService')
  await until('[data-index=fastapi]')
  await click('[data-index=fastapi]')
  await until('input[name=command]')
  assert.match(await value('command'), /uvicorn main:app/)
  await set('port', '8101')
  assert.match(await value('command'), /8101/)
  await click('summary')
  await act('addEnv')
  await js("document.querySelector('.envKey').value='PORT'")
  await js("document.querySelector('.envValue').value='8101'")
  await click('button[type=submit]')
  await until('.row[data-name=fastapi]')
  await until('dialog:not([open])')
  const saved = (await api('init')).projects[0].services[1]
  assert.equal(saved.env.PORT, '8101')
  assert.equal(saved.port, 8101)
  await act('edit')
  await until('.sortList')
  assert.equal(await js("!!document.querySelector('textarea[name=services]')"), false)
  await act('down')
  await set('name', 'Renamed')
  await click('button[type=submit]')
  await until('dialog:not([open])')
  assert.equal((await api('init')).projects[0].services[0].name, 'fastapi')
  await act('detail')
  await act('editService')
  await until('input[name=command]')
  assert.equal(await value('command'), saved.command)
  await set('label', 'Python API')
  await click('button[type=submit]')
  await until('dialog:not([open])')
  assert.equal(await js("document.querySelector('.name b').textContent"), 'Python API')
  const context = async (selector) => {
    await js(
      find(selector) +
        ".dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:480,clientY:180}))",
    )
    await until('.context')
    assert.match(
      await js("getComputedStyle(document.querySelector('.context')).backgroundImage"),
      /linear-gradient/,
    )
  }
  const choice = (key) => click('[data-choice="' + key + '"]')
  for (const [selector, label, action] of [
    ['.row', 'My API', 'rename'],
    ['.project', 'My Project', 'name'],
  ]) {
    await context(selector)
    if (action === 'name') {
      // WebKit can deliver the previous dialog field's blur after the next menu opens.
      await js("document.querySelector('dialog [name=value]').dispatchEvent(new FocusEvent('blur'))")
      assert.equal(await js("!!document.querySelector('.context [data-choice=name]')"), true)
    }
    await choice(action)
    await until('dialog[open] [name=value]')
    await set('value', label)
    await click('button[type=submit]')
    await until('dialog:not([open])')
  }
  assert.equal((await api('init')).projects[0].name, 'My Project')
  assert.equal((await api('init')).projects[0].services[0].label, 'My API')
  // Context-specific menus, approval-free tab moves and persistence.
  await context('.tabBox[data-group=Backend]')
  assert.equal(await js("!!document.querySelector('.context [data-choice=folder]')"), false)
  await choice('rename')
  await until('[name=tabName]')
  await set('tabName', 'API')
  await click('button[type=submit]')
  await until('dialog:not([open])')
  await act('createTab')
  await set('tabName', 'Tools')
  await click('button[type=submit]')
  await until('.empty [data-act=members]')
  await act('members')
  await click('.membership[value=sample]')
  await click('button[type=submit]')
  await until('dialog:not([open])')
  assert.equal(await js("document.querySelectorAll('.row').length"), 1)
  await context('.row')
  await choice('move')
  await until('[data-choice="0"]')
  await choice('0')
  await until('.empty [data-act=members]')
  await click('.tabBox[data-group=""] [data-act=filter]')
  const drag = async (selector, target) => {
    const point = await js(
      '(()=>{const bounds=el=>{const r=el.getBoundingClientRect();return {x:Math.floor(r.x+r.width/2),y:Math.floor(r.y+r.height/2)}};return [bounds(' +
        find(selector) +
        '),bounds(' +
        find(target) +
        ')]})()',
    )
    const send = (type, at, buttons) =>
      js(
        'document.elementFromPoint(' +
          at.x +
          ',' +
          at.y +
          ').dispatchEvent(new PointerEvent(' +
          JSON.stringify(type) +
          ',' +
          JSON.stringify({
            clientX: at.x,
            clientY: at.y,
            pointerId: 1,
            pointerType: 'mouse',
            isPrimary: true,
            button: 0,
            buttons,
            bubbles: true,
            cancelable: true,
          }) +
          '))',
      )
    await send('pointermove', point[0], 0)
    await send('pointerdown', point[0], 1)
    await wait(55)
    await send('pointermove', point[1], 1)
    await until('.dragGhost.ready')
    await send('pointerup', point[1], 0)
    await wait(180)
    assert.equal(await js("!!document.querySelector('dialog[open],.dragGhost')"), false)
  }
  await drag('.row[data-name=sample] .grip', '.tabBox[data-group=Tools]')
  assert.equal((await api('init')).projects[0].services.find((s) => s.name === 'sample').group, 'Tools')
  await drag('.tabBox[data-group=Tools] [role=tab]', '.tabBox[data-group=API]')
  assert.deepEqual((await api('init')).projects[0].groups, ['Tools', 'API'])
  const savedProject = (await api('init')).projects[0]
  const longList = Array.from({ length: 40 }, (_, i) => ({
    name: 'worker-' + i,
    group: 'API',
    command: 'echo worker',
    type: 'process',
  }))
  await api('save', { ...savedProject, services: longList }, key)
  await act('project')
  await until('.row[data-name=worker-39]')
  await js(
    "document.querySelector('#rows').scrollTop=document.querySelector('[data-name=worker-20]').offsetTop-document.querySelector('[data-name=worker-2]').offsetTop",
  )
  const position = () =>
    js(
      "[document.querySelector('#rows').scrollTop,document.querySelector('#tabs').scrollLeft,document.documentElement.scrollTop,document.documentElement.scrollWidth>innerWidth]",
    )
  const before = await position()
  assert.ok(before[0] > 100 && !before[3])
  await drag('.row[data-name=worker-20] .grip', '.tabBox[data-group=Tools]')
  assert.deepEqual(await position(), before)
  assert.equal((await api('init')).projects[0].services[20].group, 'Tools')
  await api('save', savedProject, key)
  await act('project')
  await until('.row[data-name=sample]')
  await act('manageTabs')
  await click('[data-act=tabDelete][data-index="0"]')
  await click('button[type=submit]')
  await until('dialog:not([open])')
  assert.deepEqual((await api('init')).projects[0].groups, ['API'])
  assert.deepEqual(
    (await api('init')).projects[0].services.map((s) => s.group),
    ['API', ''],
  )
  console.log('Tabs OK: menus, membership, pointer drags, reordering and removal')
  await act('mcp')
  assert.match(await js("document.querySelector('textarea').value"), /mcp\.cjs/)
  await act('cancel')
  // A real stdio client connects while the user is in the middle of renaming a project.
  const client = new Client({ name: 'ui-check', version: '1' })
  try {
    await client.connect(
      new StdioClientTransport({
        command: 'node',
        args: [path.resolve('dist/mcp.cjs'), path.join(dir, 'bridge.json')],
      }),
    )
    const project = {
      name: 'Queue lab',
      root,
      services: ['web', 'db', 'api', 'cache'].map((name) => ({
        name,
        type: 'compose',
        file: 'compose.yml',
        service: name,
      })),
    }
    const request = (name, args) => client.callTool({ name, arguments: args })
    await context('.project')
    await choice('name')
    await until('dialog[open] [name=value]')
    await set('value', 'Draft retained')
    const first = request('configure_project', project)
    await until('dialog .reviewNotice')
    const next = request('control_services', { projectId: key, operation: 'start', names: ['sample'] })
    await wait(180)
    assert.equal(await value('value'), 'Draft retained')
    assert.match(await js("document.querySelector('.reviewNotice').innerText"), /2/)
    assert.equal((await api('init')).projects.length, 1)
    await act('cancel')
    await until('dialog[open] .approval')
    assert.equal(await js("document.querySelectorAll('.approval').length"), 4)
    await click('button[type=submit]')
    const created = await first
    assert.ok(!created.isError, created.content[0].text)
    await until('dialog[open] pre.reason')
    await act('cancel')
    const declined = await next
    assert.equal(declined.isError, true)
    assert.match(declined.content[0].text, /MCP_DECLINED/)
    const added = JSON.parse(created.content[0].text).id
    assert.equal((await api('init')).projects.find((x) => x.id === added).services.length, 4)
    await api('save', null, added, true)
    const listed = await request('list_projects', {})
    assert.doesNotMatch(listed.content[0].text, /keep-masked/)
    assert.match(listed.content[0].text, /\*\*\*/)
    const suggestion = await request('discover_project', { root: path.resolve('examples/health-lab') })
    assert.equal(JSON.parse(suggestion.content[0].text).project.services[0].health, '/health')
    const folder = path.join(dir, 'runtime', key)
    fs.mkdirSync(folder, { recursive: true })
    fs.writeFileSync(
      path.join(folder, 'sample.log'),
      'omitted\nTest value keep-masked\nAuthorization: Bearer abc.d.123\n',
    )
    const logRequest = () => request('service_logs', { projectId: key, name: 'sample', lines: 2 })
    const logs = logRequest()
    await until('dialog[open] .modfoot')
    await click('button[type=submit]')
    const excerpt = await logs
    assert.ok(!excerpt.isError, excerpt.content[0].text)
    assert.match(excerpt.content[0].text, /Test value/)
    assert.doesNotMatch(excerpt.content[0].text, /omitted|keep-masked|abc.d.123/)
    const refusal = logRequest()
    await until('dialog[open] .modfoot')
    await act('cancel')
    assert.match((await refusal).content[0].text, /MCP_DECLINED/)
    assert.match((await request('project_status', { projectId: key })).content[0].text, /stopped/)
    console.log(
      'MCP queue OK: retained open draft, reviewed four Compose entries, declined only second request',
    )
  } finally {
    await client.close()
  }
  await act('journal')
  await act('services')
  try {
    await api('action', key, 'start', ['sample'])
    await wait(450)
    assert.match(await api('logs', key, 'sample'), /hello from DevHarbor/)
  } finally {
    await api('action', key, 'stop', ['sample'])
  }
  assert.ok((await api('init')).trayAvailable)
  assert.equal((await api('init')).closeToTray, true)
  await api('quit')
  assert.equal(await host.call('visible'), false)
  const panel = host.loaded('tray')
  await host.call('panel')
  await panel
  const check = (code) => host.evaluate(code, 'tray')
  for (let i = 0; i < 60 && !(await check("!!document.querySelector('[data-toggle]')")); i++) await wait(60)
  assert.equal(await check("document.querySelectorAll('article').length"), 1)
  await check("document.querySelector('[data-toggle]').click()")
  assert.equal(await check("document.querySelectorAll('.service').length"), 2)
  assert.equal(await check("document.querySelectorAll('article.grey').length"), 1)
  assert.equal(await check('document.documentElement.scrollWidth>innerWidth'), false)
  console.log('Tray OK: close hides the window, summary and service details are accessible')
  await act('settings')
  await set('language', 'en')
  const loaded = host.loaded()
  await click('button[type=submit]')
  await loaded
  await until('.row')
  assert.equal(await js('document.documentElement.lang'), 'en')
  assert.equal(await js("document.querySelector('[data-act=startGroup]').innerText.trim()"), 'Start all')
  assert.equal((await api('init')).language, 'en')
  await context('.tabBox[data-group=API]')
  assert.equal(
    await js("document.querySelector('.context [data-choice=rename]').innerText.split('F2')[0].trim()"),
    'Rename tab…',
  )
  await js("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))")
  assert.equal(await js("document.querySelector('h1').innerText"), 'My Project')
  assert.equal(await js("/[А-Яа-яё]/.test(document.querySelector('.tools').innerText)"), false)
  console.log('Language OK: Russian system preference, English override and untouched project names')
  console.log('UI OK: templates, environment, ordering, rename, edit, MCP, launch and logs')
}
