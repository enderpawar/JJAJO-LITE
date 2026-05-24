<div align="center">

# 짜조 (JJAJO-LITE)

### 말만 하면, AI가 일정을 짜줘요

[![React](https://img.shields.io/badge/React-18-61DAFB?style=for-the-badge&logo=react)](https://react.dev/)
[![Vite](https://img.shields.io/badge/Vite-5-646CFF?style=for-the-badge&logo=vite)](https://vitejs.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=for-the-badge&logo=typescript)](https://www.typescriptlang.org/)
[![Powered by Gemini](https://img.shields.io/badge/Powered_by-Gemini_AI-8E75B2?style=for-the-badge)](https://ai.google.dev/)

**대화로 일정을 설계하고, 자연어 한 줄로 일정을 관리하며, 캔버스에서 직관적으로 조정하는 AI 액션 플래너 — 서버 없이 브라우저에서만 동작**

</div>

---

## 💡 왜 짜조인가요?

기존 캘린더 앱들은 **입력의 번거로움**을 해결하지 못했습니다.

> "내일 오후 3시" → 날짜 선택 → 시간 선택 → 제목 입력 → 저장

짜조는 이 과정을 **문장 하나**로 끝냅니다.

### 1. 말하듯 입력
"내일 오후 3시 팀 미팅"만 입력하면 AI가 파싱해서 바로 추가합니다.

### 2. 맥락을 읽는 똑똑함
"다음 주 금요일"이 며칠인지 더 이상 달력을 넘겨보지 마세요. 짜조는 당신의 시간을 이해합니다.

### 3. 100% 정적 · 100% 로컬
모든 일정은 브라우저 **localStorage**에만 저장됩니다. 서버도, DB도, 회원가입도 없습니다.
AI 호출(매직바·짜조 플래너·시간표 OCR)은 사용자가 입력한 Gemini API 키로 **브라우저 → Google API** 직접 요청합니다.

---

## ✨ 주요 기능

### 1. 매직 바 (Magic Bar)
자연어로 일정을 추가·수정·삭제합니다.

- `내일 오후 3시 회의` → 자동 파싱 후 추가
- `다음 주 월요일 2시간 스터디` → AI가 시간 해석
- `오늘 회의 취소해줘` → 대화형 수정 모드로 삭제
- `오전 미팅 1시간 뒤로 밀어줘` → 기존 일정 수정

### 2. 두 가지 뷰
- **세로 타임라인**: 오늘 중심으로 시간대별 일정 시각화
- **월간 캘린더**: 달력 뷰에서 날짜 클릭으로 상세 보기

### 3. 드래그로 일정 수정
- 일정을 드래그해서 다른 시간대로 이동 (10분 단위 스냅)
- 드래그 중 실시간 시간 미리보기
- 편집 모드 진입 후 종료 시간 수정 가능

### 4. 짜조 플래너
"오늘 5시간 공부, 1시간 운동"처럼 목표만 던지면 비어 있는 시간대에 알아서 블록을 배치합니다.

### 5. 시간표 이미지 OCR
에브리타임/학교 포털 등 시간표 캡처를 업로드하면 Gemini Vision이 과목·요일·시간을 추출하여 학기 기간 동안 주간 반복 일정으로 저장합니다.

---

## 🛠 기술 스택

| 카테고리 | 기술 | 설명 |
|----------|------|------|
| **Frontend** | React 18 + TypeScript 5 | SPA |
| **Build** | Vite 5 | 초고속 HMR + 정적 번들 |
| **상태 관리** | Zustand 4 | 간결한 전역 상태 |
| **애니메이션** | Framer Motion 12 | 드래그 앤 드롭 & 트랜지션 |
| **스타일** | Tailwind CSS 3 | 유틸리티 퍼스트 CSS |
| **AI** | Gemini 2.0 Flash (BYOK) | 브라우저 → Google 직접 호출 |
| **저장소** | `localStorage` | 일정·설정·API 키 모두 로컬 |
| **호스팅** | GitHub Pages | GitHub Actions로 자동 배포 |

### 아키텍처

```
frontend/src/
├── components/
│   ├── calendar/         # VerticalTimeline, CalendarGrid, MagicBar, DayDetailPanel ...
│   ├── layout/           # Header, BottomNav, MagicBar, Toast
│   └── onboarding/       # PlannerTour (첫 방문 가이드)
├── pages/                # AuthPage(welcome), MainPage
├── stores/               # calendarStore, settingsStore, apiKeyStore, userStore
├── services/
│   ├── scheduleService.ts  # localStorage CRUD
│   ├── apiKeyService.ts    # Gemini 키 유효성 검증
│   ├── aiSchedule.ts       # 매직바 파싱/수정·짜조 플래너 Gemini 호출
│   ├── magicBarService.ts  # 매직바 오케스트레이션
│   └── timetableService.ts # 시간표 Vision OCR + 주간 반복 저장
├── utils/
│   ├── geminiClient.ts     # Gemini REST API 공용 래퍼
│   ├── plannerPlacement.ts # 가용 슬롯 ↔ plan 배치 알고리즘
│   └── scheduleUtils.ts    # 시간 계산·충돌 검사
└── types/                  # 타입 정의
```

---

## 🔒 보안 설계

### BYOK (Bring Your Own Key)
- Gemini API 키는 **브라우저 localStorage**에만 보관
- AI 호출은 클라이언트 → `https://generativelanguage.googleapis.com` 직접 요청
- 서버를 거치지 않으므로 키 유출 위험 없음
- 무료 Gemini API Tier로 충분히 사용 가능 (신용카드 불필요)

### 로컬-only 저장소
- 일정은 `jjajo:schedules:v1` 키로 localStorage에 저장
- 다른 기기/브라우저 간 동기화 없음 — 사용자 데이터가 어디로도 나가지 않음
- 백엔드·DB·회원가입 없음

---

## 🚀 시작하기

### 사전 준비
- Node.js 20+
- [Google AI Studio](https://aistudio.google.com/app/apikey) Gemini API 키 (무료, 신용카드 불필요)

### 1. 의존성 설치 & 실행

```bash
cd frontend
npm install
npm run dev
```

브라우저에서 `http://localhost:5173` 접속 → 시작하기 → 우상단 설정에서 Gemini API 키 입력

### 2. 프로덕션 빌드

```bash
cd frontend
npm run build      # dist/ 생성 (base: /JJAJO-LITE/)
npm run preview    # 빌드된 정적 파일 미리보기
```

---

## ☁️ GitHub Pages 배포

`main` 브랜치에 푸시하면 `.github/workflows/deploy.yml`이 자동으로 빌드하여 GitHub Pages에 게시합니다.

### 최초 설정 (1회)
1. GitHub 저장소 → **Settings → Pages** → Source: **GitHub Actions** 선택
2. `main`에 푸시하면 워크플로가 실행됨
3. 배포 URL: `https://<github-username>.github.io/JJAJO-LITE/`

### 빌드 설정 메모
- `vite.config.ts`의 `base` 옵션이 빌드 시 `/JJAJO-LITE/`로 설정됨
- React Router는 `HashRouter` 사용 (`/#/app`) — GH Pages SPA 새로고침 404 회피
- 안전망으로 `dist/index.html`을 `dist/404.html`로 복사 (워크플로 단계)

---

## 📖 개발 기록

- [VELOG_POST.md](VELOG_POST.md) — 프로젝트 기획 및 기술 스택 선택기
- [VELOG_DAY2.md](VELOG_DAY2.md) — Framer Motion 드래그 버그 3시간 디버깅 기록
- [frontend/docs/OPTIMISTIC_SCHEDULE_CREATE.md](frontend/docs/OPTIMISTIC_SCHEDULE_CREATE.md) — 낙관적 UI 업데이트 설계

---

<div align="center">

**"말하면 AI가 짜준다. 짜조."**

*일정 관리가 번거로운 모든 분들을 위해 만들었습니다.*

</div>
