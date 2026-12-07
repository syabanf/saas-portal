import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadConfig } from '../src/config'

test('loadConfig applies defaults and coerces PORT', () => {
  const c = loadConfig({ DATABASE_URL: 'postgres://u:p@localhost:5432/db', PORT: '5000' })
  assert.equal(c.PORT, 5000)
  assert.equal(c.HOST, '0.0.0.0')
  assert.equal(c.NODE_ENV, 'development')
  assert.equal(c.LOG_LEVEL, 'info')
})

test('loadConfig rejects missing DATABASE_URL', () => {
  assert.throws(() => loadConfig({}), /DATABASE_URL/)
})

test('loadConfig rejects invalid PORT', () => {
  assert.throws(() => loadConfig({ DATABASE_URL: 'postgres://localhost/db', PORT: '99999' }), /PORT/)
})
