import { contextBridge, ipcRenderer } from 'electron'
import { IPC, type DektopBridge, type HostState } from '../shared/ipc'

const bridge: DektopBridge = {
  getState: () => ipcRenderer.invoke(IPC.getState) as Promise<HostState>,
  onState: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, state: HostState): void => listener(state)
    ipcRenderer.on(IPC.stateEvent, handler)
    return () => { ipcRenderer.removeListener(IPC.stateEvent, handler) }
  },
  restart: () => ipcRenderer.invoke(IPC.restart) as Promise<HostState>,
  quit: () => ipcRenderer.invoke(IPC.quit) as Promise<void>,
}

contextBridge.exposeInMainWorld('dektop', bridge)