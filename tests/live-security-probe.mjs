import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'

const PORT = 3199
const BASE_URL = `http://127.0.0.1:${PORT}`

async function waitForServer(timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${BASE_URL}/auth`, { redirect: 'manual' })
      if (res.status > 0) return
    } catch {
      // Server still starting
    }
    await new Promise((resolve) => setTimeout(resolve, 300))
  }
  throw new Error('Timed out waiting for Next.js production server')
}

function extractNonce(csp) {
  const match = csp?.match(/'nonce-([^']+)'/)
  return match ? match[1] : null
}

async function runProbes() {
  // 1. Security Headers & per-request CSP nonce
  const res1 = await fetch(`${BASE_URL}/`)
  assert.equal(res1.status, 200, 'GET / should return 200')
  const csp1 = res1.headers.get('content-security-policy')
  assert.ok(csp1, 'CSP header must be set on /')
  assert.ok(csp1.includes("default-src 'self'"))
  assert.ok(csp1.includes("object-src 'none'"))
  assert.ok(csp1.includes("frame-ancestors 'none'"))
  const nonce1 = extractNonce(csp1)
  assert.ok(nonce1, 'CSP must contain a per-request nonce')

  assert.equal(res1.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(res1.headers.get('x-frame-options'), 'DENY')
  assert.equal(res1.headers.get('referrer-policy'), 'strict-origin-when-cross-origin')
  assert.ok(res1.headers.get('permissions-policy')?.includes('camera=()'))
  assert.equal(res1.headers.get('x-powered-by'), null, 'X-Powered-By must be disabled')

  const res2 = await fetch(`${BASE_URL}/`)
  const nonce2 = extractNonce(res2.headers.get('content-security-policy'))
  assert.ok(nonce2 && nonce1 !== nonce2, 'CSP nonce must be unique per request')

  // 2. All 5 AI APIs must reject unauthenticated, invalid token, and expired token requests
  const aiEndpoints = [
    '/api/analyze-task',
    '/api/decompose-task',
    '/api/redecompose-subtask',
    '/api/summarize-task',
    '/api/decompose',
  ]

  const expiredFakeJwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJhdHRhY2tlciIsImV4cCI6MX0.invalid'

  for (const endpoint of aiEndpoints) {
    // Unauthenticated
    const unauth = await fetch(`${BASE_URL}${endpoint}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ task: 'テスト', user_id: '00000000-0000-0000-0000-000000000001' }),
    })
    assert.equal(unauth.status, 401, `${endpoint} must return 401 without auth`)
    assert.equal(unauth.headers.get('cache-control'), 'no-store')
    const unauthText = await unauth.text()
    assert.equal(unauthText.includes('GROQ_API_KEY'), false)
    assert.equal(unauthText.includes('SUPABASE'), false)

    // Invalid Bearer token
    const invalidToken = await fetch(`${BASE_URL}${endpoint}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer invalid-token-value',
      },
      body: JSON.stringify({ task: 'テスト' }),
    })
    assert.equal(invalidToken.status, 401, `${endpoint} must return 401 for invalid Bearer token`)

    // Expired/forged JWT
    const expiredToken = await fetch(`${BASE_URL}${endpoint}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${expiredFakeJwt}`,
      },
      body: JSON.stringify({ task: 'テスト' }),
    })
    assert.equal(expiredToken.status, 401, `${endpoint} must return 401 for expired/forged JWT`)
  }

  // 3. /api/contact input validation
  const wrongContentType = await fetch(`${BASE_URL}/api/contact`, {
    method: 'POST',
    headers: { 'content-type': 'text/plain' },
    body: 'hello',
  })
  assert.equal(wrongContentType.status, 415)

  const oversized = await fetch(`${BASE_URL}/api/contact`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ message: 'a'.repeat(40_000) }),
  })
  assert.equal(oversized.status, 413)

  const badJson = await fetch(`${BASE_URL}/api/contact`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{invalid',
  })
  assert.equal(badJson.status, 400)

  const extraField = await fetch(`${BASE_URL}/api/contact`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ message: 'hello', unexpected: true }),
  })
  assert.equal(extraField.status, 400)

  // 4. Open redirect check on /auth/callback
  const callbackRes = await fetch(`${BASE_URL}/auth/callback?next=https://evil.example`, {
    redirect: 'manual',
  })
  assert.equal(callbackRes.status, 307)
  const location = callbackRes.headers.get('location') ?? ''
  const redirectUrl = new URL(location, BASE_URL)
  assert.equal(redirectUrl.pathname, '/auth')
  assert.equal(redirectUrl.searchParams.get('auth'), 'invalid')
  assert.notEqual(redirectUrl.hostname, 'evil.example')

  console.log('ALL LIVE SECURITY PROBES PASSED')
}

const server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(PORT), '-H', '127.0.0.1'], {
  stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env },
})

let serverStderr = ''
server.stderr.on('data', (chunk) => {
  serverStderr += chunk.toString()
})

try {
  await waitForServer()
  await runProbes()
} catch (error) {
  if (serverStderr) console.error('Server stderr:', serverStderr)
  throw error
} finally {
  server.kill('SIGTERM')
}
