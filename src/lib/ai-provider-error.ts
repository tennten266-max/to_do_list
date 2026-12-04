import { NextResponse } from 'next/server'

export function createAIProviderErrorResponse(error: unknown, operation: string): NextResponse {
  const candidate = error && typeof error === 'object'
    ? error as { name?: unknown; status?: unknown; code?: unknown }
    : {}
  const status = typeof candidate.status === 'number' ? candidate.status : null
  const errorName = error instanceof Error ? error.name : 'unknown'
  const errorCode = typeof candidate.code === 'string' && /^[a-z0-9_-]{1,64}$/i.test(candidate.code)
    ? candidate.code
    : 'unknown'

  console.error(`${operation} failed`, {
    errorType: errorName,
    status,
    code: errorCode,
  })

  if (errorName === 'APIConnectionTimeoutError' || errorName === 'AbortError' || errorName === 'TimeoutError') {
    return NextResponse.json(
      { error: 'AI処理がタイムアウトしました。時間をおいて再度お試しください。' },
      { status: 504 },
    )
  }

  if (status === 401 || status === 403) {
    return NextResponse.json(
      { error: '現在AI機能を利用できません。時間をおいて再度お試しください。' },
      { status: 503 },
    )
  }

  if (status === 429) {
    return NextResponse.json(
      { error: 'AIサービスの利用上限に達しました。しばらく待ってから再度お試しください。' },
      { status: 429 },
    )
  }

  if (status !== null && status >= 500) {
    return NextResponse.json(
      { error: 'AIサービスで一時的なエラーが発生しました。時間をおいて再度お試しください。' },
      { status: 503 },
    )
  }

  if (status === 400 || error instanceof SyntaxError) {
    return NextResponse.json(
      { error: 'AIの応答を読み取れませんでした。もう一度お試しください。' },
      { status: 502 },
    )
  }

  return NextResponse.json(
    { error: '現在AI機能を利用できません。時間をおいて再度お試しください。' },
    { status: 502 },
  )
}
