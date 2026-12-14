import { contextBridge, ipcRenderer } from 'electron'
import { IPC, type DeckBridge, type HostState, type ProfilesSnapshot } from '../shared/ipc'

const bridge: DeckBridge = {
  getState: () => ipcRenderer.invoke(IPC.getState) as Promise<HostState>,
  onState: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, state: HostState): void => listener(state)
    ipcRenderer.on(IPC.stateEvent, handler)
    return () => { ipcRenderer.removeListener(IPC.stateEvent, handler) }
  },
  restart: () => ipcRenderer.invoke(IPC.restart) as Promise<HostState>,
  quit: () => ipcRenderer.invoke(IPC.quit) as Promise<void>,
  profiles: () => ipcRenderer.invoke(IPC.profiles) as Promise<ProfilesSnapshot>,
  selectProfile: (name: string) => ipcRenderer.invoke(IPC.selectProfile, name) as Promise<ProfilesSnapshot>,
}

contextBridge.exposeInMainWorld('deck', bridge)