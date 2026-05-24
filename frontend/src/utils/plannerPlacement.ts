/**
 * 짜조 플래너 배치 알고리즘 (백엔드 PlannerPlacementService 포팅).
 * Gemini가 추출한 plan(제목+소요시간+휴식+메모)을 가용 슬롯에 우선 시간대(preferredSlots) 점수 기반으로 배치한다.
 */

import { minutesToTime, timeToMinutes } from './scheduleUtils'

export interface PlannerSlot {
  start: string
  end: string
}

export type PlannerCategory = 'study' | 'workout' | 'work' | 'rest' | 'default'

export interface RoutineTemplate {
  preferredSlots: string[]
  sessionMaxMinutes: number
  breakMinutesDefault: number
}

export const ROUTINE_TEMPLATES: Record<PlannerCategory, RoutineTemplate> = {
  study: { preferredSlots: ['09:00-12:00', '14:00-17:00'], sessionMaxMinutes: 90, breakMinutesDefault: 15 },
  workout: { preferredSlots: ['06:00-08:00', '18:00-20:00'], sessionMaxMinutes: 60, breakMinutesDefault: 3 },
  work: { preferredSlots: ['09:00-12:00', '14:00-18:00'], sessionMaxMinutes: 120, breakMinutesDefault: 10 },
  rest: { preferredSlots: ['12:00-14:00', '20:00-22:00'], sessionMaxMinutes: 60, breakMinutesDefault: 0 },
  default: { preferredSlots: ['09:00-18:00'], sessionMaxMinutes: 60, breakMinutesDefault: 10 },
}

export function resolveRoutine(category: string | null | undefined): RoutineTemplate {
  if (!category) return ROUTINE_TEMPLATES.default
  let key = category.toLowerCase()
  if (key === 'coding') key = 'work'
  return ROUTINE_TEMPLATES[key as PlannerCategory] ?? ROUTINE_TEMPLATES.default
}

export interface PlanWithDuration {
  title: string
  durationMinutes: number
  breakMinutesAfter?: number | null
  note?: string | null
  category?: string | null
}

export interface PlacedPlan {
  title: string
  start: string
  end: string
  note?: string | null
}

interface MutableSlot {
  start: number
  end: number
}

function parsePreferredRanges(preferred: string[]): Array<[number, number]> {
  const out: Array<[number, number]> = []
  for (const s of preferred) {
    const parts = s.split('-')
    if (parts.length < 2) continue
    const start = timeToMinutes(parts[0].trim())
    const end = timeToMinutes(parts[1].trim())
    if (end > start) out.push([start, end])
  }
  return out
}

function toSlotList(dtos: PlannerSlot[], currentTimeMinutes: number): MutableSlot[] {
  const list: MutableSlot[] = []
  for (const d of dtos) {
    if (!d.start || !d.end) continue
    let s = timeToMinutes(d.start)
    const e = timeToMinutes(d.end)
    if (e <= s) continue
    if (s < currentTimeMinutes) {
      s = currentTimeMinutes
      if (e <= s) continue
    }
    list.push({ start: s, end: e })
  }
  return list
}

function scoreSlot(slot: MutableSlot, ranges: Array<[number, number]>): number {
  let score = 0
  for (const [pStart, pEnd] of ranges) {
    const overlapStart = Math.max(slot.start, pStart)
    const overlapEnd = Math.min(slot.end, pEnd)
    if (overlapEnd > overlapStart) score += overlapEnd - overlapStart
  }
  if (score > 0) return score
  let minDist = Number.MAX_SAFE_INTEGER
  for (const [pStart, pEnd] of ranges) {
    const d = Math.min(Math.abs(slot.start - pEnd), Math.abs(slot.end - pStart))
    minDist = Math.min(minDist, d)
  }
  return -minDist
}

function placeOne(slots: MutableSlot[], ranges: Array<[number, number]>, durationMinutes: number): MutableSlot | null {
  const eligible = slots.filter((s) => s.end - s.start >= durationMinutes)
  if (eligible.length === 0) return null
  eligible.sort((a, b) => {
    const diff = scoreSlot(b, ranges) - scoreSlot(a, ranges)
    if (diff !== 0) return diff
    return a.start - b.start
  })
  const best = eligible[0]
  return { start: best.start, end: best.start + durationMinutes }
}

function consumeSlot(slots: MutableSlot[], placed: MutableSlot, reserveAfter: number): void {
  const nextAvailable = placed.end + Math.max(0, reserveAfter)
  const minSlotMinutes = 10
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i]
    if (s.start <= placed.start && s.end >= placed.end) {
      slots.splice(i, 1)
      const before = placed.start - s.start
      const after = s.end - nextAvailable
      let insertAt = i
      if (before >= minSlotMinutes) {
        slots.splice(insertAt, 0, { start: s.start, end: placed.start })
        insertAt += 1
      }
      if (after >= minSlotMinutes) {
        slots.splice(insertAt, 0, { start: nextAvailable, end: s.end })
      }
      return
    }
  }
}

/**
 * plans를 availableSlots에 배치.
 * - blockMaxMinutes: 한 블록 최대 길이(분) — null이면 카테고리 sessionMaxMinutes 사용
 * - breakMinutesDefault: 블록 뒤 기본 휴식 분 — null이면 카테고리 breakMinutesDefault 사용
 */
export function placePlans(
  category: string,
  plans: PlanWithDuration[],
  availableSlots: PlannerSlot[],
  currentTimeMinutes: number,
  blockMaxMinutes?: number | null,
  breakMinutesDefault?: number | null,
): PlacedPlan[] {
  if (!plans.length || !availableSlots.length) return []

  const slots = toSlotList(availableSlots, currentTimeMinutes)
  if (slots.length === 0) return []

  const result: PlacedPlan[] = []
  for (const plan of plans) {
    const effectiveCategory = plan.category && plan.category.trim().length > 0 ? plan.category : category
    const routine = resolveRoutine(effectiveCategory)
    const preferredRanges = parsePreferredRanges(routine.preferredSlots)

    let total = Math.max(10, plan.durationMinutes)
    total = Math.min(total, 480)

    let maxBlock = routine.sessionMaxMinutes
    if (blockMaxMinutes != null && blockMaxMinutes > 0) maxBlock = Math.min(maxBlock, blockMaxMinutes)
    maxBlock = Math.max(10, maxBlock)

    const breakAfter = plan.breakMinutesAfter
    const defaultBreak = breakMinutesDefault != null && breakMinutesDefault >= 0 ? breakMinutesDefault : routine.breakMinutesDefault
    const breakMin = Math.max(0, breakAfter == null ? defaultBreak : breakAfter)

    let remaining = total
    let segmentIndex = 1
    const segmentCount = Math.ceil(total / maxBlock)

    while (remaining > 0 && slots.length > 0) {
      const chunk = Math.min(remaining, maxBlock)
      const placed = placeOne(slots, preferredRanges, chunk)
      if (!placed) break

      const title = segmentCount > 1 ? `${plan.title} (${segmentIndex}/${segmentCount})` : plan.title
      result.push({
        title,
        start: minutesToTime(placed.start),
        end: minutesToTime(placed.end),
        note: plan.note ?? undefined,
      })
      consumeSlot(slots, placed, breakMin)
      remaining -= chunk
      segmentIndex += 1
    }
  }
  return result
}
