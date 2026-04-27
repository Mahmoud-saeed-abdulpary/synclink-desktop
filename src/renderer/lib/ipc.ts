// Type-safe access to the preload-exposed synclink API
import type { SynclinkAPI } from '../../main/preload';

declare global {
  interface Window {
    synclink: SynclinkAPI;
  }
}

export const ipc = window.synclink;
