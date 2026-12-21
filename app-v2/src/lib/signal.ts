import { useSyncExternalStore } from "react";

/**
 * Lightweight external store signal helper to eliminate repetitive
 * listener-set + version-counter + useSyncExternalStore boilerplate.
 */
export interface SignalStore<T> {
  get: () => T;
  subscribe: (listener: () => void) => () => void;
  notify: () => void;
  useValue: () => T;
}

export function createSignal<T>(read: () => T): SignalStore<T> {
  const listeners = new Set<() => void>();
  let version = 0;
  let cachedVersion = -1;
  let cachedValue: T;

  const get = (): T => {
    if (cachedVersion !== version) {
      cachedValue = read();
      cachedVersion = version;
    }
    return cachedValue;
  };

  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  const notify = () => {
    version++;
    for (const listener of listeners) listener();
  };

  const useValue = () => useSyncExternalStore(subscribe, get, get);

  return { get, subscribe, notify, useValue };
}
