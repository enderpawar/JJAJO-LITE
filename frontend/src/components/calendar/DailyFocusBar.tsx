import { useMemo } from 'react'
import { CalendarClock, CheckCircle2, Clock3 } from 'lucide-react'
import { formatDate, isToday } from '@/utils/dateUtils'
import { useCalendarStore } from '@/stores/calendarStore'
import { cn } from '@/utils/cn'
import type { Todo } from '@/types/calendar'

function timeToMinutes(time: string): number {
  const [hours, minutes] = time.split(':').map(Number)
  return hours * 60 + minutes
}

function formatRange(todo: Todo): string {
  if (!todo.startTime || !todo.endTime) return '시간 미정'
  return `${todo.startTime} - ${todo.endTime}`
}

interface DailyFocusBarProps {
  className?: string
}

export function DailyFocusBar({ className }: DailyFocusBarProps) {
  const { selectedDate, todos } = useCalendarStore()

  const summary = useMemo(() => {
    const dateStr = formatDate(selectedDate)
    const selectedTodos = todos
      .filter((todo) => {
        const end = todo.endDate || todo.date
        return todo.status !== 'cancelled' && todo.date <= dateStr && dateStr <= end
      })
      .sort((a, b) => (a.startTime || '99:99').localeCompare(b.startTime || '99:99'))

    const now = new Date()
    const nowMinutes = now.getHours() * 60 + now.getMinutes()
    const selectedIsToday = isToday(selectedDate)
    const timedTodos = selectedTodos.filter((todo) => todo.startTime && todo.endTime)
    const current = selectedIsToday
      ? timedTodos.find((todo) => timeToMinutes(todo.startTime!) <= nowMinutes && nowMinutes < timeToMinutes(todo.endTime!))
      : null
    const next = selectedIsToday
      ? timedTodos.find((todo) => timeToMinutes(todo.startTime!) > nowMinutes)
      : timedTodos[0] ?? null
    const completed = selectedTodos.filter((todo) => todo.status === 'completed').length
    const pending = selectedTodos.length - completed

    return {
      current,
      next,
      completed,
      pending,
      total: selectedTodos.length,
      selectedIsToday,
    }
  }, [selectedDate, todos])

  const primary = summary.current ?? summary.next
  const label = summary.current ? '지금' : summary.next ? '다음' : summary.selectedIsToday ? '오늘' : '선택한 날'
  const title = primary?.title ?? (summary.total > 0 ? '시간 없는 일정만 있어요' : '아직 일정이 없어요')
  const timeLabel = primary ? formatRange(primary) : summary.total > 0 ? `${summary.total}개 일정` : '빈 시간'
  const doneRatio = summary.total > 0 ? Math.round((summary.completed / summary.total) * 100) : 0

  return (
    <div
      className={cn(
        'shrink-0 border-b border-theme theme-transition bg-theme px-3 sm:px-4 py-2.5',
        className
      )}
    >
      <div className="mx-auto max-w-4xl rounded-neu bg-theme-card border border-[var(--border-color)] px-3 py-2.5 shadow-[var(--shadow-float-sm)]">
        <div className="grid grid-cols-[1fr_auto] gap-3 items-center">
          <div className="min-w-0 flex items-center gap-2.5">
            <div
              className={cn(
                'shrink-0 w-9 h-9 rounded-full flex items-center justify-center',
                summary.current ? 'bg-primary-500 text-white' : 'bg-primary-500/12 text-primary-500'
              )}
              aria-hidden
            >
              {summary.current ? <Clock3 className="w-4 h-4" /> : <CalendarClock className="w-4 h-4" />}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="shrink-0 text-[11px] font-semibold text-primary-500">{label}</span>
                <span className="truncate text-sm font-semibold text-theme">{title}</span>
              </div>
              <p className="text-xs text-theme-muted tabular-nums truncate">{timeLabel}</p>
            </div>
          </div>

          <div className="shrink-0 flex items-center gap-2">
            <div className="hidden sm:flex flex-col items-end">
              <span className="text-[11px] text-theme-muted">남은 일정</span>
              <span className="text-sm font-semibold tabular-nums text-theme">{summary.pending}개</span>
            </div>
            <div className="w-12 h-12 rounded-full border border-[var(--border-color)] bg-theme flex items-center justify-center relative overflow-hidden">
              <div
                className="absolute inset-x-0 bottom-0 bg-primary-500/18 transition-all duration-300"
                style={{ height: `${doneRatio}%` }}
                aria-hidden
              />
              <div className="relative flex flex-col items-center leading-none">
                <CheckCircle2 className="w-3.5 h-3.5 text-primary-500 mb-0.5" />
                <span className="text-[10px] font-bold tabular-nums text-theme">{doneRatio}%</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
