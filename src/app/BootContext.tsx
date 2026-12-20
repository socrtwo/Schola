import { createContext, useContext, type ReactNode } from 'react';
import type { BootInfo } from './bootstrap';

const BootContext = createContext<BootInfo | null>(null);

/** Makes the start-up facts (storage mode, warnings) available to the shell. */
export function BootProvider({ info, children }: { info: BootInfo; children: ReactNode }) {
  return <BootContext.Provider value={info}>{children}</BootContext.Provider>;
}

/** Start-up facts, or null (e.g. in tests that render the shell without starting up). */
export function useBootInfo(): BootInfo | null {
  return useContext(BootContext);
}
