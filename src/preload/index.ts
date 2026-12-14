import { contextBridge, ipcRenderer } from 'electron'
import { IPC } from '../shared/ipc'
import type { CapabilitySnapshot, CommandResult, DeckBridge, HostState, InstallResult, ProfilesSnapshot, UpdateStatus } from '../shared/ipc'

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
  createProfile: (name: string) => ipcRenderer.invoke(IPC.profileCreate, name) as Promise<ProfilesSnapshot>,
  deleteProfile: (name: string) => ipcRenderer.invoke(IPC.profileDelete, name) as Promise<ProfilesSnapshot>,
  cloneProfile: (from: string, to: string) => ipcRenderer.invoke(IPC.profileClone, from, to) as Promise<ProfilesSnapshot>,
  backup: () => ipcRenderer.invoke(IPC.backup) as Promise<string>,
  backups: () => ipcRenderer.invoke(IPC.backups) as Promise<Array<{ path: string; name: string; files: number }>>,
  restoreBackup: (path: string) => ipcRenderer.invoke(IPC.restoreBackup, path) as Promise<string>,
  checkUpdate: () => ipcRenderer.invoke(IPC.checkUpdate) as Promise<UpdateStatus>,
  runCommand: (command: string) => ipcRenderer.invoke(IPC.runCommand, command) as Promise<CommandResult>,
}

contextBridge.exposeInMainWorld('deck', bridge)