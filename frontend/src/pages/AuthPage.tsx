import { useNavigate } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'

/**
 * 정적 배포 환경에서는 로그인이 필요 없으므로, 단순한 환영 화면을 보여주고
 * "시작하기" 버튼으로 /app 으로 이동시킨다.
 */
export default function AuthPage() {
  const navigate = useNavigate()

  const handleEnterPlanner = () => {
    navigate('/app')
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-4 theme-transition bg-theme text-theme relative overflow-hidden">
      <div
        className="absolute inset-0 pointer-events-none opacity-[0.07]"
        style={{ background: 'var(--primary-gradient)' }}
        aria-hidden
      />
      <div className="absolute top-1/4 -left-1/4 w-96 h-96 rounded-full opacity-30 blur-3xl bg-[var(--primary-point)] pointer-events-none" aria-hidden />
      <div className="absolute bottom-1/4 -right-1/4 w-80 h-80 rounded-full opacity-20 blur-3xl bg-[var(--primary-point)] pointer-events-none" aria-hidden />

      <div className="max-w-md w-full relative z-10 flex flex-col items-center">
        <div className="flex flex-col items-center mb-8">
          <div className="flex items-center gap-2 mb-3">
            <div className="relative flex items-center gap-0.5 shrink-0" aria-hidden>
              <span className="w-10 h-10 sm:w-12 sm:h-12 rounded-tool shadow-md bg-[var(--primary-point)]" />
              <span
                className="w-10 h-10 sm:w-12 sm:h-12 rounded-tool -ml-3 sm:-ml-4 mt-1 sm:mt-1.5 shadow-md opacity-90"
                style={{ background: 'var(--primary-gradient)' }}
              />
            </div>
            <div className="flex flex-col leading-tight text-left">
              <span className="font-display text-2xl sm:text-3xl font-bold text-[var(--text-main)] tracking-tight">
                짜조
              </span>
              <span className="font-display text-xs sm:text-sm font-medium text-[var(--text-muted)]">
                일정을 짜줘
              </span>
            </div>
          </div>
          <p className="text-theme-muted text-sm text-center max-w-[280px]">
            짜조에 오신 것을 환영해요!
          </p>
        </div>

        <div className="card card-flat space-y-4 w-full">
          <button
            type="button"
            onClick={handleEnterPlanner}
            className="btn-primary w-full flex items-center justify-center gap-2 no-underline text-inherit min-h-[48px]"
          >
            <span>플래너 시작하기</span>
            <ArrowRight className="w-5 h-5 shrink-0" />
          </button>

          <div className="mt-2 p-4 rounded-neu text-sm text-theme-muted bg-theme-card/60 border border-theme">
            <p className="mb-1 text-theme">
              모든 일정은 이 브라우저의 <strong className="text-theme">localStorage</strong>에 저장됩니다.
              설정에서 Gemini API 키를 입력하면 AI 기능(매직바·짜조 플래너·시간표 OCR)이 활성화됩니다.
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
