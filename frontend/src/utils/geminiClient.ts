/**
 * 브라우저 → Gemini REST API 직접 호출 유틸.
 * 모든 AI 기능(매직바 파싱·수정, 짜조 플래너, 시간표 OCR, 키 검증)은 이 모듈을 통해 BYOK 키로 직접 Google에 요청한다.
 * 서버를 거치지 않으므로 키는 사용자 로컬(브라우저)에만 존재.
 */

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta'
const DEFAULT_MODEL = 'gemini-2.0-flash'

export class GeminiError extends Error {
  constructor(message: string, public status?: number, public raw?: unknown) {
    super(message)
    this.name = 'GeminiError'
  }
}

export interface GeminiPart {
  text?: string
  inlineData?: { mimeType: string; data: string }
  functionCall?: { name: string; args: Record<string, unknown> }
}

export interface GeminiContent {
  role?: 'user' | 'model'
  parts: GeminiPart[]
}

export interface GenerateConfig {
  temperature?: number
  maxOutputTokens?: number
  responseMimeType?: 'application/json' | 'text/plain'
}

export interface FunctionDeclaration {
  name: string
  description?: string
  parameters: Record<string, unknown>
}

export interface GenerateOptions {
  apiKey: string
  model?: string
  contents: GeminiContent[]
  generationConfig?: GenerateConfig
  tools?: Array<{ functionDeclarations?: FunctionDeclaration[] }>
  toolConfig?: {
    functionCallingConfig?: {
      mode?: 'AUTO' | 'ANY' | 'NONE'
      allowedFunctionNames?: string[]
    }
  }
  timeoutMs?: number
}

export interface GenerateResult {
  text: string
  functionCall: { name: string; args: Record<string, unknown> } | null
  raw: unknown
}

interface RawCandidate {
  content?: { parts?: GeminiPart[] }
}

interface RawResponse {
  candidates?: RawCandidate[]
  promptFeedback?: unknown
  error?: { message?: string; status?: string }
}

function buildUrl(model: string, apiKey: string): string {
  return `${GEMINI_BASE}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), ms)
  try {
    return await promise
  } finally {
    clearTimeout(timer)
  }
}

/** Gemini generateContent 호출. text와 functionCall(있다면)를 추출해 반환. */
export async function generateContent(options: GenerateOptions): Promise<GenerateResult> {
  const {
    apiKey,
    model = DEFAULT_MODEL,
    contents,
    generationConfig,
    tools,
    toolConfig,
    timeoutMs = 45_000,
  } = options

  if (!apiKey || !apiKey.trim()) {
    throw new GeminiError('Gemini API 키가 설정되지 않았어요.', 401)
  }

  const body: Record<string, unknown> = { contents }
  if (generationConfig) body.generationConfig = generationConfig
  if (tools) body.tools = tools
  if (toolConfig) body.toolConfig = toolConfig

  let response: Response
  try {
    response = await withTimeout(
      fetch(buildUrl(model, apiKey), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
      timeoutMs,
    )
  } catch (e) {
    const message = e instanceof Error ? e.message : 'Gemini 호출 실패'
    throw new GeminiError(message.includes('aborted') ? 'Gemini 응답 시간이 초과됐어요.' : `네트워크 오류: ${message}`)
  }

  const text = await response.text()
  let parsed: RawResponse | null = null
  try {
    parsed = text ? (JSON.parse(text) as RawResponse) : null
  } catch {
    parsed = null
  }

  if (!response.ok) {
    const apiMessage = parsed?.error?.message
    let friendly: string
    if (response.status === 400) friendly = apiMessage ?? 'Gemini 요청이 잘못됐어요.'
    else if (response.status === 401 || response.status === 403) friendly = 'API 키가 유효하지 않거나 권한이 없어요.'
    else if (response.status === 429) friendly = 'Gemini API 호출 한도를 초과했어요. 잠시 후 다시 시도해 주세요.'
    else friendly = apiMessage ?? `Gemini 호출 실패 (${response.status})`
    throw new GeminiError(friendly, response.status, parsed ?? text)
  }

  const candidates = parsed?.candidates ?? []
  if (candidates.length === 0) {
    throw new GeminiError('Gemini 응답이 비어 있어요.', 502, parsed)
  }

  const parts = candidates[0]?.content?.parts ?? []
  let combinedText = ''
  let functionCall: GenerateResult['functionCall'] = null
  for (const part of parts) {
    if (typeof part.text === 'string') combinedText += part.text
    if (part.functionCall && !functionCall) {
      functionCall = {
        name: part.functionCall.name,
        args: (part.functionCall.args ?? {}) as Record<string, unknown>,
      }
    }
  }

  return { text: combinedText, functionCall, raw: parsed }
}

/** ```json ... ``` 같은 코드펜스를 벗겨내고 첫 번째 JSON 객체/배열만 파싱. */
export function parseJsonLoose<T = unknown>(text: string): T {
  let body = text.trim()
  if (body.startsWith('```')) {
    const firstNewline = body.indexOf('\n')
    const lastFence = body.lastIndexOf('```')
    if (firstNewline >= 0 && lastFence > firstNewline) {
      body = body.slice(firstNewline + 1, lastFence).trim()
    }
  }
  const firstBrace = Math.min(
    ...['{', '['].map((c) => {
      const i = body.indexOf(c)
      return i < 0 ? Number.MAX_SAFE_INTEGER : i
    }),
  )
  if (firstBrace !== Number.MAX_SAFE_INTEGER) body = body.slice(firstBrace)
  const lastBrace = Math.max(body.lastIndexOf('}'), body.lastIndexOf(']'))
  if (lastBrace >= 0) body = body.slice(0, lastBrace + 1)
  return JSON.parse(body) as T
}

/** File → base64(data URI 헤더 없이 순수 데이터부분만). 시간표 OCR용. */
export async function fileToBase64(file: File): Promise<string> {
  const buf = await file.arrayBuffer()
  const bytes = new Uint8Array(buf)
  let binary = ''
  const chunkSize = 0x8000
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize))
  }
  return btoa(binary)
}

/** API 키 유효성 검사용: GET /models. 200이면 유효 / 4xx면 메시지 매핑. */
export async function validateGeminiApiKey(apiKey: string): Promise<{ valid: boolean; message: string }> {
  if (!apiKey || !apiKey.trim()) {
    return { valid: false, message: 'API 키를 입력해주세요' }
  }
  try {
    const url = `${GEMINI_BASE}/models?key=${encodeURIComponent(apiKey.trim())}`
    const res = await withTimeout(fetch(url), 10_000)
    if (res.ok) {
      const data = (await res.json().catch(() => ({}))) as { models?: unknown[] }
      if (Array.isArray(data.models)) {
        return { valid: true, message: 'Gemini API 연결 성공' }
      }
      return { valid: false, message: 'API 키가 유효하지 않습니다: 예상치 못한 응답 형식' }
    }
    if (res.status === 400) return { valid: false, message: 'API 키가 유효하지 않습니다: 잘못된 API 키 형식입니다' }
    if (res.status === 403) return { valid: false, message: 'API 키가 유효하지 않습니다: 권한이 없거나 유효하지 않습니다' }
    return { valid: false, message: `API 키가 유효하지 않습니다: ${res.status}` }
  } catch (e) {
    const message = e instanceof Error ? e.message : '네트워크 오류'
    return { valid: false, message: `API 키가 유효하지 않습니다: ${message}` }
  }
}
