import { format, addDays, subDays } from 'date-fns'
import { useApiKeyStore } from '@/stores/apiKeyStore'
import { useSettingsStore } from '@/stores/settingsStore'
import { useCalendarStore } from '@/stores/calendarStore'
import { createSchedule, updateSchedule, deleteSchedule } from '@/services/scheduleService'
import {
  parseScheduleCommand,
  editScheduleCommand,
  plannerSchedule,
  type ParsedSchedule,
  type ScheduleItemForEdit,
} from '@/services/aiSchedule'
import {
  suggestSchedulePlacement,
  timeToMinutes,
  minutesToTime,
  getAvailableSlotsForDay,
  excludeMealBlocksFromSlots,
} from '@/utils/scheduleUtils'
import { GeminiError } from '@/utils/geminiClient'
import type { Todo } from '@/types/calendar'

/** 타임라인 필터와 맞추기 위해 날짜를 yyyy-MM-dd, 시간을 HH:mm으로 정규화 */
function normalizeDateStr(s: string | undefined): string {
  if (!s || typeof s !== 'string') return format(new Date(), 'yyyy-MM-dd')
  const parts = s.trim().split(/[-/]/).map((p) => p.padStart(2, '0'))
  if (parts.length >= 3) return `${parts[0]}-${parts[1]}-${parts[2]}`
  return s
}
function normalizeTimeStr(s: string | undefined): string {
  if (!s || typeof s !== 'string') return '09:00'
  const parts = s.trim().split(':').map((p) => p.padStart(2, '0'))
  if (parts.length >= 2) return `${parts[0]}:${parts[1]}`
  return s.length === 4 ? `0${s}` : s
}

function geminiErrorMessage(e: unknown, fallback: string): string {
  if (e instanceof GeminiError) return e.message
  if (e instanceof Error) return e.message
  return fallback
}

/**
 * 매직 바: 한 줄 자연어로 일정 파싱 후 localStorage 저장 및 Zustand 반영
 */
export async function parseAndAddSchedule(command: string): Promise<{ success: true; todo: Todo } | { success: false; message: string }> {
  const { apiKey } = useApiKeyStore.getState()

  if (!apiKey?.trim()) {
    return { success: false, message: '설정에서 Gemini API 키를 먼저 입력해주세요.' }
  }

  const trimmed = command.trim()
  if (!trimmed) {
    return { success: false, message: '한 줄로 일정을 입력해주세요.' }
  }

  let schedule: ParsedSchedule
  try {
    schedule = await parseScheduleCommand(trimmed, apiKey)
  } catch (e) {
    return { success: false, message: geminiErrorMessage(e, '일정을 이해하지 못했어요.') }
  }

  const { addTodo } = useCalendarStore.getState()
  const saved = await createSchedule({
    title: schedule.title,
    description: schedule.description ?? '',
    date: schedule.date,
    startTime: schedule.startTime ?? undefined,
    endTime: schedule.endTime ?? undefined,
    status: 'pending',
    priority: (schedule.priority as 'low' | 'medium' | 'high') || 'medium',
    createdBy: 'ai',
  })
  addTodo(saved)
  return { success: true, todo: saved }
}

const CONTEXT_DAYS = 7
const MAX_TODOS_CONTEXT = 50

/** 수정/삭제 의도 키워드 - 이 중 하나라도 있으면 edit AI 호출만 사용 */
const EDIT_DELETE_KEYWORDS = /삭제|취소|수정|늘려|줄여|바꿔|변경|지워|취소해|삭제해|수정해|바꿔줘|변경해/

/** 순수 일정 추가 의도 여부 */
function isPureAddIntent(command: string): boolean {
  const trimmed = command.trim()
  if (!trimmed || trimmed.length > 150) return false
  if (EDIT_DELETE_KEYWORDS.test(trimmed)) return false
  if (/,.{2,}|그리고|또\s|및\s/.test(trimmed)) return false
  return true
}

/** 짜조 플래너 의도 */
const JJAJO_PLANNER_KEYWORDS = /짜줘|짜조|플랜|계획|시간\s*공부|시간\s*할|일정\s*잡|오늘\s*할|공부\s*해|해줘/

function isJjajoPlannerIntent(command: string): boolean {
  return JJAJO_PLANNER_KEYWORDS.test(command.trim()) || /\d+\s*시간/.test(command.trim())
}

function wrapCommaListForPlanner(text: string): string {
  const t = text.trim()
  if (!t.includes(',')) return t
  const parts = t.split(',').map((s) => s.trim()).filter(Boolean)
  if (parts.length < 2) return t
  if (isJjajoPlannerIntent(t)) return t
  return `오늘 할 일을 순서대로 배치해줘: ${t}`
}

export interface JjajoPlannerResult {
  success: true
  plansCount: number
  summary?: string
}
export type SubmitMagicBarResult =
  | { success: true; appliedCount: number }
  | { success: true; plansCount: number; isGhost: true; summary?: string }
  | { success: false; message: string }

export interface SubmitMagicBarOptions {
  editMode?: boolean
  timeRange?: { start: number; end: number }
  blockMaxMinutes?: number
  breakMinutesDefault?: number
}

function filterSlotsByTimeRange(
  slots: Array<{ start: string; end: string }>,
  timeRange: { start: number; end: number },
): Array<{ start: string; end: string }> {
  const rangeStartMin = timeRange.start * 60
  const rangeEndMin = timeRange.end * 60
  const result: Array<{ start: string; end: string }> = []
  for (const slot of slots) {
    const s = timeToMinutes(slot.start)
    const e = timeToMinutes(slot.end)
    const clippedStart = Math.max(s, rangeStartMin)
    const clippedEnd = Math.min(e, rangeEndMin)
    if (clippedEnd > clippedStart) {
      result.push({ start: minutesToTime(clippedStart), end: minutesToTime(clippedEnd) })
    }
  }
  return result
}

/** 짜조 플래너: 가용 시간대 내에서 일정 제안 → ghostPlans로 설정. */
export async function requestJjajoPlanner(
  command: string,
  options?: { timeRange?: { start: number; end: number }; blockMaxMinutes?: number; breakMinutesDefault?: number },
): Promise<JjajoPlannerResult | { success: false; message: string }> {
  const { apiKey } = useApiKeyStore.getState()
  if (!apiKey?.trim()) {
    return { success: false, message: '설정에서 Gemini API 키를 먼저 입력해주세요.' }
  }

  const { selectedDate, todos, setGhostPlans, setSelectedDate, setCurrentMonth } = useCalendarStore.getState()
  const { settings } = useSettingsStore.getState()
  const now = new Date()
  const text = command.trim()
  let offsetDays: number | null = null
  if (text.includes('모레')) offsetDays = 2
  else if (text.includes('내일')) offsetDays = 1
  else if (text.includes('오늘')) offsetDays = 0
  else {
    const match = text.match(/(\d+)\s*일\s*(뒤|후)/)
    if (match) {
      const n = Number(match[1])
      if (!Number.isNaN(n)) offsetDays = n
    }
  }

  const baseDate = now
  const targetDate = offsetDays != null ? addDays(baseDate, offsetDays) : selectedDate
  const dateStr = format(targetDate, 'yyyy-MM-dd')
  const isToday = format(now, 'yyyy-MM-dd') === dateStr
  const currentTimeMinutes = isToday ? now.getHours() * 60 + now.getMinutes() : 0
  const rawSlots = getAvailableSlotsForDay(
    dateStr,
    todos,
    isToday ? currentTimeMinutes : 0,
    settings.timeSlotPreferences,
  )
  let availableSlots = excludeMealBlocksFromSlots(rawSlots)
  if (options?.timeRange) availableSlots = filterSlotsByTimeRange(availableSlots, options.timeRange)
  const currentTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`

  if (availableSlots.length === 0) {
    return { success: false, message: '가용 시간대가 없어요. 오늘 일정을 비워두거나 다른 날을 선택해 주세요.' }
  }

  try {
    const result = await plannerSchedule(
      {
        userText: text,
        currentTime,
        date: dateStr,
        availableSlots: availableSlots.map((s) => ({ start: s.start, end: s.end })),
        blockMaxMinutes: options?.blockMaxMinutes,
        breakMinutesDefault: options?.breakMinutesDefault,
      },
      apiKey,
    )

    const plans = result.plans
    if (plans.length === 0) {
      return { success: false, message: '생성된 일정이 없어요. 목표를 조금 더 구체적으로 적어 주세요.' }
    }

    const ghostTodos: Todo[] = plans.map((p, i) => ({
      id: `ghost-${Date.now()}-${i}`,
      title: p.title,
      description: p.note ?? undefined,
      date: dateStr,
      startTime: p.start,
      endTime: p.end,
      status: 'pending' as const,
      priority: 'medium' as const,
      createdBy: 'ai' as const,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      isGhost: true,
    }))

    if (offsetDays != null) {
      setSelectedDate(targetDate)
      setCurrentMonth(new Date(targetDate.getFullYear(), targetDate.getMonth(), 1))
    }

    setGhostPlans(ghostTodos)
    return { success: true, plansCount: ghostTodos.length, summary: result.summary ?? undefined }
  } catch (e) {
    return { success: false, message: geminiErrorMessage(e, '일정을 생성하지 못했어요.') }
  }
}

/** 매직 바 통합 제출: 짜조 모드(editMode)면 플래너 호출 → 고스트 표시, 아니면 기존 parse/edit */
export async function submitMagicBarCommand(
  command: string,
  options?: SubmitMagicBarOptions,
): Promise<SubmitMagicBarResult> {
  const trimmed = command.trim()
  if (!trimmed) return { success: false, message: '한 줄로 입력해 주세요.' }

  if (options?.editMode) {
    const plannerText = wrapCommaListForPlanner(trimmed)
    const result = await requestJjajoPlanner(plannerText, {
      timeRange: options.timeRange,
      blockMaxMinutes: options.blockMaxMinutes,
      breakMinutesDefault: options.breakMinutesDefault,
    })
    if (result.success) {
      return {
        success: true,
        plansCount: result.plansCount,
        isGhost: true,
        ...(result.summary != null && { summary: result.summary }),
      }
    }
    return { success: false, message: result.message }
  }

  if (isPureAddIntent(trimmed)) {
    const parseResult = await parseAndAddSchedule(trimmed)
    if (parseResult.success) {
      return { success: true, appliedCount: 1 }
    }
  }
  return editScheduleByNaturalLanguage(trimmed)
}

/** 대화형 일정 수정: 자연어 명령 → 연산 목록 → 스토어와 localStorage 반영 */
export async function editScheduleByNaturalLanguage(
  command: string,
): Promise<{ success: true; appliedCount: number } | { success: false; message: string }> {
  const { apiKey } = useApiKeyStore.getState()
  if (!apiKey?.trim()) return { success: false, message: '설정에서 Gemini API 키를 먼저 입력해주세요.' }

  const trimmed = command.trim()
  if (!trimmed) return { success: false, message: '수정 명령을 입력해주세요.' }

  const { todos, selectedDate, deleteTodo, updateTodo } = useCalendarStore.getState()
  const fromDate = subDays(selectedDate, CONTEXT_DAYS)
  const toDate = addDays(selectedDate, CONTEXT_DAYS)

  const inRange = todos.filter((t) => {
    if (!t.date) return false
    return t.date >= format(fromDate, 'yyyy-MM-dd') && t.date <= format(toDate, 'yyyy-MM-dd')
  })

  const sorted = [...inRange].sort((a, b) => {
    const d = (a.date || '').localeCompare(b.date || '')
    if (d !== 0) return d
    return (a.startTime || '').localeCompare(b.startTime || '')
  })

  const contextTodos: ScheduleItemForEdit[] = sorted.slice(0, MAX_TODOS_CONTEXT).map((t, idx) => ({
    order: idx + 1,
    id: t.id,
    title: t.title,
    date: t.date,
    startTime: t.startTime ?? undefined,
    endTime: t.endTime ?? undefined,
  }))

  let result
  try {
    result = await editScheduleCommand(trimmed, contextTodos, apiKey)
  } catch (e) {
    return { success: false, message: geminiErrorMessage(e, '명령을 이해하지 못했어요.') }
  }

  const operations = result.operations
  if (operations.length === 0) {
    return { success: false, message: result.message ?? '일정 내용을 이해하지 못했어요.' }
  }

  const adds = operations.filter((o) => o.type === 'add')
  const deletes = operations.filter((o) => o.type === 'delete')
  const updates = operations.filter((o) => o.type === 'update')

  let appliedDeletes = 0
  let appliedUpdates = 0
  let appliedAdds = 0

  for (const op of deletes) {
    const id = op.scheduleId
    if (!id) continue
    deleteTodo(id)
    appliedDeletes += 1
    try {
      await deleteSchedule(id)
    } catch {
      /* zustand already updated */
    }
  }

  for (const op of updates) {
    const id = op.scheduleId
    const payload = op.updatePayload
    if (!id) continue
    const updatesOnly: Partial<Todo> = {}
    if (payload?.title != null && payload.title !== '') updatesOnly.title = payload.title
    if (payload?.date != null && payload.date !== '') updatesOnly.date = normalizeDateStr(payload.date)
    if (payload?.startTime != null && payload.startTime !== '') updatesOnly.startTime = normalizeTimeStr(payload.startTime)
    if (payload?.endTime != null && payload.endTime !== '') updatesOnly.endTime = normalizeTimeStr(payload.endTime)
    if (payload?.description != null && payload.description !== '') updatesOnly.description = payload.description
    if (payload?.status != null && payload.status !== '') updatesOnly.status = payload.status as Todo['status']
    if (payload?.priority != null && payload.priority !== '') updatesOnly.priority = payload.priority as Todo['priority']
    if (Object.keys(updatesOnly).length === 0) continue
    updateTodo(id, updatesOnly)
    appliedUpdates += 1
    try {
      await updateSchedule(id, updatesOnly)
    } catch {
      /* ignore */
    }
  }

  const dateNorm = (p: typeof adds[0]['addPayload']) => normalizeDateStr(p?.date)
  const startNorm = (p: typeof adds[0]['addPayload']) => normalizeTimeStr(p?.startTime)
  const endNorm = (p: typeof adds[0]['addPayload']) => normalizeTimeStr(p?.endTime)

  const addedTodos: Todo[] = []
  for (const op of adds) {
    const payload = op.addPayload
    if (!payload?.title) continue
    const date = payload?.date ? dateNorm(payload) : format(selectedDate, 'yyyy-MM-dd')

    let startTime = payload?.startTime ? startNorm(payload) : undefined
    let endTime = payload?.endTime ? endNorm(payload) : undefined

    if (!startTime || !endTime) {
      const { settings } = useSettingsStore.getState()
      const existingForSuggest = useCalendarStore.getState().todos
      const DEFAULT_DURATION_MINUTES = 60

      const durationMinutes = (() => {
        if (startTime && endTime) return Math.max(10, timeToMinutes(endTime) - timeToMinutes(startTime))
        if (payload?.durationMinutes != null && payload.durationMinutes > 0) return Math.min(480, payload.durationMinutes)
        return DEFAULT_DURATION_MINUTES
      })()

      const suggestion = suggestSchedulePlacement(date, durationMinutes, existingForSuggest, settings.timeSlotPreferences, false)
      if (suggestion.suggestion) {
        startTime = suggestion.suggestion.startTime
        endTime = suggestion.suggestion.endTime
      } else if (startTime && !endTime) {
        endTime = minutesToTime(timeToMinutes(startTime) + durationMinutes)
      } else if (!startTime && endTime) {
        startTime = minutesToTime(Math.max(0, timeToMinutes(endTime) - durationMinutes))
      } else {
        startTime = '09:00'
        endTime = '10:00'
      }
    }

    if (!startTime || !endTime) continue
    try {
      const saved = await createSchedule({
        title: payload.title,
        description: payload.description ?? '',
        date,
        startTime,
        endTime,
        status: 'pending',
        priority: 'medium',
        createdBy: 'ai',
      })
      addedTodos.push({ ...saved, date: normalizeDateStr(saved.date), startTime: saved.startTime ? normalizeTimeStr(saved.startTime) : startTime, endTime: saved.endTime ? normalizeTimeStr(saved.endTime) : endTime })
      appliedAdds += 1
    } catch {
      /* localStorage 저장 실패 시 zustand에라도 들어가도록 fallback */
      addedTodos.push({
        id: `magic-add-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        title: payload.title,
        description: payload.description,
        date,
        startTime,
        endTime,
        status: 'pending',
        priority: 'medium',
        createdBy: 'ai',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      })
      appliedAdds += 1
    }
  }
  if (addedTodos.length > 0) {
    useCalendarStore.getState().addTodos(addedTodos)
  }

  const appliedCount = appliedAdds + appliedDeletes + appliedUpdates
  return { success: true, appliedCount }
}
