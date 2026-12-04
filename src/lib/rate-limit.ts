import { createHash } from 'node:crypto'
import { isIP } from 'node:net'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import type { AuthenticatedApiUser } from '@/lib/api-auth'

const SHORT_WINDOW_SECONDS = 10 * 60
const DAILY_WINDOW_SECONDS = 24 * 60 * 60

export const AI_RATE_LIMITS = {
  registeredUserShort: { maxRequests: 20, windowSeconds: SHORT_WINDOW_SECONDS },
  registeredUserDaily: { maxRequests: 80, windowSeconds: DAILY_WINDOW_SECONDS },
  anonymousUserShort: { maxRequests: 14, windowSeconds: SHORT_WINDOW_SECONDS },
  anonymousUserDaily: { maxRequests: 50, windowSeconds: DAILY_WINDOW_SECONDS },
  auxiliaryIpShort: { maxRequests: 30, windowSeconds: SHORT_WINDOW_SECONDS },
  globalDaily: { maxRequests: 500, windowSeconds: DAILY_WINDOW_SECONDS },
} as const

export const CONTACT_RATE_LIMITS = {
  ipShort: { maxRequests: 5, windowSeconds: SHORT_WINDOW_SECONDS },
  globalDaily: { maxRequests: 50, windowSeconds: DAILY_WINDOW_SECONDS },
} as const

type RateLimitCheck = {
  bucketKey: string
  maxRequests: number
  windowSeconds: number
  cost: number
  errorMessage: string
}

const developmentRateLimitBuckets = new Map<string, { count: number; resetAt: number }>()
let hasWarnedDevelopmentFallback = false
let cachedServiceClient: SupabaseClient | null = null
let cachedServiceClientKey = ''

function hashKey(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

function getServiceClient(): SupabaseClient | null {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  const secretKey = process.env.SUPABASE_SECRET_KEY?.trim()
  if (!supabaseUrl || !secretKey) return null

  const cacheKey = `${supabaseUrl}:${secretKey.slice(0, 8)}`
  if (cachedServiceClient && cachedServiceClientKey === cacheKey) {
    return cachedServiceClient
  }

  cachedServiceClient = createClient(supabaseUrl, secretKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  cachedServiceClientKey = cacheKey
  return cachedServiceClient
}

/**
 * Extract client IP only from trusted proxy headers.
 * - On Vercel: trust `x-vercel-forwarded-for` (set by Vercel Edge, not spoofable by clients).
 * - Outside Vercel: only trust `x-real-ip` / `x-forwarded-for` when TRUST_PROXY_IP_HEADERS=true.
 * - In local development: return `'local-development'`.
 */
export function getTrustedClientIp(request: Request): string | null {
  if (process.env.VERCEL === '1') {
    const vercelIp = request.headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim()
    if (vercelIp && isIP(vercelIp)) return vercelIp
    return null
  }

  if (process.env.TRUST_PROXY_IP_HEADERS === 'true') {
    const realIp = request.headers.get('x-real-ip')?.trim()
    if (realIp && isIP(realIp)) return realIp

    const forwarded = request.headers.get('x-forwarded-for')
    if (forwarded) {
      const candidates = forwarded.split(',').map((part) => part.trim()).filter(Boolean)
      const rightmost = candidates[candidates.length - 1]
      if (rightmost && isIP(rightmost)) return rightmost
    }
  }

  if (process.env.NODE_ENV === 'development') return 'local-development'
  return null
}

function consumeDevelopmentRateLimit(check: RateLimitCheck): boolean {
  const now = Date.now()
  if (developmentRateLimitBuckets.size > 5000) {
    for (const [key, bucket] of developmentRateLimitBuckets) {
      if (bucket.resetAt <= now) developmentRateLimitBuckets.delete(key)
    }
  }

  const bucket = developmentRateLimitBuckets.get(check.bucketKey)
  if (!bucket || bucket.resetAt <= now) {
    developmentRateLimitBuckets.set(check.bucketKey, {
      count: check.cost,
      resetAt: now + check.windowSeconds * 1000,
    })
    return check.cost <= check.maxRequests
  }

  if (bucket.count + check.cost > check.maxRequests) return false
  bucket.count += check.cost
  return true
}

function runDevelopmentChecks(checks: RateLimitCheck[], reason: string): NextResponse | null {
  if (!hasWarnedDevelopmentFallback) {
    console.warn(`Rate limit is using process-local development buckets: ${reason}`)
    hasWarnedDevelopmentFallback = true
  }

  for (const check of checks) {
    if (!consumeDevelopmentRateLimit(check)) {
      return NextResponse.json(
        { error: check.errorMessage },
        { status: 429, headers: { 'Retry-After': String(check.windowSeconds) } },
      )
    }
  }

  return null
}

async function consumeSingleSharedCheck(
  supabase: SupabaseClient,
  check: RateLimitCheck,
) {
  let result = await supabase.rpc('consume_rate_limit', {
    p_bucket_key: check.bucketKey,
    p_max_requests: check.maxRequests,
    p_window_seconds: check.windowSeconds,
    p_cost: check.cost,
  })

  // Backward compatibility if only the legacy 3-arg RPC exists before new migration is applied
  if (result.error?.code === 'PGRST202') {
    for (let i = 0; i < check.cost; i += 1) {
      result = await supabase.rpc('consume_ai_rate_limit', {
        p_bucket_key: check.bucketKey,
        p_max_requests: check.maxRequests,
        p_window_seconds: check.windowSeconds,
      })
      if (result.error || result.data === false) break
    }
  }

  return result
}

async function runSharedRateLimitStages(
  stages: RateLimitCheck[][],
  serviceUnavailableMessage: string,
): Promise<NextResponse | null> {
  const flatChecks = stages.flat()
  const supabase = getServiceClient()
  if (!supabase) {
    if (process.env.NODE_ENV === 'development') {
      return runDevelopmentChecks(flatChecks, 'Supabase server credentials are not configured')
    }

    console.error('Rate limit is unavailable: Supabase server credentials are missing')
    return NextResponse.json({ error: serviceUnavailableMessage }, { status: 503 })
  }

  try {
    for (const stage of stages) {
      const results = await Promise.all(
        stage.map((check) => consumeSingleSharedCheck(supabase, check)),
      )

      for (let i = 0; i < results.length; i += 1) {
        const result = results[i]
        const check = stage[i]

        if (result.error || typeof result.data !== 'boolean') {
          console.error('Rate limit RPC failed', { code: result.error?.code ?? 'unexpected_response' })
          if (process.env.NODE_ENV === 'development') {
            return runDevelopmentChecks(flatChecks, 'Supabase rate limit RPC is unavailable')
          }
          return NextResponse.json({ error: serviceUnavailableMessage }, { status: 503 })
        }

        if (!result.data) {
          return NextResponse.json(
            { error: check.errorMessage },
            { status: 429, headers: { 'Retry-After': String(check.windowSeconds) } },
          )
        }
      }
    }

    return null
  } catch (error) {
    console.error('Rate limit request failed', {
      errorType: error instanceof Error ? error.name : 'unknown',
    })
    if (process.env.NODE_ENV === 'development') {
      return runDevelopmentChecks(flatChecks, 'Supabase rate limit request failed')
    }
    return NextResponse.json({ error: serviceUnavailableMessage }, { status: 503 })
  }
}

export async function enforceAIRateLimit(
  request: Request,
  user: AuthenticatedApiUser,
  options?: { cost?: number; endpoint?: string },
): Promise<NextResponse | null> {
  const cost = Math.max(1, Math.min(5, Math.trunc(options?.cost ?? 1)))
  const userHash = hashKey(user.id)
  const shortConfig = user.isAnonymous
    ? AI_RATE_LIMITS.anonymousUserShort
    : AI_RATE_LIMITS.registeredUserShort
  const dailyConfig = user.isAnonymous
    ? AI_RATE_LIMITS.anonymousUserDaily
    : AI_RATE_LIMITS.registeredUserDaily

  const userLimitMessage = user.isAnonymous
    ? 'ゲスト利用のAI回数上限に達しました。ログインすると上限が増えます。'
    : 'リクエストが多すぎます。しばらく待ってから再度お試しください。'

  const trustedIp = getTrustedClientIp(request)
  const ipBucketKey = trustedIp
    ? `ai:ip:short:${hashKey(trustedIp)}`
    : 'ai:ip:short:unverified'

  // Stage 1: user/IP checks run in parallel (1 RTT instead of 3); Stage 2: global cap runs only if Stage 1 passes.
  const stages: RateLimitCheck[][] = [
    [
      {
        bucketKey: `ai:user:short:${userHash}`,
        maxRequests: shortConfig.maxRequests,
        windowSeconds: shortConfig.windowSeconds,
        cost,
        errorMessage: userLimitMessage,
      },
      {
        bucketKey: `ai:user:daily:${userHash}`,
        maxRequests: dailyConfig.maxRequests,
        windowSeconds: dailyConfig.windowSeconds,
        cost,
        errorMessage: user.isAnonymous
          ? '本日のゲスト利用AI上限に達しました。ログインするか、明日またお試しください。'
          : '本日のAI利用上限に達しました。明日またお試しください。',
      },
      {
        bucketKey: ipBucketKey,
        maxRequests: AI_RATE_LIMITS.auxiliaryIpShort.maxRequests,
        windowSeconds: AI_RATE_LIMITS.auxiliaryIpShort.windowSeconds,
        cost,
        errorMessage: 'リクエストが多すぎます。しばらく待ってから再度お試しください。',
      },
    ],
    [
      {
        bucketKey: 'ai:global:daily',
        maxRequests: AI_RATE_LIMITS.globalDaily.maxRequests,
        windowSeconds: AI_RATE_LIMITS.globalDaily.windowSeconds,
        cost,
        errorMessage: '本日のAI利用上限に達しました。時間をおいて再度お試しください。',
      },
    ],
  ]

  return runSharedRateLimitStages(
    stages,
    '現在AI機能を利用できません。時間をおいて再度お試しください。',
  )
}

export async function enforceContactRateLimit(request: Request): Promise<NextResponse | null> {
  const trustedIp = getTrustedClientIp(request)
  const ipBucketKey = trustedIp
    ? `contact:ip:short:${hashKey(trustedIp)}`
    : 'contact:ip:short:unverified'

  const stages: RateLimitCheck[][] = [
    [
      {
        bucketKey: ipBucketKey,
        maxRequests: CONTACT_RATE_LIMITS.ipShort.maxRequests,
        windowSeconds: CONTACT_RATE_LIMITS.ipShort.windowSeconds,
        cost: 1,
        errorMessage: '送信回数が上限に達しました。しばらく時間をおいてから再度お試しください。',
      },
    ],
    [
      {
        bucketKey: 'contact:global:daily',
        maxRequests: CONTACT_RATE_LIMITS.globalDaily.maxRequests,
        windowSeconds: CONTACT_RATE_LIMITS.globalDaily.windowSeconds,
        cost: 1,
        errorMessage: 'ただいまお問い合わせを受け付けられません。時間をおいて再度お試しください。',
      },
    ],
  ]

  return runSharedRateLimitStages(
    stages,
    'ただいまお問い合わせを受け付けられません。時間をおいて再度お試しください。',
  )
}

export function resetDevelopmentRateLimitBucketsForTest(): void {
  developmentRateLimitBuckets.clear()
}
