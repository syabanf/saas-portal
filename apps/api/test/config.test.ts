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

test('TRUST_PROXY defaults to false and parses true', () => {
  assert.equal(loadConfig({ DATABASE_URL: 'postgres://localhost/db' }).TRUST_PROXY, false)
  assert.equal(loadConfig({ DATABASE_URL: 'postgres://localhost/db', TRUST_PROXY: 'true' }).TRUST_PROXY, true)
  assert.throws(() => loadConfig({ DATABASE_URL: 'postgres://localhost/db', TRUST_PROXY: 'yes' }), /TRUST_PROXY/)
})

test('GOOGLE_CLIENT_ID is optional', () => {
  assert.equal(loadConfig({ DATABASE_URL: 'postgres://localhost/db' }).GOOGLE_CLIENT_ID, undefined)
  assert.equal(loadConfig({ DATABASE_URL: 'postgres://localhost/db', GOOGLE_CLIENT_ID: 'x.apps' }).GOOGLE_CLIENT_ID, 'x.apps')
})
