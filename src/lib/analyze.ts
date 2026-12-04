export type TaskAnalysis = {
  needsClarification: boolean
  question?: string
  options?: string[]
}

const MAX_QUESTION_LENGTH = 200
const MAX_OPTION_LENGTH = 100

export function normalizeTaskAnalysis(raw: unknown): TaskAnalysis {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('分析結果の形式が不正です')
  }

  const analysis = raw as Record<string, unknown>
  if (typeof analysis.needsClarification !== 'boolean') {
    throw new Error('質問要否の形式が不正です')
  }

  if (!analysis.needsClarification) {
    return { needsClarification: false }
  }

  const question = typeof analysis.question === 'string'
    ? analysis.question.trim().slice(0, MAX_QUESTION_LENGTH)
    : ''
  const options = Array.isArray(analysis.options)
    ? analysis.options
      .filter((option): option is string => typeof option === 'string')
      .map((option) => option.trim().slice(0, MAX_OPTION_LENGTH))
      .filter(Boolean)
    : []

  const uniqueOptionsWithoutOther = Array.from(
    new Set(options.filter((option) => option !== 'その他')),
  )

  if (!question || uniqueOptionsWithoutOther.length < 4) {
    throw new Error('質問と4つの選択肢が必要です')
  }

  return {
    needsClarification: true,
    question,
    options: [...uniqueOptionsWithoutOther.slice(0, 4), 'その他'],
  }
}
