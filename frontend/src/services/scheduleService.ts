import type { Todo } from '@/types/calendar'

const STORAGE_KEY = 'jjajo:schedules:v1'

function readAll(): Todo[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.map((item: unknown) => scheduleFromApi(item as Record<string, unknown>))
  } catch {
    return []
  }
}

function writeAll(todos: Todo[]): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(todos))
  } catch {
    // localStorage 용량 초과/사파리 시크릿 등은 그냥 무시 (UI 상태는 zustand에 살아 있음)
  }
}

function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID()
  }
  return `local-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

/** 저장 데이터 → Todo 타입 정규화 (백엔드 응답을 받던 시절의 시그니처 유지) */
export function scheduleFromApi(item: Record<string, unknown>): Todo {
  const status = String(item.status ?? 'pending').toLowerCase().replace(/-/g, '_') as Todo['status']
  const priority = String(item.priority ?? 'medium').toLowerCase() as Todo['priority']
  const createdBy = (item.createdBy === 'ai' ? 'ai' : 'user') as Todo['createdBy']
  return {
    id: String(item.id ?? ''),
    title: String(item.title ?? ''),
    description: item.description != null ? String(item.description) : undefined,
    date: String(item.date ?? ''),
    endDate: item.endDate != null && String(item.endDate).trim() !== '' && item.endDate !== item.date ? String(item.endDate) : undefined,
    startTime: item.startTime != null ? String(item.startTime) : undefined,
    endTime: item.endTime != null ? String(item.endTime) : undefined,
    status: ['pending', 'in_progress', 'completed', 'cancelled'].includes(status) ? status : 'pending',
    priority: priority === 'high' || priority === 'low' ? priority : 'medium',
    createdBy,
    createdAt: String(item.createdAt ?? new Date().toISOString()),
    updatedAt: String(item.updatedAt ?? new Date().toISOString()),
  }
}

/** 저장된 일정 목록 조회 (localStorage) */
export async function getSchedules(): Promise<Todo[]> {
  return readAll()
}

/** 일정 생성 — id/createdAt/updatedAt은 클라이언트가 부여 */
export async function createSchedule(
  todo: Pick<Todo, 'title' | 'description' | 'date' | 'endDate' | 'startTime' | 'endTime' | 'status' | 'priority' | 'createdBy'>
): Promise<Todo> {
  const now = new Date().toISOString()
  const created: Todo = {
    id: newId(),
    title: todo.title,
    description: todo.description ?? undefined,
    date: todo.date,
    endDate: todo.endDate && todo.endDate.trim() !== '' && todo.endDate !== todo.date ? todo.endDate : undefined,
    startTime: todo.startTime || undefined,
    endTime: todo.endTime || undefined,
    status: todo.status ?? 'pending',
    priority: todo.priority ?? 'medium',
    createdBy: todo.createdBy ?? 'user',
    createdAt: now,
    updatedAt: now,
  }
  const all = readAll()
  all.push(created)
  writeAll(all)
  return created
}

/** 일정 수정 */
export async function updateSchedule(
  id: string,
  updates: Partial<Pick<Todo, 'title' | 'description' | 'date' | 'endDate' | 'startTime' | 'endTime' | 'status' | 'priority'>>
): Promise<Todo> {
  const all = readAll()
  const idx = all.findIndex((t) => t.id === id)
  if (idx < 0) {
    throw new Error('일정을 찾을 수 없어요.')
  }
  const merged: Todo = {
    ...all[idx],
    ...updates,
    updatedAt: new Date().toISOString(),
  }
  all[idx] = merged
  writeAll(all)
  return merged
}

/** 일정 삭제 */
export async function deleteSchedule(id: string): Promise<void> {
  const all = readAll()
  writeAll(all.filter((t) => t.id !== id))
}

/** 일정 전체 삭제 */
export async function deleteAllSchedules(): Promise<void> {
  writeAll([])
}
