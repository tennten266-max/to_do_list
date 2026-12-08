'use client'

import { useRef, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { X } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'

type AuthAction = 'magic-link' | 'signup' | 'password-login'
type AuthErrorInfo = { code?: string; status?: number }

function getAuthErrorMessage(error: AuthErrorInfo, action: AuthAction): string {
  if (error.status === 429 || error.code?.includes('rate_limit')) {
    return 'メール送信回数の上限に達しました。しばらく待ってから再度お試しください。'
  }

  if (error.code === 'email_not_confirmed') {
    return 'メールアドレスの確認が完了していません。確認メールのリンクを開いてください。'
  }

  if (error.code === 'invalid_credentials') {
    return 'メールアドレスまたはパスワードが正しくありません。'
  }

  if (error.code === 'otp_disabled') {
    return '未登録のメールアドレスです。先にパスワードを設定して新規登録してください。'
  }

  if (error.code === 'email_address_invalid' || error.code === 'validation_failed') {
    return '入力内容を確認してください。メールアドレスの形式やパスワード要件をご確認ください。'
  }

  const actionName = action === 'signup' ? '新規登録' : action === 'magic-link' ? 'ログインリンクの送信' : 'ログイン'
  const errorCode = error.code ?? (error.status ? `HTTP ${error.status}` : '不明')
  return `${actionName}に失敗しました。時間をおいて再度お試しください。（エラーコード: ${errorCode}）`
}

export default function AuthForm({
  callbackError = '',
  mode = 'page',
  onClose,
  onAuthSuccess,
}: {
  callbackError?: string
  mode?: 'page' | 'modal'
  onClose?: () => void
  onAuthSuccess?: () => void
}) {
  const router = useRouter()
  const formRef = useRef<HTMLFormElement>(null)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loadingAction, setLoadingAction] = useState<AuthAction | null>(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState(callbackError)

  function clearStatus() {
    setMessage('')
    setError('')
  }

  function getCallbackUrl(): string {
    return new URL('/auth/callback', window.location.origin).toString()
  }

  function validateEmail(): boolean {
    return formRef.current?.querySelector<HTMLInputElement>('#email')?.reportValidity() ?? false
  }

  async function handleMagicLink() {
    if (!validateEmail()) return
    clearStatus()
    setLoadingAction('magic-link')

    try {
      const { error: authError } = await createClient().auth.signInWithOtp({
        email: email.trim(),
        options: {
          emailRedirectTo: getCallbackUrl(),
          shouldCreateUser: false,
        },
      })

      if (authError) {
        setError(getAuthErrorMessage(authError, 'magic-link'))
        return
      }

      setMessage('ログインリンクを送信しました。登録済みのメールアドレスをご確認ください。')
    } catch {
      setError('ログインリンクを送信できませんでした。通信状況をご確認のうえ、再度お試しください。')
    } finally {
      setLoadingAction(null)
    }
  }

  async function handleSignUp() {
    if (!password || password.length < 6) {
      setError('新規登録には6文字以上のパスワードを入力してください。')
      return
    }

    clearStatus()
    setLoadingAction('signup')

    try {
      const { data, error: authError } = await createClient().auth.signUp({
        email: email.trim(),
        password,
        options: {
          emailRedirectTo: getCallbackUrl(),
        },
      })

      if (authError) {
        setError(getAuthErrorMessage(authError, 'signup'))
        return
      }

      if (!data.user || data.user.identities?.length === 0) {
        setPassword('')
        setMessage('登録リクエストを受け付けました。確認メールのリンクを開くと登録が完了します。メールが届かない場合は、入力内容や迷惑メールフォルダをご確認ください。')
        return
      }

      if (data.session) {
        setMessage('登録が完了し、ログインしました。')
        if (onAuthSuccess) {
          onAuthSuccess()
        } else {
          router.replace('/')
          router.refresh()
        }
        return
      }

      setPassword('')
      setMessage('登録リクエストを受け付けました。確認メールのリンクを開くと登録が完了します。')
    } catch {
      setError('新規登録に失敗しました。通信状況をご確認のうえ、再度お試しください。')
    } finally {
      setLoadingAction(null)
    }
  }

  async function handlePasswordLogin() {
    if (!validateEmail()) return
    if (!password || password.length < 6) {
      setError('パスワードを6文字以上で入力してください。')
      return
    }

    clearStatus()
    setLoadingAction('password-login')

    try {
      const { error: authError } = await createClient().auth.signInWithPassword({
        email: email.trim(),
        password,
      })

      if (authError) {
        setError(getAuthErrorMessage(authError, 'password-login'))
        return
      }

      if (onAuthSuccess) {
        onAuthSuccess()
      } else {
        router.replace('/')
        router.refresh()
      }
    } catch {
      setError('ログインに失敗しました。通信状況をご確認のうえ、再度お試しください。')
    } finally {
      setLoadingAction(null)
    }
  }

  const isLoading = loadingAction !== null

  const cardContent = (
    <div
      className={
        mode === 'modal'
          ? 'relative max-h-[90svh] w-full max-w-md overflow-y-auto rounded-2xl border border-zinc-200 bg-white p-5 shadow-xl sm:p-6'
          : 'w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm sm:p-7'
      }
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold tracking-[0.14em] text-zinc-400 uppercase">Account</p>
          <h1
            id={mode === 'modal' ? 'auth-modal-title' : undefined}
            className="mt-1 text-xl font-semibold tracking-tight text-zinc-900"
          >
            ログイン・新規登録
          </h1>
        </div>
        {mode === 'modal' && onClose ? (
          <button
            type="button"
            disabled={isLoading}
            onClick={onClose}
            aria-label="ログイン画面を閉じる"
            className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        ) : null}
      </div>
      <p className="mt-2 text-sm leading-6 text-zinc-500">
        ログインリンクは登録済みの方向けです。初めて利用する場合は、パスワードを設定して新規登録してください。
      </p>

      <form
        ref={formRef}
        onSubmit={(event: FormEvent<HTMLFormElement>) => {
          event.preventDefault()
          void handlePasswordLogin()
        }}
        className="mt-5 space-y-4"
      >
        <div>
          <label htmlFor="email" className="mb-1.5 block text-sm font-medium text-zinc-700">
            メールアドレス
          </label>
          <input
            id="email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(event) => {
              setEmail(event.target.value)
              clearStatus()
            }}
            required
            disabled={isLoading}
            className="min-h-11 w-full rounded-xl border border-zinc-200 bg-zinc-50/70 px-3.5 py-2.5 text-sm text-zinc-900 outline-none transition focus:border-zinc-900 focus:bg-white disabled:opacity-60"
            placeholder="you@example.com"
          />
        </div>

        <div>
          <label htmlFor="password" className="mb-1.5 block text-sm font-medium text-zinc-700">
            パスワード
          </label>
          <input
            id="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => {
              setPassword(event.target.value)
              clearStatus()
            }}
            maxLength={128}
            disabled={isLoading}
            className="min-h-11 w-full rounded-xl border border-zinc-200 bg-zinc-50/70 px-3.5 py-2.5 text-sm text-zinc-900 outline-none transition focus:border-zinc-900 focus:bg-white disabled:opacity-60"
            placeholder="6文字以上"
          />
          <p className="mt-1 text-xs text-zinc-500">
            新規登録には6文字以上のパスワードが必要です。
          </p>
        </div>

        <div className="space-y-2 pt-1">
          <button
            type="button"
            onClick={() => {
              if (!validateEmail()) return
              if (password.length < 6) {
                setError('パスワードを6文字以上で入力してください。')
                return
              }
              void handlePasswordLogin()
            }}
            disabled={isLoading || !email.trim() || password.length < 6}
            className="min-h-11 w-full rounded-xl bg-zinc-900 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loadingAction === 'password-login' ? 'ログイン中...' : 'パスワードでログイン'}
          </button>
          <button
            type="button"
            onClick={() => void handleMagicLink()}
            disabled={isLoading || !email.trim()}
            className="min-h-11 w-full rounded-xl border border-zinc-200 bg-white px-4 py-2.5 text-sm font-medium text-zinc-700 transition hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loadingAction === 'magic-link' ? '送信中...' : 'マジックリンクを送る'}
          </button>
        </div>
      </form>

      <div className="my-5 flex items-center gap-3">
        <div className="h-px flex-1 bg-zinc-200" />
        <span className="text-xs text-zinc-400">初めて利用する方</span>
        <div className="h-px flex-1 bg-zinc-200" />
      </div>

      <button
        type="button"
        onClick={() => {
          if (!validateEmail()) return
          void handleSignUp()
        }}
        disabled={isLoading || !email.trim() || password.length < 6}
        className="min-h-11 w-full rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {loadingAction === 'signup' ? '登録中...' : '新規登録する'}
      </button>

      {message ? (
        <p role="status" aria-live="polite" className="mt-4 rounded-xl bg-emerald-50 px-3.5 py-2.5 text-sm font-medium leading-6 text-emerald-800">
          {message}
        </p>
      ) : null}

      {error ? (
        <p className="mt-4 rounded-xl bg-red-50 px-3.5 py-2.5 text-sm font-medium leading-6 text-red-700" role="alert">
          {error}
        </p>
      ) : null}

      {mode === 'modal' && onClose ? (
        <button
          type="button"
          disabled={isLoading}
          onClick={onClose}
          className="mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-zinc-200 bg-white px-4 py-2.5 text-sm font-medium text-zinc-600 transition hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-60"
        >
          閉じる
        </button>
      ) : (
        <Link
          href="/"
          className="mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-zinc-200 bg-white px-4 py-2.5 text-sm font-medium text-zinc-600 transition hover:bg-zinc-50"
        >
          ToDo画面に戻る
        </Link>
      )}
    </div>
  )

  if (mode === 'modal') {
    return cardContent
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#FAFAFA] px-4 py-8">
      {cardContent}
    </main>
  )
}
