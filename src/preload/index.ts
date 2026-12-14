import { contextBridge, ipcRenderer } from 'electron'
import { IPC } from '../shared/ipc'
import type { CapabilitySnapshot, DeckBridge, HostState, InstallResult, ProfilesSnapshot } from '../shared/ipc'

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
  capabilities: () => ipcRenderer.invoke(IPC.capabilities) as Promise<CapabilitySnapshot>,
  setCapability: (id: string, disabled: boolean) => ipcRenderer.invoke(IPC.setCapability, id, disabled) as Promise<CapabilitySnapshot>,
  setPresetCapability: (preset: string, pluginId: string, disabled: boolean) => ipcRenderer.invoke(IPC.setPresetCapability, preset, pluginId, disabled) as Promise<CapabilitySnapshot>,
  installPlugin: (spec: string) => ipcRenderer.invoke(IPC.installPlugin, spec) as Promise<InstallResult>,
}

contextBridge.exposeInMainWorld('deck', bridge)