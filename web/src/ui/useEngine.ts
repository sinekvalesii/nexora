import { createContext, useContext, useSyncExternalStore } from 'react';
import type { Engine } from '../core/engine';

export const EngineCtx = createContext<Engine | null>(null);
export function useEngine(): Engine {
  const e = useContext(EngineCtx);
  if (!e) throw new Error('Engine yok');
  useSyncExternalStore(e.subscribe, e.getVersion);
  return e;
}
