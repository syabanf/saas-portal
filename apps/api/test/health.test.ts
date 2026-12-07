import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildApp } from '../src/app'

test('GET /health returns ok when db answers', async () => {
  const app = buildApp({ pingDb: async () => {} })
  const res = await app.inject({ method: 'GET', url: '/health' })
  assert.equal(res.statusCode, 200)
  assert.deepEqual(res.json(), { status: 'ok', db: 'ok' })
  await app.close()
})

test('GET /health returns 503 when db is down', async () => {
  const app = buildApp({ pingDb: async () => { throw new Error('down') } })
  const res = await app.inject({ method: 'GET', url: '/health' })
  assert.equal(res.statusCode, 503)
  assert.equal(res.json().db, 'down')
  await app.close()
})

test('unknown route returns structured 404', async () => {
  const app = buildApp({ pingDb: async () => {} })
  const res = await app.inject({ method: 'GET', url: '/nope' })
  assert.equal(res.statusCode, 404)
  assert.equal(res.json().error.code, 'NOT_FOUND')
  await app.close()
})
