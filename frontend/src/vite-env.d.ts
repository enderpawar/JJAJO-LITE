/// <reference types="vite/client" />

interface ImportMetaEnv {
  // 정적 배포 환경에서는 백엔드 의존 환경 변수가 필요 없습니다.
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
