'use client';
import { useSyncExternalStore } from 'react';
const subscribe = () => () => {};
/** Keep client-handled forms disabled until handlers are attached; avoid native GET submission. */
export function useHydrated() {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
