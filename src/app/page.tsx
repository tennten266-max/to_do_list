'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { HelpCircle, LogIn, LogOut, Mail, X } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import AuthForm from '@/components/AuthForm'
import TaskDecomposer from '@/components/TaskDecomposer'

export default function HomePage() {
  const [helpOpen, setHelpOpen] = useState(false)
  const [authDialogOpen, setAuthDialogOpen] = useState(false)
  const [isLoggedIn, setIsLoggedIn] = useState(false)
  const [userEmail, setUserEmail] = useState('')
  const [logoutDialogOpen, setLogoutDialogOpen] = useState(false)
  const [isLoggingOut, setIsLoggingOut] = useState(false)
  const [logoutError, setLogoutError] = useState('')

  useEffect(() => {
    const supabase = createClient()

    const syncAuth = async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession()
      const isRegisteredUser = Boolean(session?.user && !session.user.is_anonymous)
      setIsLoggedIn(isRegisteredUser)
      setUserEmail(isRegisteredUser ? session?.user?.email ?? '' : '')
    }

    void syncAuth()

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      const isRegisteredUser = Boolean(session?.user && !session.user.is_anonymous)
      setIsLoggedIn(isRegisteredUser)
      setUserEmail(isRegisteredUser ? session?.user?.email ?? '' : '')
      if (isRegisteredUser) {
        setAuthDialogOpen(false)
      }
    })

    return () => {
      subscription.unsubscribe()
    }
  }, [])

  useEffect(() => {
    if (!logoutDialogOpen && !helpOpen && !authDialogOpen) return

    function handleDialogKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      if (logoutDialogOpen && !isLoggingOut) setLogoutDialogOpen(false)
      else if (authDialogOpen) setAuthDialogOpen(false)
      else if (helpOpen) setHelpOpen(false)
    }

    window.addEventListener('keydown', handleDialogKeyDown)
    return () => window.removeEventListener('keydown', handleDialogKeyDown)
  }, [logoutDialogOpen, isLoggingOut, helpOpen, authDialogOpen])

  function handleAuthAction() {
    if (isLoggedIn) {
      setLogoutError('')
      setLogoutDialogOpen(true)
      return
    }

    setAuthDialogOpen(true)
  }

  async function confirmLogout() {
    if (isLoggingOut) return

    setIsLoggingOut(true)
    setLogoutError('')
    try {
      const { error } = await createClient().auth.signOut()
      if (error) {
        setLogoutError('ログアウトに失敗しました。通信状況をご確認のうえ、もう一度お試しください。')
        return
      }

      setIsLoggedIn(false)
      setUserEmail('')
      setLogoutDialogOpen(false)
    } catch {
      setLogoutError('ログアウトに失敗しました。通信状況をご確認のうえ、もう一度お試しください。')
    } finally {
      setIsLoggingOut(false)
    }
  }

  return (
    <main className="mx-auto min-h-svh w-full max-w-2xl px-4 py-5 sm:px-6 sm:py-8">
      <header className="mb-6 border-b border-zinc-200/80 pb-5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold tracking-[0.14em] text-zinc-400 uppercase">ToDo</p>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setHelpOpen(true)}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-zinc-600 transition hover:bg-zinc-200/60 hover:text-zinc-900"
            >
              <HelpCircle className="size-3.5" aria-hidden="true" />
              使い方
            </button>
            <Link
              href="/contact"
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-zinc-600 transition hover:bg-zinc-200/60 hover:text-zinc-900"
            >
              <Mail className="size-3.5" aria-hidden="true" />
              お問い合わせ
            </Link>
          </div>
        </div>

        <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 sm:text-[26px]">
              タスクを細分化する
            </h1>
            <p className="mt-1 text-sm leading-relaxed text-zinc-500">
              漠然とした予定を、すぐ着手できる具体的な行動に分けます。
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 sm:flex-col sm:items-end sm:pt-0">
            <p className="truncate text-xs text-zinc-500">
              {isLoggedIn ? `ログイン中: ${userEmail}` : 'ゲスト利用中（端末に保存）'}
            </p>
            <button
              type="button"
              onClick={handleAuthAction}
              className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50"
            >
              {isLoggedIn ? (
                <>
                  <LogOut className="size-3.5 text-zinc-500" aria-hidden="true" />
                  ログアウト
                </>
              ) : (
                <>
                  <LogIn className="size-3.5 text-zinc-500" aria-hidden="true" />
                  ログインして同期
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      <TaskDecomposer onOpenLogin={() => setAuthDialogOpen(true)} />

      {helpOpen ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center p-4 sm:items-center">
          <button
            type="button"
            aria-label="使い方を閉じる"
            className="absolute inset-0 bg-zinc-950/35 backdrop-blur-[2px]"
            onClick={() => setHelpOpen(false)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="help-title"
            className="relative w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-5 shadow-xl sm:p-6"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold tracking-[0.14em] text-zinc-400 uppercase">使い方</p>
                <h2 id="help-title" className="mt-1 text-lg font-semibold tracking-tight text-zinc-900">
                  やりたいことを、すぐ動けるToDoに
                </h2>
              </div>
              <button
                type="button"
                aria-label="閉じる"
                onClick={() => setHelpOpen(false)}
                className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-700"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            <ol className="mt-5 list-decimal space-y-3 pl-5 text-sm leading-6 text-zinc-600">
              <li>やりたいことを一言で入力して、「AIで分解」または「そのまま追加」を押します。</li>
              <li>曖昧なタスクは、状況に近い選択肢を選びます。</li>
              <li>細分化された各作業を見て、進捗と完了を管理します。</li>
              <li>ゲスト利用では端末内に保存されます。複数端末での同期はログイン後に利用できます。</li>
            </ol>

            <div className="mt-5 rounded-xl bg-zinc-50 p-3.5 text-sm leading-relaxed text-zinc-600 ring-1 ring-zinc-200/70">
              例: 「運動する」→ 「ウェアに着替える」「玄関に靴を出す」「5分だけ外を歩く」のように着手しやすい行動に分解されます。
            </div>

            <button
              type="button"
              onClick={() => setHelpOpen(false)}
              className="mt-6 inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-zinc-900 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-zinc-800"
            >
              閉じる
            </button>
          </div>
        </div>
      ) : null}

      {authDialogOpen ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center p-4 sm:items-center">
          <button
            type="button"
            aria-label="ログイン画面を閉じる"
            className="absolute inset-0 bg-zinc-950/35 backdrop-blur-[2px]"
            onClick={() => setAuthDialogOpen(false)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="auth-modal-title"
            className="relative flex w-full justify-center"
          >
            <AuthForm
              mode="modal"
              onClose={() => setAuthDialogOpen(false)}
              onAuthSuccess={() => setAuthDialogOpen(false)}
            />
          </div>
        </div>
      ) : null}

      {logoutDialogOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            type="button"
            aria-label="ログアウト確認を閉じる"
            className="absolute inset-0 bg-zinc-950/40 backdrop-blur-[2px]"
            disabled={isLoggingOut}
            onClick={() => setLogoutDialogOpen(false)}
          />
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="logout-title"
            aria-describedby="logout-description"
            className="relative w-full max-w-sm rounded-2xl border border-zinc-200 bg-white p-5 shadow-xl sm:p-6"
          >
            <h2 id="logout-title" className="text-lg font-semibold tracking-tight text-zinc-900">
              ログアウトしますか？
            </h2>
            <p id="logout-description" className="mt-2 text-sm leading-6 text-zinc-600">
              ログアウトしてもよろしいですか？
            </p>
            {logoutError ? (
              <p role="alert" className="mt-4 rounded-xl bg-red-50 px-3 py-2 text-sm font-medium text-red-700">
                {logoutError}
              </p>
            ) : null}
            <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                autoFocus
                disabled={isLoggingOut}
                onClick={() => setLogoutDialogOpen(false)}
                className="min-h-11 rounded-xl border border-zinc-200 bg-white px-4 py-2.5 text-sm font-medium text-zinc-700 transition hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-60"
              >
                キャンセル
              </button>
              <button
                type="button"
                disabled={isLoggingOut}
                onClick={() => void confirmLogout()}
                className="min-h-11 rounded-xl bg-zinc-900 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isLoggingOut ? 'ログアウト中...' : 'ログアウト'}
              </button>
            </div>
          </section>
        </div>
      ) : null}
    </main>
  )
}
