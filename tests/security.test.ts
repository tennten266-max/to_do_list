import assert from 'node:assert/strict'
import test from 'node:test'
import { createAIProviderErrorResponse } from '@/lib/ai-provider-error'
import { normalizeTaskAnalysis } from '@/lib/analyze'
import { normalizeSteps, normalizeSubtaskSteps, parseModelJson } from '@/lib/decompose'
import { createGroqClient, getGroqReasoningOptions, GROQ_MAX_TOKENS, GROQ_TIMEOUT_MS } from '@/lib/groq'
import {
  AI_RATE_LIMITS,
  enforceAIRateLimit,
  getTrustedClientIp,
  resetDevelopmentRateLimitBucketsForTest,
} from '@/lib/rate-limit'
import {
  AI_MAX_REQUEST_BYTES,
  LIMITS,
  readValidatedJsonObject,
  validateOptionalString,
  validateRequiredString,
} from '@/lib/request-validation'

test('入力検証: 不正なContent-Type・不正JSON・配列・想定外フィールド・過大ボディを拒否する', async () => {
  const wrongTypeReq = new Request('http://localhost:3000/api/analyze-task', {
    method: 'POST',
    headers: { 'content-type': 'text/plain' },
    body: JSON.stringify({ task: 'テスト' }),
  })
  const wrongTypeRes = await readValidatedJsonObject(wrongTypeReq, {
    maxBytes: AI_MAX_REQUEST_BYTES,
    allowedKeys: ['task', 'answer'],
  })
  assert.equal(wrongTypeRes.ok, false)
  assert.equal(wrongTypeRes.response.status, 415)

  const invalidJsonReq = new Request('http://localhost:3000/api/analyze-task', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{broken',
  })
  const invalidJsonRes = await readValidatedJsonObject(invalidJsonReq, {
    maxBytes: AI_MAX_REQUEST_BYTES,
    allowedKeys: ['task', 'answer'],
  })
  assert.equal(invalidJsonRes.ok, false)
  assert.equal(invalidJsonRes.response.status, 400)

  const arrayReq = new Request('http://localhost:3000/api/analyze-task', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(['task']),
  })
  const arrayRes = await readValidatedJsonObject(arrayReq, {
    maxBytes: AI_MAX_REQUEST_BYTES,
    allowedKeys: ['task', 'answer'],
  })
  assert.equal(arrayRes.ok, false)
  assert.equal(arrayRes.response.status, 400)

  const extraFieldReq = new Request('http://localhost:3000/api/analyze-task', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ task: 'テスト', user_id: 'attacker-id' }),
  })
  const extraFieldRes = await readValidatedJsonObject(extraFieldReq, {
    maxBytes: AI_MAX_REQUEST_BYTES,
    allowedKeys: ['task', 'answer'],
  })
  assert.equal(extraFieldRes.ok, false)
  assert.equal(extraFieldRes.response.status, 400)

  const oversizedReq = new Request('http://localhost:3000/api/analyze-task', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ task: 'a'.repeat(AI_MAX_REQUEST_BYTES + 100) }),
  })
  const oversizedRes = await readValidatedJsonObject(oversizedReq, {
    maxBytes: AI_MAX_REQUEST_BYTES,
    allowedKeys: ['task', 'answer'],
  })
  assert.equal(oversizedRes.ok, false)
  assert.equal(oversizedRes.response.status, 413)
})

test('入力検証: 空文字・巨大文字列・不正型を拒否する', () => {
  const empty = validateRequiredString('   ', LIMITS.taskMaxLength, 'empty', 'too long')
  assert.equal(empty.ok, false)

  const tooLong = validateRequiredString('あ'.repeat(LIMITS.taskMaxLength + 1), LIMITS.taskMaxLength, 'empty', 'too long')
  assert.equal(tooLong.ok, false)

  const wrongType = validateOptionalString(12345, LIMITS.answerMaxLength, 'bad type', 'too long')
  assert.equal(wrongType.ok, false)

  const valid = validateRequiredString('  就活する  ', LIMITS.taskMaxLength, 'empty', 'too long')
  assert.equal(valid.ok, true)
  if (valid.ok) assert.equal(valid.value, '就活する')
})

test('AI出力検証: 不足ステップ・選択肢不足を拒否し、超過分や正常値を安全に正規化する', () => {
  assert.throws(() => normalizeSteps({ steps: [{ action: 'a', minutes: 10 }, { action: 'b', minutes: 10 }] }))
  const trimmedSteps = normalizeSteps({
    steps: Array.from({ length: 6 }, (_, i) => ({ action: `step ${i}`, minutes: 10 })),
  })
  assert.equal(trimmedSteps.length, 5)
  assert.throws(() => normalizeTaskAnalysis({
    needsClarification: true,
    question: 'どの段階ですか？',
    options: ['1', '2', '3'],
  }))

  const analysis = normalizeTaskAnalysis({
    needsClarification: true,
    question: 'どの段階ですか？',
    options: ['1', '2', '3', '4', '5', 'その他'],
  })
  assert.deepEqual(analysis.options, ['1', '2', '3', '4', 'その他'])

  const fenced = parseModelJson('```json\n{"steps":[{"action":"作業1","minutes":0},{"action":"作業2","minutes":99999}]}\n```')
  const normalized = normalizeSubtaskSteps(fenced)
  assert.equal(normalized.length, 2)
  assert.equal(normalized[0].minutes, 1)
  assert.equal(normalized[1].minutes, 1440)
})

test('IP取得: クライアント偽装可能なx-forwarded-forを無条件信用しない', () => {
  const originalVercel = process.env.VERCEL
  const originalTrust = process.env.TRUST_PROXY_IP_HEADERS
  const originalEnv = process.env.NODE_ENV

  try {
    delete process.env.VERCEL
    delete process.env.TRUST_PROXY_IP_HEADERS
    ;(process.env as Record<string, string | undefined>).NODE_ENV = 'production'

    const spoofedReq = new Request('http://localhost:3000/api/analyze-task', {
      headers: {
        'x-forwarded-for': '1.2.3.4, 5.6.7.8',
        'x-vercel-forwarded-for': '9.9.9.9',
      },
    })
    assert.equal(getTrustedClientIp(spoofedReq), null)

    process.env.VERCEL = '1'
    assert.equal(getTrustedClientIp(spoofedReq), '9.9.9.9')
  } finally {
    process.env.VERCEL = originalVercel
    process.env.TRUST_PROXY_IP_HEADERS = originalTrust
    ;(process.env as Record<string, string | undefined>).NODE_ENV = originalEnv
  }
})

test('レート制限: 匿名ユーザー上限・重み付きコスト・IP偽装耐性が機能する', async () => {
  const originalEnv = process.env.NODE_ENV
  const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const originalSecret = process.env.SUPABASE_SECRET_KEY

  try {
    ;(process.env as Record<string, string | undefined>).NODE_ENV = 'development'
    delete process.env.NEXT_PUBLIC_SUPABASE_URL
    delete process.env.SUPABASE_SECRET_KEY
    resetDevelopmentRateLimitBucketsForTest()

    const anonUser = { id: 'anon-user-1', isAnonymous: true }
    assert.equal(AI_RATE_LIMITS.globalDaily.maxRequests, 500)
    assert.equal(AI_RATE_LIMITS.anonymousUserDaily.maxRequests, 50)
    // anonymousUserShort = 14. Calling with cost=3 succeeds floor(14/3)=4 times (12 units), 5th call (15 > 14) must return 429.
    const allowedCalls = Math.floor(AI_RATE_LIMITS.anonymousUserShort.maxRequests / 3)
    for (let i = 0; i < allowedCalls; i += 1) {
      const req = new Request('http://localhost:3000/api/decompose-task', {
        headers: { 'x-forwarded-for': `203.0.113.${i + 1}` },
      })
      const res = await enforceAIRateLimit(req, anonUser, { cost: 3 })
      assert.equal(res, null)
    }

    const blockedReq = new Request('http://localhost:3000/api/decompose-task', {
      headers: { 'x-forwarded-for': '198.51.100.99' },
    })
    const blockedRes = await enforceAIRateLimit(blockedReq, anonUser, { cost: 3 })
    assert.ok(blockedRes)
    assert.equal(blockedRes.status, 429)

    // Even if an attacker switches user IDs, auxiliary IP limit (30) still caps local-development bursts.
    let hitIpLimit = false
    for (let i = 0; i < AI_RATE_LIMITS.auxiliaryIpShort.maxRequests + 5; i += 1) {
      const req = new Request('http://localhost:3000/api/analyze-task', {
        headers: { 'x-forwarded-for': `198.51.100.${i + 1}` },
      })
      const res = await enforceAIRateLimit(req, { id: `user-${i}`, isAnonymous: false }, { cost: 1 })
      if (res && res.status === 429) {
        hitIpLimit = true
        break
      }
    }
    assert.equal(hitIpLimit, true)
  } finally {
    ;(process.env as Record<string, string | undefined>).NODE_ENV = originalEnv
    process.env.NEXT_PUBLIC_SUPABASE_URL = originalUrl
    process.env.SUPABASE_SECRET_KEY = originalSecret
    resetDevelopmentRateLimitBucketsForTest()
  }
})

test('エラー情報漏洩対策: 内部変数名や生エラー詳細をクライアントへ返さない', async () => {
  const cases = [
    Object.assign(new Error('Invalid GROQ_API_KEY gsk_secret'), { status: 401 }),
    Object.assign(new Error('Rate limit reached'), { status: 429 }),
    Object.assign(new Error('Request timed out'), { name: 'APIConnectionTimeoutError' }),
    new SyntaxError('Unexpected token < in JSON'),
  ]

  for (const err of cases) {
    const res = createAIProviderErrorResponse(err, 'test-op')
    const body = (await res.json()) as { error: string }
    assert.equal(typeof body.error, 'string')
    assert.equal(body.error.includes('GROQ_API_KEY'), false)
    assert.equal(body.error.includes('SUPABASE'), false)
    assert.equal(body.error.includes('gsk_'), false)
    assert.equal(body.error.includes('.env'), false)
  }
})

test('Groqクライアント設定: 無料枠保護のタイムアウト・リトライ無効・推論最適化・出力トークン上限が設定されている', () => {
  assert.equal(GROQ_TIMEOUT_MS, 20_000)
  assert.ok(GROQ_MAX_TOKENS.analyzeTask >= 1000 && GROQ_MAX_TOKENS.analyzeTask <= 2000)
  assert.ok(GROQ_MAX_TOKENS.summarizeTask >= 512 && GROQ_MAX_TOKENS.summarizeTask <= 1024)
  assert.deepEqual(getGroqReasoningOptions('openai/gpt-oss-120b'), { reasoning_effort: 'low' })
  assert.deepEqual(getGroqReasoningOptions('llama-3.3-70b-versatile'), {})

  const originalKey = process.env.GROQ_API_KEY
  try {
    process.env.GROQ_API_KEY = 'gsk_test_dummy'
    const client = createGroqClient()
    assert.ok(client)
    assert.equal(client.baseURL, 'https://api.groq.com/openai/v1')
    assert.equal(client.maxRetries, 0)
    assert.equal(client.timeout, GROQ_TIMEOUT_MS)
  } finally {
    process.env.GROQ_API_KEY = originalKey
  }
})
