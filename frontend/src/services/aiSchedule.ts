/**
 * Gemini API를 브라우저에서 직접 호출하여 매직 바·짜조 플래너 기능을 제공.
 * (기존 백엔드 AiChatController/GeminiChatAdapter의 책임을 클라이언트로 이관)
 *
 * 외부에서 쓰는 함수는 다음 3개:
 * - parseScheduleCommand: 한 줄 자연어 → ParsedSchedule (title/date/start/end/priority)
 * - editScheduleCommand: 자연어 + 기존 일정 → operations[] (add/update/delete)
 * - plannerSchedule: 사용자 목표 + 가용 슬롯 → plans[] (배치된 블록들) + summary
 */

import { format } from 'date-fns'
import { generateContent, parseJsonLoose, GeminiError } from '@/utils/geminiClient'
import { placePlans, PlannerSlot, PlanWithDuration } from '@/utils/plannerPlacement'
import { timeToMinutes, minutesToTime } from '@/utils/scheduleUtils'

export interface ParsedSchedule {
  title: string
  description?: string
  date: string
  startTime?: string
  endTime?: string
  priority: string
}

export interface ScheduleItemForEdit {
  order?: number
  id: string
  title: string
  date?: string
  startTime?: string
  endTime?: string
}

export interface EditUpdatePayload {
  title?: string
  date?: string
  startTime?: string
  endTime?: string
  description?: string
  status?: string
  priority?: string
}

export interface EditAddPayload {
  title?: string
  date?: string
  startTime?: string
  endTime?: string
  durationMinutes?: number
  description?: string
}

export interface EditOperation {
  type: 'add' | 'update' | 'delete'
  scheduleId?: string
  updatePayload?: EditUpdatePayload
  addPayload?: EditAddPayload
}

export interface EditScheduleResult {
  operations: EditOperation[]
  message?: string
}

export interface PlannerRequest {
  userText: string
  currentTime: string
  date: string
  availableSlots: PlannerSlot[]
  blockMaxMinutes?: number
  breakMinutesDefault?: number
}

export interface PlannerResult {
  plans: Array<{ title: string; start: string; end: string; note?: string }>
  summary?: string
}

const PARSE_FUNCTION_NAME = 'add_schedule'
const EDIT_FUNCTION_NAME = 'apply_schedule_edits'

const PLANNER_CATEGORIES = ['study', 'workout', 'work', 'rest', 'default'] as const

function pad2(s: string): string {
  return s.length === 1 ? `0${s}` : s
}

function normalizeStartTime(raw: string): string {
  let norm = raw.includes(':') ? raw : `${raw}:00`
  if (norm.length === 4) norm = `0${norm}`
  if (norm.length < 5) norm = `${norm}:00`.slice(0, 5)
  const [hh = '0', mm = '0'] = norm.split(':')
  return `${pad2(hh)}:${pad2(mm)}`.slice(0, 5)
}

function addMinutes(time: string, minutes: number): string {
  return minutesToTime(timeToMinutes(time) + minutes)
}

/**
 * 매직 바 한 줄 → ScheduleData 추출.
 * Gemini Function Calling(add_schedule)으로 title/date/start_time/duration_minutes 추출.
 */
export async function parseScheduleCommand(command: string, apiKey: string): Promise<ParsedSchedule> {
  const today = format(new Date(), 'yyyy-MM-dd')
  const prompt = `오늘 날짜는 ${today} 입니다. 사용자가 아래 한 줄로 일정 추가를 요청했습니다. add_schedule 함수를 호출하여 제목, 날짜(YYYY-MM-DD), 시작시간(HH:mm), 소요시간(분)을 추출하세요.
시간은 24시간 형식으로 넣으세요. (오후 3시 → 15:00)
사용자 입력: ${command}`

  const addScheduleParams = {
    type: 'object',
    properties: {
      title: { type: 'string', description: '일정 제목 (예: 팀 프로젝트 회의)' },
      date: {
        type: 'string',
        description: `날짜 YYYY-MM-DD 형식. 오늘=${today}, 내일/모레 등은 이 날짜 기준으로 계산`,
      },
      start_time: { type: 'string', description: '시작 시간 HH:mm 24시간 형식 (예: 15:00)' },
      duration_minutes: { type: 'integer', description: '소요 시간(분). 2시간이면 120, 30분이면 30' },
    },
    required: ['title', 'date', 'start_time', 'duration_minutes'],
  }

  const result = await generateContent({
    apiKey,
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    tools: [
      {
        functionDeclarations: [
          {
            name: PARSE_FUNCTION_NAME,
            description: '캘린더에 일정을 추가합니다. 사용자의 자연어에서 제목, 날짜, 시작시간, 소요시간(분)을 추출합니다.',
            parameters: addScheduleParams,
          },
        ],
      },
    ],
    toolConfig: {
      functionCallingConfig: {
        mode: 'ANY',
        allowedFunctionNames: [PARSE_FUNCTION_NAME],
      },
    },
    generationConfig: { temperature: 0.1, maxOutputTokens: 256 },
  })

  const call = result.functionCall
  if (!call || call.name !== PARSE_FUNCTION_NAME) {
    throw new GeminiError('일정 추가 형식을 인식하지 못했어요. 예: 내일 오후 3시부터 2시간 동안 팀 회의')
  }
  const args = call.args as { title?: string; date?: string; start_time?: string; duration_minutes?: number | string }
  const title = (args.title ?? '').toString().trim()
  const date = (args.date ?? '').toString().trim()
  const startRaw = (args.start_time ?? '').toString().trim()
  const durationRaw = args.duration_minutes
  if (!title || !date || !startRaw) {
    throw new GeminiError('제목, 날짜, 시작 시간을 모두 포함해 주세요.')
  }
  let duration = typeof durationRaw === 'number' ? durationRaw : Number(durationRaw)
  if (!Number.isFinite(duration) || duration <= 0) duration = 60

  const startTime = normalizeStartTime(startRaw)
  const endTime = addMinutes(startTime, duration)

  return {
    title,
    description: '한 줄 명령으로 추가한 일정',
    date,
    startTime,
    endTime,
    priority: 'medium',
  }
}

interface RawEditItem {
  op?: string
  operation?: string
  schedule_id?: string
  title?: string
  date?: string
  start_time?: string
  end_time?: string
  duration_minutes?: number | string
}

/**
 * 자연어 + 기존 일정 목록 → 연산(add/update/delete) 목록.
 * Gemini Function Calling(apply_schedule_edits)을 사용.
 */
export async function editScheduleCommand(
  command: string,
  todos: ScheduleItemForEdit[],
  apiKey: string,
): Promise<EditScheduleResult> {
  const today = format(new Date(), 'yyyy-MM-dd')
  const scheduleList = todos
    .map((t) => `  #${t.order ?? ''} id=${t.id} title=${t.title ?? ''} date=${t.date ?? ''} startTime=${t.startTime ?? ''} endTime=${t.endTime ?? ''}`)
    .join('\n')

  const prompt = `오늘 날짜는 ${today} 입니다.
아래는 사용자의 현재 일정 목록입니다. 기존 일정 수정/삭제 시 반드시 이 목록에 있는 id만 사용하세요.
- 사용자가 "첫 번째/두 번째/세 번째"처럼 말하면, 아래 목록의 #번호(순서)를 기준으로 해당 id를 찾아 사용하세요.
일정 목록:
${scheduleList}
사용자 명령: ${command}
위 명령에 따라 apply_schedule_edits 함수를 호출하여 edits 배열을 반환하세요.
- 새 일정을 만드는 요청(예: "5시간 공부, 10분 휴식 반복으로 짜줘", "오늘 9시부터 1시간 회의 추가")이면 operation을 "add"로 하고, title, date, start_time, end_time을 각 블록마다 넣으세요. schedule_id는 넣지 마세요. 여러 블록이면 edits에 add를 여러 개 반환하세요.
- 기존 일정을 바꾸려면 operation "update", 지우려면 "delete"를 쓰고, schedule_id는 위 목록의 id만 사용하세요.
- "N시간으로 줄여줘" / "N시간 늘려줘"처럼 소요시간을 바꾸는 경우: update 시 반드시 해당 일정의 기존 start_time을 그대로 넣고, end_time만 시작+소요시간으로 계산해 넣으세요. (예: 14:00~18:00 일정을 3시간으로 줄여줘 → start_time=14:00, end_time=17:00)
- 시간은 HH:mm 24시간 형식, 날짜는 YYYY-MM-DD입니다.`

  const editItemSchema = {
    type: 'object',
    properties: {
      operation: { type: 'string', description: 'add(새 일정 추가) | update(기존 수정) | delete(기존 삭제)' },
      schedule_id: { type: 'string', description: '기존 일정 id. update/delete일 때만 필수(위 목록의 id). add일 때는 비우거나 넣지 마세요.' },
      start_time: { type: 'string', description: '시작 시간 HH:mm. add일 때 필수, update일 때 선택' },
      end_time: { type: 'string', description: '종료 시간 HH:mm. add일 때 필수, update일 때 선택' },
      duration_minutes: { type: 'integer', description: 'add에서만 사용 가능. end_time을 못 정하면 소요시간(분)으로 넣으세요. 예: 2시간=120' },
      title: { type: 'string', description: '제목. add일 때 필수, update일 때 선택' },
      date: { type: 'string', description: '날짜 YYYY-MM-DD. add일 때 필수, update일 때 선택' },
    },
    required: ['operation'],
  }

  const applyEditsParams = {
    type: 'object',
    properties: {
      edits: {
        type: 'array',
        description: '추가/수정/삭제 연산 목록. 새 일정 여러 개면 add를 여러 개 넣으세요.',
        items: editItemSchema,
      },
    },
    required: ['edits'],
  }

  const result = await generateContent({
    apiKey,
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    tools: [
      {
        functionDeclarations: [
          {
            name: EDIT_FUNCTION_NAME,
            description: '캘린더에 새 일정을 추가하거나, 기존 일정을 수정/삭제합니다. 새로 만드는 블록은 add, 기존 id를 바꾸는 것은 update/delete로 반환하세요.',
            parameters: applyEditsParams,
          },
        ],
      },
    ],
    toolConfig: { functionCallingConfig: { mode: 'ANY', allowedFunctionNames: [EDIT_FUNCTION_NAME] } },
    generationConfig: { temperature: 0.1, maxOutputTokens: 2048 },
  })

  const call = result.functionCall
  if (!call || call.name !== EDIT_FUNCTION_NAME) {
    return { operations: [], message: '일정 내용을 이해하지 못했어요. 날짜·시간·제목을 명확히 적어주세요. (예: 내일 오후 3시 2시간 회의)' }
  }

  const editsRaw = (call.args as { edits?: RawEditItem[] }).edits ?? []
  const operations: EditOperation[] = []
  for (const edit of editsRaw) {
    const opSource = (edit.op ?? edit.operation ?? 'update').toString().trim().toLowerCase()
    if (opSource === 'add') {
      const title = (edit.title ?? '').toString().trim()
      const date = (edit.date ?? '').toString().trim()
      const startTimeRaw = (edit.start_time ?? '').toString().trim()
      let endTimeRaw = (edit.end_time ?? '').toString().trim()
      const duration = typeof edit.duration_minutes === 'number'
        ? edit.duration_minutes
        : edit.duration_minutes != null
          ? Number(edit.duration_minutes)
          : NaN
      if (!endTimeRaw && startTimeRaw && Number.isFinite(duration) && duration > 0) {
        try {
          endTimeRaw = addMinutes(normalizeStartTime(startTimeRaw), duration)
        } catch {
          /* ignore */
        }
      }
      if (!title || !date) continue
      operations.push({
        type: 'add',
        addPayload: {
          title,
          date,
          startTime: startTimeRaw || undefined,
          endTime: endTimeRaw || undefined,
          durationMinutes: Number.isFinite(duration) ? duration : undefined,
        },
      })
      continue
    }

    const scheduleId = (edit.schedule_id ?? '').toString().trim()
    if (!scheduleId) continue
    if (opSource === 'delete') {
      operations.push({ type: 'delete', scheduleId })
      continue
    }
    // update
    const updatePayload: EditUpdatePayload = {
      title: edit.title != null ? edit.title.toString().trim() : undefined,
      date: edit.date != null ? edit.date.toString().trim() : undefined,
      startTime: edit.start_time != null ? edit.start_time.toString().trim() : undefined,
      endTime: edit.end_time != null ? edit.end_time.toString().trim() : undefined,
    }
    operations.push({ type: 'update', scheduleId, updatePayload })
  }

  const message = operations.length === 0
    ? '일정 내용을 이해하지 못했어요. 날짜·시간·제목을 명확히 적어주세요. (예: 내일 오후 3시 2시간 회의)'
    : undefined
  return { operations, message }
}

interface CategoryPlansResult {
  category: string
  summary?: string
  plans: PlanWithDuration[]
}

interface RawPlan {
  title?: string
  durationMinutes?: number
  breakMinutesAfter?: number
  note?: string
  category?: string
}

interface RawCategoryPlans {
  category?: string
  summary?: string
  plans?: RawPlan[]
}

const PLANNER_SYSTEM_PROMPT = `너는 플래너 비서 '짜조'야. 사용자 입력을 분석해서 아래 JSON만 출력해. 다른 설명 없이 JSON 객체 하나만 출력해.
{
  "category": "study|workout|work|rest|default",
  "summary": "오늘 반드시 할 핵심 2~3가지를 한 줄로 요약한 문장 (선택)",
  "plans": [
    { "title": "제목", "durationMinutes": 숫자, "breakMinutesAfter": 숫자(선택, 블록 뒤 휴식 분), "note": "세부 목표 한 줄(선택)" }
  ]
}
- category: study(공부/스터디), workout(운동/헬스), work(업무/코딩/회의), rest(휴식/독서), default(기타)
- plans: 해야 할 일정만. 쉬는시간·식사시간은 넣지 마. durationMinutes는 분 단위.
- breakMinutesAfter: 생략 시 0. 고집중 블록 뒤에는 10~15분 권장.
- note: 해당 블록의 구체적 목표(예: "알고리즘 3문제", "PR 1개")를 짧게.
- 사용자가 "공부 90, 장보기 20"처럼 "제목 숫자" 형태로 입력하면, 숫자를 그대로 durationMinutes(분)로 사용해.
  예: "공부 90, 장보기 20" → plans = [{ "title": "공부", "durationMinutes": 90 }, { "title": "장보기", "durationMinutes": 20 }]
- 사용자가 쉼표 없이 한 문장 안에 여러 일을 말할 수도 있어.
  예: "알고리즘 1시간 하고 그다음에 백엔드 1시간 할 거야"
  → 최소 2개의 plan을 만들어야 해:
    [
      { "title": "알고리즘", "durationMinutes": 60 },
      { "title": "백엔드", "durationMinutes": 60 }
    ]
  예: "알고리즘 문제 3시간 정도 하고 그다음에 백엔드 작업 3시간 할 거야"
  → [
      { "title": "알고리즘 문제", "durationMinutes": 180 },
      { "title": "백엔드 작업", "durationMinutes": 180 }
    ]
- 문장 안에서 각 일(공부/과제/알고리즘/백엔드 작업 등)에 붙은 "N시간", "N시간 정도", "N시간 반", "N분" 표현을 찾아서,
  해당 일의 durationMinutes를 분 단위 숫자로 계산해. 시간 표현이 여러 개면 그 개수만큼 plan을 만드는 것을 우선적으로 시도해.
- 숫자 뒤에 "분", "시간" 등이 붙으면 적절히 분 단위로 변환해.`

async function detectCategoryAndPlans(userText: string, apiKey: string): Promise<CategoryPlansResult> {
  const result = await generateContent({
    apiKey,
    contents: [{ role: 'user', parts: [{ text: `${PLANNER_SYSTEM_PROMPT}\n\n${userText}` }] }],
    generationConfig: {
      temperature: 0.2,
      maxOutputTokens: 1024,
      responseMimeType: 'application/json',
    },
  })

  let raw: RawCategoryPlans
  try {
    raw = parseJsonLoose<RawCategoryPlans>(result.text)
  } catch {
    raw = {}
  }

  let category = (raw.category ?? 'default').toString().trim().toLowerCase()
  if (!PLANNER_CATEGORIES.includes(category as typeof PLANNER_CATEGORIES[number])) category = 'default'

  const summary = raw.summary && raw.summary.trim().length > 0 ? raw.summary.trim() : undefined

  const plans: PlanWithDuration[] = []
  const rawPlans = Array.isArray(raw.plans) ? raw.plans : []
  for (const node of rawPlans) {
    const title = node?.title != null ? String(node.title).trim() : ''
    if (!title) continue
    let dur = typeof node.durationMinutes === 'number' ? node.durationMinutes : 60
    dur = Math.max(10, Math.min(dur, 240))
    const breakAfter = typeof node.breakMinutesAfter === 'number'
      ? Math.min(Math.max(node.breakMinutesAfter, 0), 30)
      : undefined
    const note = node.note && String(node.note).trim().length > 0 ? String(node.note).trim() : undefined
    let planCategory: string | undefined
    if (node.category) {
      const c = String(node.category).trim().toLowerCase()
      if (c === 'coding') planCategory = 'work'
      else if (PLANNER_CATEGORIES.includes(c as typeof PLANNER_CATEGORIES[number]) && c !== 'mixed') planCategory = c
    }
    plans.push({ title, durationMinutes: dur, breakMinutesAfter: breakAfter, note, category: planCategory })
  }

  // fallback: plans 비었으면 60분 기본 블록 한 개
  if (plans.length === 0) {
    const fallback = (userText ?? '').trim().slice(0, 20) || '집중 작업'
    plans.push({ title: fallback, durationMinutes: 60, category })
  }

  // 자연어 안의 시간 표현 개수가 plans 수보다 많으면 마지막 plan 복제하여 보충
  const timeMatches = userText ? userText.match(/\d+\s*(시간|분)/g) ?? [] : []
  if (timeMatches.length > plans.length && plans.length > 0) {
    const base = plans[plans.length - 1]
    while (plans.length < timeMatches.length) {
      plans.push({ ...base })
    }
  }

  return { category, summary, plans }
}

/** 짜조 플래너: 자연어 입력 + 가용 슬롯 → 배치된 plans + summary. */
export async function plannerSchedule(request: PlannerRequest, apiKey: string): Promise<PlannerResult> {
  const { userText, currentTime, date, availableSlots, blockMaxMinutes, breakMinutesDefault } = request

  let currentTimeMinutes = 0
  try {
    const today = format(new Date(), 'yyyy-MM-dd')
    if (date && date === today && currentTime) {
      currentTimeMinutes = timeToMinutes(currentTime)
    }
  } catch {
    currentTimeMinutes = 0
  }

  const detected = await detectCategoryAndPlans(userText, apiKey)
  const placed = placePlans(
    detected.category,
    detected.plans,
    availableSlots,
    currentTimeMinutes,
    blockMaxMinutes,
    breakMinutesDefault,
  )
  return {
    plans: placed.map((p) => ({
      title: p.title,
      start: p.start,
      end: p.end,
      note: p.note ?? undefined,
    })),
    summary: detected.summary,
  }
}
