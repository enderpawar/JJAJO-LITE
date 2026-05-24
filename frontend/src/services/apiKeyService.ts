import type { ApiKeyValidationResponse } from '@/types/api'
import { validateGeminiApiKey } from '@/utils/geminiClient'

/**
 * API 키 유효성 검증 서비스
 * - 정적 배포 환경에서는 브라우저에서 Gemini API(GET /models)를 직접 호출해 키를 검증한다.
 */
export const apiKeyService = {
  async validateApiKey(apiKey: string): Promise<ApiKeyValidationResponse> {
    const result = await validateGeminiApiKey(apiKey)
    return {
      valid: result.valid,
      message: result.message,
      modelInfo: result.valid ? result.message : undefined,
    }
  },
}
