import type { FixedScheduleCandidate } from '@/types/timetable'
import type { Todo } from '@/types/calendar'
import { createSchedule } from '@/services/scheduleService'
import { generateContent, parseJsonLoose, fileToBase64 } from '@/utils/geminiClient'

export interface UploadTimetableOptions {
  language?: string
  weekStartDay?: string
}

const TIMETABLE_PROMPT_BASE = `이 이미지는 사람의 주간/일정 시간표입니다.
다양한 형식(그리드형, 리스트형, 캘린더 앱 캡처)이 올 수 있습니다.

각 수업/활동 블록에 대해 다음 필드를 가진 JSON 배열을 만들어 주세요:
- title: 문자열, 과목/활동 이름
- dayOfWeek: 문자열, MON,TUE,WED,THU,FRI,SAT,SUN 중 하나
- startTime: 문자열, 24시간 HH:mm 형식 (예: "09:00")
- endTime: 문자열, 24시간 HH:mm 형식 (예: "10:15")
- location: 문자열 또는 빈 문자열 (강의실/장소)
- notes: 문자열 또는 빈 문자열 (선택 메모)
- source: 문자열 (예: "EVERYTIME","SCHOOL_PORTAL","ETC")

규칙:
- 요일이 한글(월~일), 영어(Mon~Sun), 한 글자(M,T,W,Th,F 등)로 쓰여 있어도 MON~SUN으로 정규화하세요.
- 시간이 정시/교시 등으로만 표시되면 합리적으로 HH:mm 범위로 추정하세요.
- JSON 외의 설명 텍스트는 절대 포함하지 마세요.
- 결과는 반드시 JSON 배열 하나만 포함해야 합니다.`

/** 시간표 이미지 → Gemini Vision 직접 호출로 고정 일정 후보 추출 */
export async function uploadTimetableImage(
  file: File,
  apiKey: string,
  options: UploadTimetableOptions = {},
): Promise<FixedScheduleCandidate[]> {
  const base64 = await fileToBase64(file)
  const mimeType = file.type && file.type.length > 0 ? file.type : 'image/jpeg'

  let prompt = TIMETABLE_PROMPT_BASE
  if (options.language && options.language.trim().length > 0) {
    prompt += `\n추가 정보: 이 시간표의 주 언어는 ${options.language} 입니다.`
  }
  if (options.weekStartDay && options.weekStartDay.trim().length > 0) {
    prompt += `\n추가 정보: 주는 ${options.weekStartDay} 요일부터 시작합니다.`
  }

  const result = await generateContent({
    apiKey,
    contents: [
      {
        role: 'user',
        parts: [
          { inlineData: { mimeType, data: base64 } },
          { text: prompt },
        ],
      },
    ],
    generationConfig: { temperature: 0.1, maxOutputTokens: 1024 },
    timeoutMs: 60_000,
  })

  if (!result.text || result.text.trim().length === 0) return []
  try {
    const list = parseJsonLoose<FixedScheduleCandidate[]>(result.text)
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

export interface FixedScheduleSavePayload {
  startDate: string
  endDate: string
  items: FixedScheduleCandidate[]
}

const DAY_MAP: Record<string, number> = {
  SUN: 0, SUNDAY: 0, '일': 0,
  MON: 1, MONDAY: 1, '월': 1,
  TUE: 2, TUES: 2, TUESDAY: 2, '화': 2,
  WED: 3, WEDNESDAY: 3, '수': 3,
  THU: 4, THUR: 4, THURSDAY: 4, '목': 4,
  FRI: 5, FRIDAY: 5, '금': 5,
  SAT: 6, SATURDAY: 6, '토': 6,
}

function toDayIndex(raw: string | undefined): number | null {
  if (!raw) return null
  const key = raw.trim().toUpperCase()
  return DAY_MAP[key] ?? null
}

function parseLocalDate(s: string): Date | null {
  const [y, m, d] = s.split('-').map((p) => Number(p))
  if (!y || !m || !d) return null
  const date = new Date(y, m - 1, d)
  return Number.isNaN(date.getTime()) ? null : date
}

function formatDate(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/**
 * 파싱된 고정 일정 후보를 시작/종료일 범위 안에서 요일에 맞는 날짜에 생성하여 localStorage에 저장.
 */
export async function saveFixedSchedules(payload: FixedScheduleSavePayload): Promise<Todo[]> {
  const start = parseLocalDate(payload.startDate)
  const end = parseLocalDate(payload.endDate)
  if (!start || !end) throw new Error('startDate와 endDate는 YYYY-MM-DD 형식이어야 합니다.')
  if (end.getTime() < start.getTime()) throw new Error('종료일은 시작일보다 빠를 수 없습니다.')

  const items = Array.isArray(payload.items) ? payload.items : []
  if (items.length === 0) throw new Error('저장할 일정이 없습니다.')

  const created: Todo[] = []
  for (const candidate of items) {
    if (!candidate?.title || !candidate.title.trim()) continue
    const dayIndex = toDayIndex(candidate.dayOfWeek)
    if (dayIndex == null) continue

    const cursor = new Date(start.getFullYear(), start.getMonth(), start.getDate())
    while (cursor.getTime() <= end.getTime()) {
      if (cursor.getDay() === dayIndex) {
        const description =
          candidate.location && candidate.location.trim().length > 0
            ? candidate.location
            : candidate.notes ?? ''
        const saved = await createSchedule({
          title: candidate.title,
          description,
          date: formatDate(cursor),
          startTime: candidate.startTime,
          endTime: candidate.endTime,
          status: 'pending',
          priority: 'medium',
          createdBy: 'user',
        })
        created.push(saved)
      }
      cursor.setDate(cursor.getDate() + 1)
    }
  }
  return created
}
