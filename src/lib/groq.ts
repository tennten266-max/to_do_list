import OpenAI from 'openai'

const GROQ_BASE_URL = 'https://api.groq.com/openai/v1'
const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-120b'
export const GROQ_TIMEOUT_MS = 20_000

export const GROQ_MAX_TOKENS = {
  analyzeTask: 350,
  summarizeTask: 200,
  decomposeInitial: 700,
  decomposeReview: 350,
  decomposeRegenerate: 700,
  redecomposeSubtask: 700,
  decomposeLegacy: 700,
} as const

export function getGroqModel(): string {
  const configured = process.env.GROQ_MODEL?.trim()
  return configured || DEFAULT_GROQ_MODEL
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
