import { cookies } from 'next/headers'
import { createServerClient } from '@supabase/ssr'
import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'

export type AuthenticatedApiUser = {
  id: string
  isAnonymous: boolean
}

export type ApiAuthResult =
  | { ok: true; user: AuthenticatedApiUser }
  | { ok: false; response: NextResponse }

function extractBearerToken(request: Request): string | null {
  const authHeader = request.headers.get('authorization')
  if (!authHeader) return null
  const match = authHeader.match(/^Bearer\s+([^\s]+)$/i)
  return match ? match[1] : null
}

function unauthorizedResponse(): ApiAuthResult {
  return {
    ok: false,
    response: NextResponse.json(
      { error: '認証が必要です。ログインしてから再度お試しください。' },
      { status: 401 },
    ),
  }
}

function userFromClaims(claims: Record<string, unknown> | undefined): AuthenticatedApiUser | null {
  const sub = claims?.sub
  if (typeof sub !== 'string' || !sub.trim()) return null

  return {
    id: sub,
    isAnonymous: Boolean(claims?.is_anonymous),
  }
}

export async function requireAuthenticatedUser(request: Request): Promise<ApiAuthResult> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

  if (!supabaseUrl || !supabaseAnonKey) {
    console.error('API authentication is unavailable: Supabase public configuration is missing')
    return {
      ok: false,
      response: NextResponse.json(
        { error: '現在AI機能を利用できません。時間をおいて再度お試しください。' },
        { status: 503 },
      ),
    }
  }

  try {
    const bearerToken = extractBearerToken(request)
    if (bearerToken) {
      const supabase = createClient(supabaseUrl, supabaseAnonKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      })
      const { data, error } = await supabase.auth.getClaims(bearerToken)
      const user = error ? null : userFromClaims(data?.claims as Record<string, unknown> | undefined)
      if (!user) return unauthorizedResponse()

      return { ok: true, user }
    }

    const cookieStore = await cookies()
    const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
      cookies: {
        getAll() {
          return cookieStore.getAll()
        },
        setAll(cookiesToSet) {
          try {
            for (const { name, value, options } of cookiesToSet) {
              cookieStore.set(name, value, options)
            }
          } catch {
            // Read-only cookie store in some contexts; ignore refresh write failure here.
          }
        },
      },
    })

    const { data, error } = await supabase.auth.getClaims()
    const user = error ? null : userFromClaims(data?.claims as Record<string, unknown> | undefined)
    if (!user) return unauthorizedResponse()

    return { ok: true, user }
  } catch (error) {
    console.error('API authentication check failed', {
      errorType: error instanceof Error ? error.name : 'unknown',
    })
    return {
      ok: false,
      response: NextResponse.json(
        { error: '認証の確認に失敗しました。時間をおいて再度お試しください。' },
        { status: 503 },
      ),
    }
  }
}
