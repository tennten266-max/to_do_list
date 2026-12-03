'use client'

import { FormEvent, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import type { DecomposedStep, Subtask } from '@/lib/decompose'
import type { TaskAnalysis } from '@/lib/analyze'

const GUEST_TASKS_KEY = 'todo-decomposer-guest-tasks'

type ParentTask = {
  id: string
  title: string
  situation?: string
  summary?: string
  subtasks: Subtask[]
}

type ClarificationExchange = {
  question: string
  answer: string
}

const MAX_FOLLOW_UP_QUESTIONS = 3

function serializeTaskForDb(task: ParentTask) {
  return JSON.stringify({
    title: task.title,
    situation: task.situation ?? null,
    summary: task.summary ?? null,
    subtasks: task.subtasks,
  })
}

function parseTaskFromDbTitle(rawTitle: string): { title: string; situation?: string; summary?: string; subtasks: Subtask[] } {
  try {
    const parsed = JSON.parse(rawTitle) as {
      title?: string
      situation?: string | null
      summary?: string | null
      subtasks?: Subtask[]
    }

    if (parsed && typeof parsed === 'object' && Array.isArray(parsed.subtasks)) {
      return {
        title: typeof parsed.title === 'string' ? parsed.title : rawTitle,
        situation: typeof parsed.situation === 'string' ? parsed.situation : undefined,
        summary: typeof parsed.summary === 'string' ? parsed.summary : undefined,
        subtasks: parsed.subtasks,
      }
    }
  } catch {
    // plain text title, fall through below
  }

  return {
    title: rawTitle,
    subtasks: [
      {
        id: crypto.randomUUID(),
        action: rawTitle,
        minutes: 15,
        done: false,
      },
    ],
  }
}

function SituationModal({
  task,
  analysis,
  loading,
  loadingStep,
  error,
  showLoginAction,
  onOpenLogin,
  onSelect,
  onCancel,
}: {
  task: string
  analysis: TaskAnalysis
  loading: boolean
  loadingStep: string
  error: string
  showLoginAction: boolean
  onOpenLogin?: () => void
  onSelect: (answer: string) => void
  onCancel: () => void
}) {
  const [otherInput, setOtherInput] = useState('')
  const [otherMode, setOtherMode] = useState(false)

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !loading) {
        onCancel()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [loading, onCancel])

  if (!analysis.needsClarification || !analysis.question || !analysis.options) return null

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center p-4 sm:items-center">
      <button
        type="button"
        disabled={loading}
        className="absolute inset-0 bg-orange-950/30 backdrop-blur-sm disabled:cursor-wait"
        aria-label="閉じる"
        onClick={onCancel}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="situation-title"
        className="relative max-h-[90svh] w-full max-w-md overflow-y-auto rounded-3xl border border-orange-100 bg-white p-5 shadow-2xl sm:p-6"
      >
        <p className="text-xs font-semibold tracking-wide text-orange-500 uppercase">状況確認</p>
        <h2 id="situation-title" className="mt-1 text-xl font-semibold tracking-tight text-stone-800">
          {analysis.question}
        </h2>
        <p className="mt-2 text-sm text-stone-500">
          「{task}」について、いちばん近い状況を選んでください。
        </p>
        {loading ? (
          <div className="mt-4 flex items-center gap-2 rounded-2xl bg-orange-50 px-3 py-2 text-sm font-semibold text-orange-700" role="status" aria-live="polite">
            <span className="size-4 animate-spin rounded-full border-2 border-orange-200 border-t-orange-500" aria-hidden="true" />
            {loadingStep || '回答を反映しています…'}
          </div>
        ) : null}
        {error ? (
          <div role="alert" className="mt-4 space-y-2 rounded-2xl bg-red-50 px-3 py-2.5 text-sm font-medium text-red-700">
            <p>{error}</p>
            {showLoginAction ? (
              onOpenLogin ? (
                <button
                  type="button"
                  onClick={() => {
                    onCancel()
                    onOpenLogin()
                  }}
                  className="inline-flex rounded-xl bg-orange-500 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-orange-600"
                >
                  ログイン画面を開く
                </button>
              ) : (
                <Link
                  href="/auth"
                  className="inline-flex rounded-xl bg-orange-500 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-orange-600"
                >
                  ログイン画面へ進む
                </Link>
              )
            ) : null}
          </div>
        ) : null}
        <div className="mt-5 grid grid-cols-1 gap-2">
          {analysis.options.map((option, index) => (
            <button
              key={`${option}-${index}`}
              type="button"
              disabled={loading}
              onClick={() => {
                if (option === 'その他') {
                  setOtherMode(true)
                  return
                }
                onSelect(option)
              }}
              className="rounded-2xl border border-orange-100 bg-orange-50 px-4 py-3 text-left transition hover:border-orange-400 hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <span className="block font-semibold text-stone-800">{option}</span>
            </button>
          ))}
        </div>
        {otherMode ? (
          <div className="mt-4 space-y-2">
            <label htmlFor="other-answer" className="block text-sm font-semibold text-stone-700">
              回答を入力してください
            </label>
            <textarea
              id="other-answer"
              value={otherInput}
              onChange={(event) => setOtherInput(event.target.value)}
              rows={3}
              maxLength={500}
              autoFocus
              disabled={loading}
              className="w-full resize-none rounded-2xl border border-orange-200 bg-orange-50/70 px-4 py-3 text-sm text-stone-800 outline-none focus-visible:ring-2 focus-visible:ring-orange-400"
              placeholder="具体的な状況を入力"
            />
            <button
              type="button"
              disabled={!otherInput.trim() || loading}
              onClick={() => onSelect(otherInput.trim())}
              className="w-full rounded-2xl bg-orange-500 px-4 py-3 font-semibold text-white transition hover:bg-orange-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              この回答で進む
            </button>
          </div>
        ) : null}
        <button
          type="button"
          onClick={onCancel}
          className="mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-2xl border border-stone-200 bg-white px-4 py-2.5 text-sm font-semibold text-stone-600 transition hover:border-stone-300 hover:bg-stone-50"
        >
          分解をキャンセル
        </button>
      </div>
    </div>
  )
}

async function readApiResponse<T>(response: Response): Promise<T> {
  const rawText = await response.text()
  let data: unknown = null
  if (rawText) {
    try {
      data = JSON.parse(rawText)
    } catch {
      data = null
    }
  }

  if (!response.ok) {
    const message = data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
      ? data.error
      : '通信に失敗しました。時間をおいて再度お試しください。'
    throw new Error(message)
  }

  if (data === null) {
    throw new Error('サーバーからの応答を読み取れませんでした。時間をおいて再度お試しください。')
  }

  return data as T
}

function isValidStoredSubtask(value: unknown): value is Subtask {
  if (!value || typeof value !== 'object') return false
  const item = value as Record<string, unknown>
  return (
    typeof item.id === 'string'
    && typeof item.action === 'string'
    && typeof item.minutes === 'number'
    && Number.isFinite(item.minutes)
    && typeof item.done === 'boolean'
  )
}

function isValidStoredTask(value: unknown): value is ParentTask {
  if (!value || typeof value !== 'object') return false
  const task = value as Record<string, unknown>
  return (
    typeof task.id === 'string'
    && typeof task.title === 'string'
    && (task.situation === undefined || typeof task.situation === 'string')
    && (task.summary === undefined || typeof task.summary === 'string')
    && Array.isArray(task.subtasks)
    && task.subtasks.every(isValidStoredSubtask)
  )
}

function ParentTaskCard({
  task,
  onToggle,
  onDelete,
  onRedecompose,
  redecomposingSubtaskId,
  isSaving,
}: {
  task: ParentTask
  onToggle: (taskId: string, subtaskId: string) => void
  onDelete: (taskId: string) => void
  onRedecompose: (taskId: string, subtaskId: string) => void
  redecomposingSubtaskId: string | null
  isSaving: boolean
}) {
  const doneCount = task.subtasks.filter((item) => item.done).length
  const total = task.subtasks.length
  const allDone = total > 0 && doneCount === total
  const progress = total === 0 ? 0 : Math.round((doneCount / total) * 100)

  return (
    <article className="rounded-3xl border border-orange-100 bg-white p-5 shadow-sm sm:p-6">
      <header className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold tracking-wide text-orange-400 uppercase">親タスク</p>
          <h2 className="mt-1 text-lg font-semibold tracking-tight text-stone-800">{task.summary ?? task.title}</h2>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <p
            className={`rounded-full px-3 py-1 text-sm font-semibold ${
              allDone ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'
            }`}
          >
            完了 {doneCount}/{total}
          </p>
          <button
            type="button"
            onClick={() => onDelete(task.id)}
            disabled={isSaving}
            className="rounded-full border border-stone-200 bg-white px-2.5 py-1 text-[11px] font-medium text-stone-600 transition hover:border-red-200 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-50"
          >
            削除
          </button>
        </div>
      </header>

      <div className="mb-4 h-2 overflow-hidden rounded-full bg-orange-100">
        <div
          className={`h-full rounded-full transition-all ${allDone ? 'bg-emerald-500' : 'bg-orange-400'}`}
          style={{ width: `${progress}%` }}
        />
      </div>

      {allDone ? (
        <p className="mb-4 rounded-2xl bg-emerald-50 px-3 py-2 text-center text-sm font-semibold text-emerald-700">
          Task Completed!
        </p>
      ) : null}

      <ul className="flex flex-col gap-2">
        {task.subtasks.map((item) => (
          <li key={item.id}>
            <div
              className={`flex items-start gap-3 rounded-2xl border px-3 py-3 ${
                item.done
                  ? 'border-emerald-100 bg-emerald-50'
                  : 'border-orange-100 bg-orange-50/60 hover:border-orange-300'
              }`}
            >
              <label htmlFor={`subtask-${task.id}-${item.id}`} className="flex min-w-0 flex-1 cursor-pointer items-start gap-3">
                <input
                  id={`subtask-${task.id}-${item.id}`}
                  type="checkbox"
                  checked={item.done}
                  disabled={isSaving}
                  onChange={() => onToggle(task.id, item.id)}
                  className="mt-0.5 size-5 shrink-0 accent-emerald-600"
                />
                <span className="min-w-0 flex-1">
                  <span className="mb-1 inline-flex rounded-full bg-amber-400 px-2 py-0.5 text-[11px] font-semibold text-amber-950">
                    {item.minutes}分
                  </span>
                  <span
                    className={`mt-1 block text-sm leading-6 ${
                      item.done ? 'text-emerald-700/70 line-through' : 'text-stone-800'
                    }`}
                  >
                    {item.action}
                  </span>
                </span>
              </label>
              <button
                type="button"
                onClick={() => onRedecompose(task.id, item.id)}
                disabled={isSaving || item.done || redecomposingSubtaskId === item.id}
                className="mt-1 shrink-0 rounded-xl border border-orange-200 bg-white px-2 py-1 text-[11px] font-semibold text-orange-700 transition hover:border-orange-400 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {redecomposingSubtaskId === item.id ? '分解中' : item.done ? '完了済み' : 'さらに分解'}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </article>
  )
}

function TaskCardSkeleton() {
  return (
    <div className="animate-pulse rounded-3xl border border-orange-100 bg-white p-5 sm:p-6" aria-hidden>
      <div className="mb-5 flex items-start justify-between">
        <div className="space-y-2">
          <div className="h-3 w-16 rounded bg-orange-100" />
          <div className="h-5 w-48 rounded bg-orange-100" />
        </div>
        <div className="h-7 w-20 rounded-full bg-amber-100" />
      </div>
      <div className="space-y-2">
        <div className="h-16 rounded-2xl bg-orange-50" />
        <div className="h-16 rounded-2xl bg-orange-50" />
        <div className="h-16 rounded-2xl bg-orange-50" />
      </div>
    </div>
  )
}

export default function TaskDecomposer({ onOpenLogin }: { onOpenLogin?: () => void }) {
  const [draft, setDraft] = useState('')
  const [taskSearch, setTaskSearch] = useState('')
  const [pendingTitle, setPendingTitle] = useState('')
  const [pendingHistory, setPendingHistory] = useState<ClarificationExchange[]>([])
  const [analysis, setAnalysis] = useState<TaskAnalysis | null>(null)
  const [modalOpen, setModalOpen] = useState(false)
  const [deleteTargetTask, setDeleteTargetTask] = useState<ParentTask | null>(null)
  const [tasks, setTasks] = useState<ParentTask[]>([])
  const [savingTaskIds, setSavingTaskIds] = useState<string[]>([])
  const [redecomposingSubtaskId, setRedecomposingSubtaskId] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [loadingStep, setLoadingStep] = useState('')
  const [error, setError] = useState('')
  const [userId, setUserId] = useState<string | null>(null)
  const [authReady, setAuthReady] = useState(false)
  const activeSyncedUserIdRef = useRef<string | null>(null)
  const syncInFlightRef = useRef(false)
  const abortControllerRef = useRef<AbortController | null>(null)

  const isAuthenticated = Boolean(userId)
  const showLoginAction = Boolean(!isAuthenticated && error && /ログイン|認証|ゲスト利用|上限/.test(error))
  const normalizedTaskSearch = taskSearch.trim().toLocaleLowerCase()
  const filteredTasks = normalizedTaskSearch
    ? tasks.filter((task) => {
        const searchText = [
          task.title,
          task.summary,
          task.situation,
          ...task.subtasks.map((subtask) => subtask.action),
        ]
          .filter(Boolean)
          .join(' ')
          .toLocaleLowerCase()

        return searchText.includes(normalizedTaskSearch)
      })
    : tasks

  function readLocalTasks(): ParentTask[] {
    if (typeof window === 'undefined') return []

    try {
      const savedTasks = window.localStorage.getItem(GUEST_TASKS_KEY)
      if (!savedTasks) return []

      const parsedTasks: unknown = JSON.parse(savedTasks)
      if (!Array.isArray(parsedTasks)) return []
      return parsedTasks.filter(isValidStoredTask)
    } catch {
      window.localStorage.removeItem(GUEST_TASKS_KEY)
      return []
    }
  }

  function persistLocalTasks(nextTasks: ParentTask[]) {
    if (typeof window === 'undefined') return

    try {
      if (nextTasks.length === 0) {
        window.localStorage.removeItem(GUEST_TASKS_KEY)
        return
      }

      window.localStorage.setItem(GUEST_TASKS_KEY, JSON.stringify(nextTasks))
    } catch {
      // 端末の保存制限により、保存に失敗した場合は無視する
    }
  }

  useEffect(() => {
    const supabase = createClient()

    async function loadSupabaseTasks(currentUserId: string) {
      const { data, error } = await supabase
        .from('todos')
        .select('*')
        .eq('user_id', currentUserId)
        .order('created_at', { ascending: false })

      if (error) {
        setError('データの読み込みに失敗しました')
        return
      }

      const mappedTasks = (data ?? []).map((row) => {
        const parsed = parseTaskFromDbTitle(row.title)
        return {
          id: row.id,
          title: parsed.title,
          situation: parsed.situation,
          summary: parsed.summary,
          subtasks: parsed.subtasks.map((subtask) => ({
            ...subtask,
            id: subtask.id || crypto.randomUUID(),
            done: Boolean(subtask.done),
          })),
        }
      })

      setTasks(mappedTasks)
    }

    async function syncGuestTasksToSupabase(currentUserId: string) {
      if (syncInFlightRef.current && activeSyncedUserIdRef.current === currentUserId) {
        return
      }
      syncInFlightRef.current = true
      activeSyncedUserIdRef.current = currentUserId

      try {
        const localTasks = readLocalTasks()
        if (localTasks.length === 0) {
          await loadSupabaseTasks(currentUserId)
          return
        }

        const rows = localTasks.map((task) => ({
          id: task.id,
          title: serializeTaskForDb(task),
          user_id: currentUserId,
          is_completed: task.subtasks.length > 0 && task.subtasks.every((item) => item.done),
        }))

        const { data, error } = await supabase.from('todos').upsert(rows).select('id')

        if (error || !data || data.length !== rows.length) {
          setError('ゲストデータの同期に失敗しました')
          await loadSupabaseTasks(currentUserId)
          return
        }

        persistLocalTasks([])
        await loadSupabaseTasks(currentUserId)
      } finally {
        syncInFlightRef.current = false
      }
    }

    const applySession = (session: { user?: { id: string; is_anonymous?: boolean } } | null) => {
      const registeredUser = session?.user && !session.user.is_anonymous ? session.user : null
      if (registeredUser) {
        setUserId(registeredUser.id)
        setAuthReady(true)
        if (activeSyncedUserIdRef.current !== registeredUser.id) {
          void syncGuestTasksToSupabase(registeredUser.id)
        }
        return
      }

      activeSyncedUserIdRef.current = null
      setUserId(null)
      setAuthReady(true)
      setTasks(readLocalTasks())
    }

    const syncAuthState = async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession()
      applySession(session)
    }

    void syncAuthState()

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      applySession(session)
    })

    return () => {
      subscription.unsubscribe()
    }
  }, [])

  useEffect(() => {
    if (!authReady) return

    if (!isAuthenticated) {
      persistLocalTasks(tasks)
      return
    }

  }, [tasks, authReady, isAuthenticated])

  useEffect(() => {
    if (!deleteTargetTask) return

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !savingTaskIds.includes(deleteTargetTask!.id)) {
        setDeleteTargetTask(null)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [deleteTargetTask, savingTaskIds])

  function isAbortError(caughtError: unknown): boolean {
    return caughtError instanceof DOMException && caughtError.name === 'AbortError'
  }

  function cancelDecomposition() {
    abortControllerRef.current?.abort()
    abortControllerRef.current = null
    setModalOpen(false)
    setAnalysis(null)
    setPendingTitle('')
    setPendingHistory([])
    setLoading(false)
    setLoadingStep('')
    setError('')
  }

  async function ensureAiSession() {
    const supabase = createClient()
    const {
      data: { session },
    } = await supabase.auth.getSession()

    if (session?.user) return

    const { data, error: signInError } = await supabase.auth.signInAnonymously()
    if (signInError || !data.session) {
      throw new Error('AI機能を利用するにはログインが必要です。ログイン画面からログインしてください。')
    }
  }

  async function addTask(title: string, steps: DecomposedStep[], situation?: string, summary?: string) {
    const nextTask: ParentTask = {
      id: crypto.randomUUID(),
      title,
      situation,
      summary: summary || title,
      subtasks: steps.map((step) => ({ ...step, id: crypto.randomUUID(), done: false })),
    }

    if (isAuthenticated && userId) {
      const supabase = createClient()
      const { data, error } = await supabase
        .from('todos')
        .insert({
          id: nextTask.id,
          user_id: userId,
          title: serializeTaskForDb(nextTask),
          is_completed: false,
        })
        .select('id')
        .single()

      if (error || !data) {
        throw new Error('タスクをクラウドに保存できませんでした。再試行してください。')
      }
    }

    setTasks((current) => {
      const nextTasks = [nextTask, ...current]
      if (!isAuthenticated || !userId) persistLocalTasks(nextTasks)
      return nextTasks
    })
  }

  async function handleManualAdd() {
    const title = draft.trim()
    if (!title) {
      setError('タスクを入力してください')
      return
    }
    if (loading) return

    setError('')
    setLoading(true)
    setLoadingStep('タスクを追加中…')
    try {
      await addTask(title, [{ action: title, minutes: 15 }])
      setDraft('')
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : 'タスクの追加に失敗しました')
    } finally {
      setLoading(false)
      setLoadingStep('')
    }
  }

  async function decomposeTask(title: string, answer?: string, summary?: string, signal?: AbortSignal) {
    setLoadingStep('具体的な行動に分解中…')
    await ensureAiSession()
    const response = await fetch('/api/decompose-task', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ task: title, ...(answer ? { answer } : {}) }),
      signal,
    })
    const steps = await readApiResponse<DecomposedStep[]>(response)
    await addTask(title, steps, answer, summary)
  }

  async function summarizeTask(title: string, historyContext: string, signal?: AbortSignal): Promise<string> {
    setLoadingStep('状況を要約中…')
    await ensureAiSession()
    const response = await fetch('/api/summarize-task', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ task: title, history: historyContext }),
      signal,
    })
    const result = await readApiResponse<{ summary: string }>(response)
    const summary = result.summary.trim()
    if (!summary) throw new Error('タスクの要約を取得できませんでした')
    return summary
  }

  async function redecomposeSubtask(taskId: string, subtaskId: string) {
    if (redecomposingSubtaskId || savingTaskIds.includes(taskId)) return

    const parentTask = tasks.find((task) => task.id === taskId)
    const targetSubtask = parentTask?.subtasks.find((subtask) => subtask.id === subtaskId)
    if (!parentTask || !targetSubtask) return

    setRedecomposingSubtaskId(subtaskId)
    setSavingTaskIds((current) => [...current, taskId])
    setError('')
    try {
      await ensureAiSession()
      const response = await fetch('/api/redecompose-subtask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: parentTask.title,
          summary: parentTask.summary,
          situation: parentTask.situation,
          subtask: {
            action: targetSubtask.action,
            minutes: targetSubtask.minutes,
          },
        }),
      })
      const steps = await readApiResponse<DecomposedStep[]>(response)
      const replacement = steps.map((step) => ({
        ...step,
        id: crypto.randomUUID(),
        done: false,
      }))
      const targetIndex = parentTask.subtasks.findIndex((subtask) => subtask.id === subtaskId)
      if (targetIndex < 0) return

      const updatedTask: ParentTask = {
        ...parentTask,
        subtasks: [
          ...parentTask.subtasks.slice(0, targetIndex),
          ...replacement,
          ...parentTask.subtasks.slice(targetIndex + 1),
        ],
      }

      if (isAuthenticated && userId) {
        const supabase = createClient()
        const { data, error } = await supabase
          .from('todos')
          .update({
            title: serializeTaskForDb(updatedTask),
            is_completed: updatedTask.subtasks.length > 0 && updatedTask.subtasks.every((item) => item.done),
          })
          .eq('id', taskId)
          .select('id')
          .maybeSingle()

        if (error || !data) {
          throw new Error('クラウドへの保存に失敗しました。変更は反映されていません。')
        }
      }

      setTasks((current) => {
        const nextTasks = current.map((task) => (task.id === taskId ? updatedTask : task))
        if (!isAuthenticated || !userId) persistLocalTasks(nextTasks)
        return nextTasks
      })
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : '子タスクの再分解に失敗しました')
    } finally {
      setRedecomposingSubtaskId(null)
      setSavingTaskIds((current) => current.filter((id) => id !== taskId))
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const title = draft.trim()
    if (!title) {
      setError('タスクを入力してください')
      return
    }
    if (loading) return

    const controller = new AbortController()
    abortControllerRef.current = controller

    setError('')
    setLoading(true)
    setLoadingStep('タスクを分析中…')
    try {
      await ensureAiSession()
      const response = await fetch('/api/analyze-task', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ task: title }),
        signal: controller.signal,
      })
      const result = await readApiResponse<TaskAnalysis>(response)
      if (result.needsClarification) {
        setPendingTitle(title)
        setPendingHistory([])
        setAnalysis(result)
        setModalOpen(true)
        return
      }
      await decomposeTask(title, undefined, undefined, controller.signal)
      setDraft('')
    } catch (caughtError) {
      if (isAbortError(caughtError)) return
      setError(caughtError instanceof Error ? caughtError.message : 'タスクの追加に失敗しました')
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null
      }
      setLoading(false)
      setLoadingStep('')
    }
  }

  async function handleSelectSituation(answer: string) {
    if (loading) return

    const controller = new AbortController()
    abortControllerRef.current = controller

    const title = pendingTitle
    const question = analysis?.question ?? ''
    const nextHistory = [...pendingHistory, { question, answer }]
    const historyContext = nextHistory
      .map((exchange, index) => `質問${index + 1}: ${exchange.question}\n回答${index + 1}: ${exchange.answer}`)
      .join('\n')
    setLoading(true)
    setLoadingStep('回答を分析中…')
    setError('')
    try {
      await ensureAiSession()
      const response = await fetch('/api/analyze-task', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ task: title, answer: historyContext }),
        signal: controller.signal,
      })
      const result = await readApiResponse<TaskAnalysis>(response)

      if (result.needsClarification) {
        if (nextHistory.length <= MAX_FOLLOW_UP_QUESTIONS) {
          setPendingHistory(nextHistory)
          setAnalysis(result)
          setModalOpen(true)
          return
        }

        const summary = await summarizeTask(title, historyContext, controller.signal)
        await decomposeTask(title, historyContext, summary, controller.signal)
        setModalOpen(false)
        setAnalysis(null)
        setDraft('')
        setPendingTitle('')
        setPendingHistory([])
        return
      }

      const summary = await summarizeTask(title, historyContext, controller.signal)
      await decomposeTask(title, historyContext, summary, controller.signal)
      setModalOpen(false)
      setAnalysis(null)
      setDraft('')
      setPendingTitle('')
      setPendingHistory([])
    } catch (caughtError) {
      if (isAbortError(caughtError)) return
      setError(caughtError instanceof Error ? caughtError.message : 'タスクの追加に失敗しました')
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null
      }
      setLoading(false)
      setLoadingStep('')
    }
  }

  async function toggleSubtask(taskId: string, subtaskId: string) {
    if (savingTaskIds.includes(taskId)) return

    const currentTask = tasks.find((task) => task.id === taskId)
    if (!currentTask || !currentTask.subtasks.some((item) => item.id === subtaskId)) return

    const updatedTask: ParentTask = {
      ...currentTask,
      subtasks: currentTask.subtasks.map((item) =>
        item.id === subtaskId ? { ...item, done: !item.done } : item,
      ),
    }

    setError('')
    if (isAuthenticated && userId) {
      setSavingTaskIds((current) => [...current, taskId])
      try {
        const supabase = createClient()
        const { data, error } = await supabase
          .from('todos')
          .update({
            title: serializeTaskForDb(updatedTask),
            is_completed: updatedTask.subtasks.length > 0 && updatedTask.subtasks.every((item) => item.done),
          })
          .eq('id', taskId)
          .select('id')
          .maybeSingle()

        if (error || !data) throw new Error()
        setTasks((current) => current.map((task) => (task.id === taskId ? updatedTask : task)))
      } catch {
        setError('完了状態をクラウドに保存できませんでした。変更は反映されていません。')
      } finally {
        setSavingTaskIds((current) => current.filter((id) => id !== taskId))
      }
      return
    }

    setTasks((current) => {
      const nextTasks = current.map((task) => (task.id === taskId ? updatedTask : task))
      persistLocalTasks(nextTasks)
      return nextTasks
    })
  }

  function requestDeleteTask(taskId: string) {
    const target = tasks.find((task) => task.id === taskId)
    if (!target || savingTaskIds.includes(taskId)) return
    setDeleteTargetTask(target)
  }

  async function confirmDeleteTask() {
    if (!deleteTargetTask) return
    const taskId = deleteTargetTask.id
    if (savingTaskIds.includes(taskId)) return

    if (!isAuthenticated || !userId) {
      setTasks((current) => {
        const nextTasks = current.filter((task) => task.id !== taskId)
        persistLocalTasks(nextTasks)
        return nextTasks
      })
      setDeleteTargetTask(null)
      return
    }

    setError('')
    setSavingTaskIds((current) => [...current, taskId])
    try {
      const supabase = createClient()
      const { data, error } = await supabase
        .from('todos')
        .delete()
        .eq('id', taskId)
        .select('id')
        .maybeSingle()

      if (error || !data) throw new Error()
      setTasks((current) => current.filter((task) => task.id !== taskId))
      setDeleteTargetTask(null)
    } catch {
      setError('タスクをクラウドから削除できませんでした。変更は反映されていません。')
      setDeleteTargetTask(null)
    } finally {
      setSavingTaskIds((current) => current.filter((id) => id !== taskId))
    }
  }

  return (
    <div className="flex flex-col gap-4 pb-16">
      <form
        onSubmit={handleSubmit}
        className="sticky top-0 z-10 rounded-3xl border border-orange-100 bg-white/90 p-4 shadow-sm backdrop-blur-md sm:p-5"
      >
        <label htmlFor="task" className="mb-2 block text-sm font-semibold text-stone-700">
          やりたいこと
        </label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            id="task"
            type="text"
            value={draft}
            maxLength={200}
            placeholder="例: 就活する"
            className="min-h-12 w-full rounded-2xl border border-orange-200 bg-orange-50/70 px-4 text-base text-stone-800 outline-none focus-visible:ring-2 focus-visible:ring-orange-400"
            onChange={(event) => {
              setDraft(event.target.value)
              if (error) setError('')
            }}
          />
          <div className="flex shrink-0 gap-2">
            <button
              type="submit"
              disabled={loading}
              className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-2xl bg-orange-500 px-4 font-semibold text-white shadow-sm hover:bg-orange-600 disabled:cursor-not-allowed disabled:opacity-60 sm:flex-none sm:px-5"
            >
              {loading ? (
                <>
                  <span className="size-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                  {loadingStep || '処理中…'}
                </>
              ) : (
                'AIで分解'
              )}
            </button>
            <button
              type="button"
              disabled={loading || !draft.trim()}
              onClick={() => void handleManualAdd()}
              className="inline-flex min-h-12 shrink-0 items-center justify-center rounded-2xl border border-stone-200 bg-white px-3.5 text-sm font-semibold text-stone-700 transition hover:border-stone-300 hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              そのまま追加
            </button>
          </div>
        </div>
        {error && !modalOpen ? (
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-red-50 px-3 py-2 text-sm font-medium text-red-700" role="alert">
            <span>{error}</span>
            {showLoginAction ? (
              onOpenLogin ? (
                <button
                  type="button"
                  onClick={onOpenLogin}
                  className="shrink-0 rounded-xl bg-orange-500 px-3 py-1 text-xs font-semibold text-white transition hover:bg-orange-600"
                >
                  ログイン画面を開く
                </button>
              ) : (
                <Link
                  href="/auth"
                  className="shrink-0 rounded-xl bg-orange-500 px-3 py-1 text-xs font-semibold text-white transition hover:bg-orange-600"
                >
                  ログイン画面へ進む
                </Link>
              )
            ) : null}
          </div>
        ) : null}
      </form>

      {tasks.length > 0 ? (
        <div className="rounded-3xl border border-orange-100 bg-white p-4 shadow-sm sm:p-5">
          <label htmlFor="task-search" className="mb-2 block text-sm font-semibold text-stone-700">
            タスクを検索
          </label>
          <input
            id="task-search"
            type="search"
            value={taskSearch}
            onChange={(event) => setTaskSearch(event.target.value)}
            placeholder="元のタスク名、状況、子タスク名など"
            className="min-h-11 w-full rounded-2xl border border-orange-200 bg-orange-50/70 px-4 text-base text-stone-800 outline-none focus-visible:ring-2 focus-visible:ring-orange-400"
          />
        </div>
      ) : null}

      {loading && !modalOpen ? (
        <div className="space-y-2">
          {loadingStep ? (
            <p className="px-2 text-xs font-semibold text-orange-600" role="status" aria-live="polite">
              {loadingStep}
            </p>
          ) : null}
          <TaskCardSkeleton />
        </div>
      ) : null}

      {tasks.length === 0 && !loading ? (
        <p className="rounded-3xl border border-dashed border-orange-200 bg-white/70 px-5 py-10 text-center text-sm text-stone-500">
          「就活する」のように入力して「AIで分解」を押すと、状況を聞いて具体的な行動に分けます。AIを使わず「そのまま追加」もできます。
        </p>
      ) : null}

      {tasks.length > 0 && filteredTasks.length === 0 ? (
        <p className="rounded-3xl border border-dashed border-orange-200 bg-white/70 px-5 py-10 text-center text-sm text-stone-500">
          「{taskSearch.trim()}」に一致するタスクはありません。
        </p>
      ) : null}

      {filteredTasks.map((task) => (
        <ParentTaskCard
          key={task.id}
          task={task}
          onToggle={toggleSubtask}
          onDelete={requestDeleteTask}
          onRedecompose={redecomposeSubtask}
          redecomposingSubtaskId={redecomposingSubtaskId}
          isSaving={savingTaskIds.includes(task.id)}
        />
      ))}

      {modalOpen && analysis ? (
        <SituationModal
          key={analysis.question}
          task={pendingTitle}
          analysis={analysis}
          loading={loading}
          loadingStep={loadingStep}
          error={error}
          showLoginAction={showLoginAction}
          onOpenLogin={onOpenLogin}
          onSelect={handleSelectSituation}
          onCancel={cancelDecomposition}
        />
      ) : null}

      {deleteTargetTask ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            type="button"
            aria-label="削除確認を閉じる"
            disabled={savingTaskIds.includes(deleteTargetTask.id)}
            className="absolute inset-0 bg-stone-950/40 backdrop-blur-sm"
            onClick={() => setDeleteTargetTask(null)}
          />
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-task-title"
            aria-describedby="delete-task-description"
            className="relative w-full max-w-sm rounded-3xl border border-orange-100 bg-white p-5 shadow-2xl sm:p-6"
          >
            <h2 id="delete-task-title" className="text-xl font-semibold tracking-tight text-stone-800">
              タスクを削除しますか？
            </h2>
            <p id="delete-task-description" className="mt-2 text-sm leading-6 text-stone-600">
              「{deleteTargetTask.summary ?? deleteTargetTask.title}」を削除します。この操作は取り消せません。
            </p>
            <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                autoFocus
                disabled={savingTaskIds.includes(deleteTargetTask.id)}
                onClick={() => setDeleteTargetTask(null)}
                className="min-h-11 rounded-2xl border border-stone-200 bg-white px-4 py-2.5 text-sm font-semibold text-stone-600 transition hover:border-stone-300 hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-60"
              >
                キャンセル
              </button>
              <button
                type="button"
                disabled={savingTaskIds.includes(deleteTargetTask.id)}
                onClick={() => void confirmDeleteTask()}
                className="min-h-11 rounded-2xl bg-red-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {savingTaskIds.includes(deleteTargetTask.id) ? '削除中...' : '削除する'}
              </button>
            </div>
          </section>
        </div>
      ) : null}
    </div>
  )
}
