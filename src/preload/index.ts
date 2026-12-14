import { contextBridge, ipcRenderer } from 'electron'
import { API_METHODS, EVENT_NAMES, type WyzeBridge, type WyzeEventName } from '@shared/ipc'

const bridge: Record<string, unknown> = {}
for (const method of API_METHODS) {
  bridge[method] = (...args: unknown[]) => ipcRenderer.invoke(`wyze:${method}`, ...args)
}
bridge.on = (event: WyzeEventName, cb: (payload: unknown) => void) => {
  if (!EVENT_NAMES.includes(event)) throw new Error(`unknown event ${event}`)
  const listener = (_e: unknown, payload: unknown) => cb(payload)
  ipcRenderer.on(`wyze-event:${event}`, listener)
  return () => ipcRenderer.removeListener(`wyze-event:${event}`, listener)
}

contextBridge.exposeInMainWorld('wyze', bridge as unknown as WyzeBridge)
