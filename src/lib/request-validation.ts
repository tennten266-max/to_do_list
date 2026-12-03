import { NextResponse } from 'next/server'

export const AI_MAX_REQUEST_BYTES = 16 * 1024
export const CONTACT_MAX_REQUEST_BYTES = 32 * 1024

export const LIMITS = {
  taskMaxLength: 200,
  answerMaxLength: 2000,
  historyMaxLength: 2000,
  titleMaxLength: 200,
  summaryMaxLength: 500,
  situationMaxLength: 2000,
  subtaskActionMaxLength: 300,
  subtaskMinutesMin: 1,
  subtaskMinutesMax: 24 * 60,
  contactEmailMaxLength: 254,
  contactMessageMaxLength: 5000,
  contactWebsiteMaxLength: 200,
} as const

type LimitedBody =
  | { tooLarge: true }
  | { tooLarge: false; text: string }

export type JsonValidationResult =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; response: NextResponse }

export function jsonError(message: string, status: number, headers?: HeadersInit): NextResponse {
  return NextResponse.json({ error: message }, { status, headers })
}

export async function readLimitedBody(request: Request, maxBytes: number): Promise<LimitedBody> {
  const contentLengthHeader = request.headers.get('content-length')
  if (contentLengthHeader !== null) {
    const contentLength = Number(contentLengthHeader)
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      return { tooLarge: true }
    }
  }

  const reader = request.body?.getReader()
  if (!reader) return { tooLarge: false, text: '' }

  const chunks: Uint8Array[] = []
  let totalBytes = 0

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      totalBytes += value.byteLength
      if (totalBytes > maxBytes) {
        await reader.cancel()
        return { tooLarge: true }
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }

  const body = new Uint8Array(totalBytes)
  let offset = 0
  for (const chunk of chunks) {
    body.set(chunk, offset)
    offset += chunk.byteLength
  }

  return { tooLarge: false, text: new TextDecoder().decode(body) }
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

export function hasOnlyAllowedKeys(
  obj: Record<string, unknown>,
  allowedKeys: readonly string[],
): boolean {
  const allowed = new Set(allowedKeys)
  return Object.keys(obj).every((key) => allowed.has(key))
}

export async function readValidatedJsonObject(
  request: Request,
  options: { maxBytes: number; allowedKeys: readonly string[] },
): Promise<JsonValidationResult> {
  const contentType = request.headers.get('content-type')?.toLowerCase() ?? ''
  if (!contentType.includes('application/json')) {
    return { ok: false, response: jsonError('リクエスト形式が不正です', 415) }
  }

  const limitedBody = await readLimitedBody(request, options.maxBytes)
  if (limitedBody.tooLarge) {
    return { ok: false, response: jsonError('送信できるデータ量を超えています', 413) }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(limitedBody.text)
  } catch {
    return { ok: false, response: jsonError('リクエスト形式が不正です', 400) }
  }

  if (!isPlainObject(parsed)) {
    return { ok: false, response: jsonError('リクエスト形式が不正です', 400) }
  }

  if (!hasOnlyAllowedKeys(parsed, options.allowedKeys)) {
    return { ok: false, response: jsonError('不正なフィールドが含まれています', 400) }
  }

  return { ok: true, data: parsed }
}

export function validateRequiredString(
  value: unknown,
  maxLength: number,
  emptyMessage: string,
  tooLongMessage: string,
): { ok: true; value: string } | { ok: false; response: NextResponse } {
  if (typeof value !== 'string') {
    return { ok: false, response: jsonError('入力の形式が不正です', 400) }
  }
  const trimmed = value.trim()
  if (!trimmed) {
    return { ok: false, response: jsonError(emptyMessage, 400) }
  }
  if (trimmed.length > maxLength) {
    return { ok: false, response: jsonError(tooLongMessage, 400) }
  }
  return { ok: true, value: trimmed }
}

export function validateOptionalString(
  value: unknown,
  maxLength: number,
  invalidTypeMessage: string,
  tooLongMessage: string,
): { ok: true; value: string } | { ok: false; response: NextResponse } {
  if (value === undefined) {
    return { ok: true, value: '' }
  }
  if (typeof value !== 'string') {
    return { ok: false, response: jsonError(invalidTypeMessage, 400) }
  }
  const trimmed = value.trim()
  if (trimmed.length > maxLength) {
    return { ok: false, response: jsonError(tooLongMessage, 400) }
  }
  return { ok: true, value: trimmed }
}

export function isValidEmail(value: string): boolean {
  return value.length <= LIMITS.contactEmailMaxLength && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/u.test(value)
}
