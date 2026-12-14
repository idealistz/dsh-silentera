/** Channels and payloads shared by the Electron main process, preload and the renderer. */
export const IPC = {
  getState: 'deck:get-state',
  stateEvent: 'deck:state',
  restart: 'deck:restart',
  quit: 'deck:quit',
  profiles: 'deck:profiles',
  selectProfile: 'deck:select-profile',
} as const

export type HostStatus = 'idle' | 'starting' | 'ready' | 'failed' | 'stopped'

export interface HostState {
  status: HostStatus
  /** Web UI URL reported by the official dsh host, including its access token. */
  url: string | null
  pid: number | null
  error: string | null
  updatedAt: number
}

export interface ProfileInfo {
  name: string
  /** A profile that packaged its own dependencies is initialized; an empty dir is not. */
  initialized: boolean
  /** The profile this shell is currently booting. */
  current: boolean
}

export interface ProfilesSnapshot {
  current: string
  profiles: ProfileInfo[]
  /** Template used to initialize a profile that does not exist yet. */
  template: string | null
}

export interface DeckBridge {
  getState(): Promise<HostState>
  onState(listener: (state: HostState) => void): () => void
  restart(): Promise<HostState>
  quit(): Promise<void>
  profiles(): Promise<ProfilesSnapshot>
  selectProfile(name: string): Promise<ProfilesSnapshot>
}