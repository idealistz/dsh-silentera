/** Channels and payloads shared by the Electron main process, preload and (later) a renderer bridge. */
export const IPC = {
  getState: 'dektop:get-state',
  stateEvent: 'dektop:state',
  restart: 'dektop:restart',
  quit: 'dektop:quit',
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

export interface DektopBridge {
  getState(): Promise<HostState>
  onState(listener: (state: HostState) => void): () => void
  restart(): Promise<HostState>
  quit(): Promise<void>
}