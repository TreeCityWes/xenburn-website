import { useSyncExternalStore } from 'react';

// A wallet request outlives the form when the user switches tabs in the app.
// Keep approval and burn mutually exclusive for XEN. XBURN is independent.
function pendingAction() {
  let current = null;
  const listeners = new Set();
  const subscribe = listener => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  const snapshot = () => current;
  const update = action => {
    current = action;
    listeners.forEach(listener => listener());
  };
  return {
    usePending() {
      return useSyncExternalStore(subscribe, snapshot, snapshot);
    },
    start(action) {
      if (current !== null) return false;
      update(action);
      return true;
    },
    finish() {
      update(null);
    },
  };
}

export const xenRequest = pendingAction();
export const xburnRequest = pendingAction();
