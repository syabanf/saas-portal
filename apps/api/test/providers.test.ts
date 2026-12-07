import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { XenditProvider } from '../src/billing/xendit'
import { loadConfig } from '../src/config'
import { createMailer, createPaymentProvider } from '../src/providers'
import { DevMailer } from '../src/lib/mailer'
import { SmtpMailer } from '../src/lib/smtp-mailer'
import { buildApp } from '../src/app'

const base = { DATABASE_URL: 'postgres://u:p@localhost:5432/x' }
const opts = { secretKey: 'xnd_test_dummy', callbackToken: 'cb-dummy-token' }

describe('XenditProvider', () => {
  it('creates a v2 invoice with basic auth and rp- external id (mocked fetch)', async () => {
    let call: { url: string; init: RequestInit } | undefined
    const fetchMock = (async (url: string, init: RequestInit) => {
      call = { url, init }
      return new Response(JSON.stringify({ id: 'inv_123', invoice_url: 'https://checkout.test/inv_123' }), { status: 200 })
    }) as unknown as typeof fetch
    const p = new XenditProvider({
      ...opts, fetch: fetchMock, successRedirectUrl: 'https://app.test/ok',
      failureRedirectUrl: 'https://app.test/fail', invoiceDurationSeconds: 86400,
    })
    const r = await p.createPayment({ externalId: 'rp-abc', amountIdr: 150000, methods: ['qris'], description: 'INV-1', payerEmail: 'a@b.test' })
    assert.deepEqual(r, { reference: 'inv_123', checkoutUrl: 'https://checkout.test/inv_123' })
    assert.equal(call!.url, 'https://api.xendit.co/v2/invoices')
    const h = call!.init.headers as Record<string, string>
    assert.equal(h.authorization, `Basic ${Buffer.from('xnd_test_dummy:').toString('base64')}`)
    const body = JSON.parse(call!.init.body as string)
    assert.equal(body.external_id, 'rp-abc')
    assert.equal(body.amount, 150000)
    assert.equal(body.payer_email, 'a@b.test')
    assert.equal(body.description, 'INV-1')
    assert.equal(body.success_redirect_url, 'https://app.test/ok')
    assert.equal(body.failure_redirect_url, 'https://app.test/fail')
    assert.equal(body.invoice_duration, 86400)
  })
  it('rejects non rp- ids and HTTP errors', async () => {
    const p = new XenditProvider({ ...opts, fetch: (async () => new Response('x', { status: 401 })) as unknown as typeof fetch })
    await assert.rejects(p.createPayment({ externalId: 'erp-1', amountIdr: 1, methods: [], description: '' }))
    await assert.rejects(p.createPayment({ externalId: 'rp-1', amountIdr: 1, methods: [], description: '' }), /HTTP 401/)
  })
  it('verifies callback token and maps statuses', () => {
    const p = new XenditProvider(opts)
    assert.equal(p.verifyCallbackToken('cb-dummy-token'), true)
    assert.equal(p.verifyCallbackToken('cb-dummy-tokex'), false)
    assert.equal(p.verifyCallbackToken('short'), false)
    assert.equal(p.verifyCallbackToken(undefined), false)
    assert.equal(p.mapStatus('PAID'), 'paid')
    assert.equal(p.mapStatus('SETTLED'), 'paid')
    assert.equal(p.mapStatus('EXPIRED'), 'expired')
    assert.equal(p.mapStatus('PENDING'), 'pending')
  })
  it('webhook: 401 on bad token, 200 {ignored:true} for non rp- callbacks (shared erpos account)', async () => {
    const app = buildApp({ db: {} as never, pingDb: async () => {}, paymentProvider: new XenditProvider(opts) })
    const bad = await app.inject({ method: 'POST', url: '/v1/webhooks/xendit', headers: { 'x-callback-token': 'nope' }, payload: { external_id: 'rp-x', status: 'PAID' } })
    assert.equal(bad.statusCode, 401)
    const other = await app.inject({ method: 'POST', url: '/v1/webhooks/xendit', headers: { 'x-callback-token': 'cb-dummy-token' }, payload: { external_id: 'erpos-123', status: 'PAID', amount: 1 } })
    assert.equal(other.statusCode, 200)
    assert.deepEqual(other.json(), { ignored: true })
    await app.close()
  })
})

describe('provider selection', () => {
  it('defaults to fake payments and dev mailer', () => {
    const c = loadConfig(base)
    assert.equal(createPaymentProvider(c), undefined)
    assert.ok(createMailer(c) instanceof DevMailer)
  })
  it('fails fast when xendit keys missing', () => {
    assert.throws(() => loadConfig({ ...base, PAYMENT_PROVIDER: 'xendit' }), /XENDIT_SECRET_KEY/)
    assert.throws(() => loadConfig({ ...base, PAYMENT_PROVIDER: 'xendit', XENDIT_SECRET_KEY: 'k', XENDIT_CALLBACK_TOKEN: '' }), /XENDIT_CALLBACK_TOKEN/)
    const c = loadConfig({ ...base, PAYMENT_PROVIDER: 'xendit', XENDIT_SECRET_KEY: 'k', XENDIT_CALLBACK_TOKEN: 't' })
    assert.ok(createPaymentProvider(c) instanceof XenditProvider)
  })
  it('selects smtp mailer and fails fast when smtp env missing', async () => {
    assert.throws(() => loadConfig({ ...base, MAILER: 'smtp', SMTP_HOST: 'h' }), /SMTP_PORT/)
    const c = loadConfig({ ...base, MAILER: 'smtp', SMTP_HOST: 'smtp.test', SMTP_PORT: '587', SMTP_USER: 'u', SMTP_PASS: 'p', SMTP_FROM: 'no-reply@x.test' })
    assert.ok(createMailer(c) instanceof SmtpMailer)
    const sent: unknown[] = []
    const m = new SmtpMailer({ host: 'h', port: 587, user: 'u', pass: 'p', from: 'f@x.test' }, { sendMail: async (o: unknown) => { sent.push(o); return {} as never } } as never)
    await m.send({ to: 'a@b.test', subject: 's', text: 't' })
    assert.deepEqual(sent, [{ from: 'f@x.test', to: 'a@b.test', subject: 's', text: 't' }])
  })
})
