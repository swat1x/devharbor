import fs from 'node:fs'
import path from 'node:path'
import { app, Menu, dialog } from 'electron'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'
export default async function test(window, dir) {
  const js = (code) => window.webContents.executeJavaScript(code)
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
  const choose = dialog.showOpenDialog
  dialog.showOpenDialog = async () => ({ filePaths: [path.resolve('examples/health-lab')] })
  try {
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
  } finally {
    dialog.showOpenDialog = choose
  }
  const root = path.join(dir, 'sample')
  fs.mkdirSync(root)
  fs.writeFileSync(path.join(root, 'main.py'), 'print(1)')
  fs.writeFileSync(
    path.join(root, 'sample.cjs'),
    'console.log("hello from electron");setInterval(()=>{},1000)',
  )
  const key = await api('save', {
    root,
    name: 'Sample',
    services: [{ name: 'sample', type: 'process', command: 'node sample.cjs' }],
  })
  await until('[data-act=add]')
  await act('settings')
  await click('button[type=submit]')
  await wait(300)
  await act('project')
  await until('.row')
  await act('newService')
  await until('[data-index=fastapi]')
  await click('[data-index=fastapi]')
  await until('input[name=command]')
  assert.match(await value('command'), /uvicorn main:app/)
  await set('port', '8101')
  assert.match(await value('command'), /8101/)
  await click('summary')
  await act('addEnv')
  await js("document.querySelector('.envKey').value='PORT';document.querySelector('.envValue').value='8101'")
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
  const popup = Menu.prototype.popup
  try {
    Menu.prototype.popup = function () {
      this.items.find((x) => x.label?.startsWith('Переименовать')).click({}, window, {})
    }
    for (const [selector, label] of [
      ['.row', 'My API'],
      ['.project', 'My Project'],
    ]) {
      await js(
        find(selector) + ".dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))",
      )
      await until('dialog[open] [name=value]')
      await set('value', label)
      await click('button[type=submit]')
      await until('dialog:not([open])')
    }
    assert.equal((await api('init')).projects[0].name, 'My Project')
    assert.equal((await api('init')).projects[0].services[0].label, 'My API')
  } finally {
    Menu.prototype.popup = popup
  }
  await act('mcp')
  assert.match(await js("document.querySelector('textarea').value"), /mcp\.cjs/)
  await act('cancel')
  await act('journal')
  await act('services')
  try {
    await api('action', key, 'start', ['sample'])
    await wait(450)
    assert.match(await api('logs', key, 'sample'), /hello from electron/)
  } finally {
    await api('action', key, 'stop', ['sample'])
  }
  console.log('UI OK: templates, environment, ordering, rename, edit, MCP, launch and logs')
  app.exit(0)
}
