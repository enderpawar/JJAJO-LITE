import { create } from 'zustand'

export interface CurrentUser {
  userId: string
  email?: string | null
  name?: string | null
  pictureUrl?: string | null
}

interface UserStore {
  currentUser: CurrentUser | null
  setCurrentUser: (user: CurrentUser | null) => void
}

/**
 * 정적 배포 환경에서는 별도 인증 없이 로컬 사용자로만 동작.
 */
const LOCAL_USER: CurrentUser = {
  userId: 'local',
  email: null,
  name: null,
  pictureUrl: null,
}

export const useUserStore = create<UserStore>((set) => ({
  currentUser: LOCAL_USER,
  setCurrentUser: (user) => set({ currentUser: user ?? LOCAL_USER }),
}))
