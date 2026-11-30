import { useEffect, useRef } from 'react';
import {
  registerVoiceAction,
  registerVoiceContext,
  type VoiceAction,
} from '@/features/voice/lib/action-registry';

/**
 * Offers an action to voice while the calling component is mounted and
 * `enabled` is true.
 *
 * `run` always sees the component's latest props and state through a ref, so
 * it can be an ordinary closure without a dependency list; the registration
 * itself only changes when the action's identity or wording does, which is
 * what keeps the registry from churning on every render.
 */
export function useVoiceAction(action: VoiceAction, enabled = true): void {
  const latest = useRef(action);

  useEffect(() => {
    latest.current = action;
  });

  const paramsKey = JSON.stringify(action.params ?? {});

  useEffect(() => {
    if (!enabled) {
      return undefined;
    }

    const params = JSON.parse(paramsKey) as Record<string, string>;

    return registerVoiceAction({
      name: action.name,
      description: action.description,
      params,
      ...(action.confirm === undefined ? {} : { confirm: action.confirm }),
      run: (args) => latest.current.run(args),
    });
  }, [enabled, action.name, action.description, action.confirm, paramsKey]);
}

/**
 * Publishes a line of plain-language context for the agent while mounted.
 *
 * Pass `undefined` to publish nothing — for a page whose data has not loaded.
 */
export function useVoiceContext(key: string, text: string | undefined): void {
  useEffect(() => (text === undefined ? undefined : registerVoiceContext(key, text)), [key, text]);
}
