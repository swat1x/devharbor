import { test } from 'node:test'
import assert from 'node:assert/strict'
import { systemLanguage, setLanguage } from '../core/lang.mjs'
import { stateLabels } from '../core/summary.mjs'
import { reviewFailure } from '../core/reviews.mjs'
test('Russian locale variants, English fallback and explicit overrides', () => {
  for (const code of ['ru', 'RU-ru', 'ru_KZ', 'ru-Latn-UA', 'ru_RU.UTF-8'])
    assert.equal(systemLanguage(code), 'ru')
  for (const code of ['en-RU', 'tr', 'uk-UA', 'es', 'de-DE', 'rua', null, ''])
    assert.equal(systemLanguage(code), 'en')
  assert.equal(setLanguage('auto', 'ru-MD'), 'ru')
  assert.equal(stateLabels.running, 'Запущен')
  assert.equal(setLanguage('en', 'ru-MD'), 'en')
  assert.equal(stateLabels.running, 'Running')
  assert.match(reviewFailure('DECLINED').message, /user declined/i)
  assert.equal(setLanguage('ru', 'en-UK'), 'ru')
  assert.match(reviewFailure('TIMEOUT').message, /истекло/)
})
