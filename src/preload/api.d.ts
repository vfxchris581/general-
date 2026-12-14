import type { WyzeBridge } from '../shared/ipc'

declare global {
  interface Window {
    wyze: WyzeBridge
  }
}

export {}
