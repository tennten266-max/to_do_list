import { NextResponse } from 'next/server'
import { enforceContactRateLimit } from '@/lib/rate-limit'
import {
  CONTACT_MAX_REQUEST_BYTES,
  isValidEmail,
  jsonError,
  LIMITS,
  readValidatedJsonObject,
  validateOptionalString,
} from '@/lib/request-validation'

export const runtime = 'nodejs'

function formatReceivedAt(date: Date): string {
  return new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo',
    dateStyle: 'medium',
    timeStyle: 'long',
  }).format(date)
}

export async function POST(request: Request) {
  const parsedBody = await readValidatedJsonObject(request, {
    maxBytes: CONTACT_MAX_REQUEST_BYTES,
    allowedKeys: ['contact', 'message', 'website'],
  })
  if (!parsedBody.ok) return parsedBody.response

  const rateLimitResponse = await enforceContactRateLimit(request)
  if (rateLimitResponse) return rateLimitResponse

  const values = parsedBody.data

  const websiteResult = validateOptionalString(
    values.website,
    LIMITS.contactWebsiteMaxLength,
    'リクエスト形式が不正です',
    'リクエスト形式が不正です',
  )
  if (!websiteResult.ok) return websiteResult.response
  if (websiteResult.value) {
    return jsonError('入力内容をご確認ください', 400)
  }

  if (typeof values.message !== 'string' || values.message.length > LIMITS.contactMessageMaxLength) {
    return jsonError(`お問い合わせ内容は1〜${LIMITS.contactMessageMaxLength}文字で入力してください`, 400)
  }

  const message = values.message.trim()
  if (!message) {
    return jsonError('お問い合わせ内容を入力してください', 400)
  }

  const contactResult = validateOptionalString(
    values.contact,
    LIMITS.contactEmailMaxLength,
    '連絡先の形式が正しくありません',
    '連絡先には有効なメールアドレスを入力してください',
  )
  if (!contactResult.ok) return contactResult.response

  const contact = contactResult.value
  if (contact && !isValidEmail(contact)) {
    return jsonError('連絡先には有効なメールアドレスを入力してください', 400)
  }

  const apiKey = process.env.RESEND_API_KEY
  const recipient = process.env.CONTACT_EMAIL
  const sender = process.env.CONTACT_FROM_EMAIL
  if (!apiKey || !recipient || !sender || !isValidEmail(recipient) || !isValidEmail(sender)) {
    console.error('Contact email configuration is incomplete or invalid')
    return jsonError('現在お問い合わせを受け付けられません。時間をおいて再度お試しください。', 503)
  }

  const emailText = [
    'お問い合わせ内容',
    '--------------------',
    message,
    '',
    '返信用の連絡先',
    contact || '入力されていません',
    '',
    `受信日時（日本時間）: ${formatReceivedAt(new Date())}`,
  ].join('\n')

  const email: {
    from: string
    to: string
    subject: string
    text: string
    reply_to?: string
  } = {
    from: sender,
    to: recipient,
    subject: 'ToDoアプリへのお問い合わせ',
    text: emailText,
  }
  if (contact) email.reply_to = contact

  let response: Response
  try {
    response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(email),
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    })
  } catch {
    console.error('Contact email provider request failed')
    return jsonError('メールを送信できませんでした。時間をおいてから、もう一度お試しください。', 502)
  }

  if (!response.ok) {
    console.error('Contact email provider rejected the request', response.status)
    return jsonError('メールを送信できませんでした。時間をおいてから、もう一度お試しください。', 502)
  }

  return NextResponse.json({ message: 'お問い合わせを送信しました' })
}
