import { useCallback, useRef, useState } from 'react';

/**
 * Like useReducer, but the new state is available right away. Call messages can arrive
 * faster than React renders, so handlers can't rely on state from the last render.
 * dispatch returns true if the action changed anything.
 */
export function useSyncReducer<S, A>(reducer: (state: S, action: A) => S, initial: S) {
  const ref = useRef(initial);
  const [state, setState] = useState(initial);

  const dispatch = useCallback((action: A): boolean => {
    const next = reducer(ref.current, action);
    if (next === ref.current) return false;
    ref.current = next;
    setState(next);
    return true;
  }, [reducer]);

  return { state, ref, dispatch };
}
