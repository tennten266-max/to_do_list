import OpenAI from 'openai'

const GROQ_BASE_URL = 'https://api.groq.com/openai/v1'
const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-120b'
export const GROQ_TIMEOUT_MS = 20_000

// openai/gpt-oss-120b is a reasoning model whose internal reasoning tokens count
// toward max_tokens. Pair reasoning_effort: 'low' with sufficient headroom so
// JSON responses are never truncated mid-output (which causes HTTP 400 json_validate_failed).
export const GROQ_MAX_TOKENS = {
  analyzeTask: 1024,
  summarizeTask: 768,
  decomposeInitial: 1800,
  decomposeReview: 1024,
  decomposeRegenerate: 1800,
  redecomposeSubtask: 1800,
  decomposeLegacy: 1800,
} as const

export function getGroqModel(): string {
  const configured = process.env.GROQ_MODEL?.trim()
  return configured || DEFAULT_GROQ_MODEL
}

export function getGroqReasoningOptions(model = getGroqModel()): { reasoning_effort?: 'low' } {
  if (/gpt-oss/i.test(model)) {
    return { reasoning_effort: 'low' }
  }
  return {}
}

export function createGroqClient(): OpenAI | null {
  const apiKey = process.env.GROQ_API_KEY?.trim()
  if (!apiKey) return null

  return new OpenAI({
    apiKey,
    baseURL: GROQ_BASE_URL,
    maxRetries: 0,
    timeout: GROQ_TIMEOUT_MS,
  })
}
