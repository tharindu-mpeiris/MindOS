/**
 * The robot page: connects the robot's features to its design-system components.
 *
 * It owns no logic of its own. It subscribes to feature signals, sets component properties, and
 * maps component events and menu choices to feature actions (architecture §6.4 and §6.5).
 */
import { effect } from '@preact/signals-core';
import { html, render } from 'lit';
import type { ActionCommand } from '../../shared/desktop-protocol';
import type { AuthState, MenuAction, RobotLayout } from '../../shared/ipc-contract';
import { announce } from '../core/announce';
import { strings } from '../core/strings';
import '../design-system/molecules/mos-speech-bubble';
import '../design-system/organisms/mos-robot';
import '../design-system/templates/mos-robot-overlay';
import { AccessGate } from '../features/access/access-gate';
import { PendingIntent } from '../features/access/pending-intent';
import { authState, trackAuth } from '../features/auth/auth.store';
import { attachDrag } from '../features/robot/drag-controller';
import { inConversation } from '../features/robot/robot-machine';
import { bubble, dispatch, hush, robotActivity, robotState, robotWalk, say } from '../features/robot/robot.store';
import { createDesktopTools } from '../features/voice/desktop-tools';
import { VoiceController } from '../features/voice/voice-controller';

/** Agent lines stay this long after the last word, then the bubble hides. */
const BUBBLE_LINGER_MS = 6000;
const FIRST_LAUNCH_KEY = 'mindos.firstLaunchShown';

/** Mount the robot page into `root`. */
export async function mountRobotPage(root: HTMLElement): Promise<void> {
  const bridge = window.mindos;
  const intents = new PendingIntent();
  let layout: RobotLayout = { anchor: 'bottom-right' };
  let bubbleTimer: number | undefined;

  const voice = new VoiceController({
    onAgentState: (state) => dispatch({ type: 'agent-state', state }),
    onUserSpeaking: (speaking) => dispatch({ type: 'user-speaking', speaking }),
    onAgentLine: (_id, text, final) => {
      say(text);
      if (final) {
        announce(text);
        lingerThenHush();
      }
    },
    onCommand: (command) =>
      command.kind === 'state'
        ? Promise.resolve({ ok: true, message: 'State.', state: authState.value })
        : gate.request(command),
    onClosed: () => dispatch({ type: 'ended' }),
  });

  const perform = createDesktopTools({
    endConversation: () => voice.stop().then(() => { dispatch({ type: 'ended' }); }),
    act: (activity) => {
      robotActivity.value = activity && { name: activity };
    },
    hint: (text) => {
      say(text);
      lingerThenHush();
    },
    hiddenHint: strings.robot.hiddenHint,
  });

  const gate = new AccessGate({ isSignedIn: () => authState.value.signedIn, perform, intents });

  // ── Sign-in on demand from the menu (voice asks through the agent instead) ──
  async function runFromMenu(command: ActionCommand): Promise<void> {
    const result = await gate.request(command);
    if (result.status === 'sign_in_required' && result.reason) {
      say(strings.robot.signInNeeded(result.reason), {
        sticky: true,
        choices: [
          { id: 'yes', label: strings.robot.yes },
          { id: 'no', label: strings.robot.notNow },
        ],
      });
    }
  }

  async function onBubbleChoice(id: string): Promise<void> {
    hush();
    if (id === 'yes') {
      const resume = intents.take();
      await gate.request({ kind: 'action', name: 'open_sign_in', ...(resume ? { args: { resume: resume.name } } : {}) });
    } else {
      gate.forget();
      say(strings.robot.noProblem);
      lingerThenHush();
    }
  }

  // ── Talking ──────────────────────────────────────────────────────────────
  async function toggleConversation(): Promise<void> {
    if (inConversation(robotState.value)) {
      await voice.stop();
      dispatch({ type: 'ended' });
      return;
    }
    if (robotState.value === 'error') dispatch({ type: 'retry' });
    hush();
    dispatch({ type: 'start' });
    const failure = await voice.start(authState.value.signedIn);
    if (!failure) {
      dispatch({ type: 'joined' });
      return;
    }
    dispatch({ type: 'failed' });
    const message = {
      unavailable: strings.robot.unavailable,
      offline: strings.robot.unavailable,
      'agent-missing': strings.robot.agentMissing,
      microphone: strings.robot.micBlocked,
    }[failure];
    say(message);
    announce(message, 'assertive');
    lingerThenHush();
  }

  async function onMenu(action: MenuAction): Promise<void> {
    if (action === 'talk') await toggleConversation();
    else await runFromMenu({ kind: 'action', name: action });
  }

  // ── Sign-in completes or fails (from the main process) ───────────────────
  async function onAuthChanged(state: AuthState): Promise<void> {
    if (!state.signedIn) {
      intents.clear();
      return;
    }
    await voice.signedIn({ kind: 'auth_changed', signedIn: true, ...(state.userName ? { userName: state.userName } : {}) });
    await gate.resume();
    // Without a conversation the agent can't say it, so the bubble does.
    if (!voice.active) {
      say(strings.robot.signedIn(state.userName));
      lingerThenHush();
    }
  }

  bridge.auth.onSignInEnded((ended) => {
    if (ended.outcome === 'signed-in') return;
    gate.forget();
    if (!voice.active) {
      say(ended.message ?? strings.robot.signInCancelled);
      lingerThenHush();
    }
  });

  function lingerThenHush(): void {
    window.clearTimeout(bubbleTimer);
    bubbleTimer = window.setTimeout(() => {
      if (!bubble.value?.sticky) hush();
    }, BUBBLE_LINGER_MS);
  }

  const mouthSource = () => voice.mouth();

  // ── Render ───────────────────────────────────────────────────────────────
  const view = () => html`<mos-robot-overlay .anchor=${layout.anchor}>
    ${bubble.value
      ? html`<mos-speech-bubble
          slot="bubble"
          class="hit"
          .text=${bubble.value.text}
          .choices=${bubble.value.choices ?? []}
          .tail=${layout.anchor}
          @mos-choice=${(event: CustomEvent<{ id: string }>) => { void onBubbleChoice(event.detail.id); }}
          @mos-dismiss=${hush}
        ></mos-speech-bubble>`
      : null}
    <div
      slot="robot"
      class="hit"
      id="robot"
      role="button"
      tabindex="0"
      aria-label=${strings.robot.label}
      @keydown=${(event: KeyboardEvent) => {
        if (event.key === ' ' || event.key === 'Enter') {
          event.preventDefault();
          void toggleConversation();
        }
        if (event.key === 'Escape') hush();
      }}
      @contextmenu=${(event: Event) => {
        event.preventDefault();
        bridge.robot.openMenu();
      }}
    >
      <mos-robot
        .look=${robotState.value}
        .gait=${robotWalk.value}
        .activity=${robotActivity.value}
        .mouthSource=${mouthSource}
      ></mos-robot>
    </div>
  </mos-robot-overlay>`;

  effect(() => {
    render(view(), root);
    reportBubbleSize();
  });

  // Tell the main process the bubble's size, so the surface fits it exactly (only on change).
  let lastBubble = '';
  function reportBubbleSize(): void {
    requestAnimationFrame(() => {
      const element = root.querySelector('mos-speech-bubble');
      const rect = element?.getBoundingClientRect();
      const size = [Boolean(element), Math.ceil(rect?.width ?? 0), Math.ceil((rect?.height ?? 0) + 8)] as const;
      const key = size.join(',');
      if (key === lastBubble) return;
      lastBubble = key;
      bridge.robot.setBubble(...size);
    });
  }

  bridge.robot.onLayout((next) => {
    layout = next;
    render(view(), root);
  });

  bridge.robot.onWalk((walk) => {
    robotWalk.value = walk;
  });

  // Click-through everywhere except the robot and its bubble.
  document.addEventListener('mousemove', (event) => {
    const target = event.target instanceof Element ? event.target.closest('.hit') : null;
    bridge.robot.setHitTest(target !== null);
  });
  document.addEventListener('mouseleave', () => {
    bridge.robot.setHitTest(false);
  });

  const robot = root.querySelector<HTMLElement>('#robot');
  if (robot) {
    attachDrag(robot, {
      onClick: () => void toggleConversation(),
      onDragStart: () => {
        bridge.robot.dragStart();
      },
      onDragMove: (dx, dy) => {
        bridge.robot.dragMove(dx, dy);
      },
      onDragEnd: () => {
        bridge.robot.dragEnd();
      },
    });
  }
  // Called by name: start talking. Never ends a conversation, unlike a click.
  bridge.robot.onWake(() => {
    if (!inConversation(robotState.value)) void toggleConversation();
  });
  effect(() => {
    bridge.robot.setConversation(inConversation(robotState.value));
  });
  bridge.robot.onMenuAction((action) => void onMenu(action));
  await trackAuth((state) => void onAuthChanged(state));

  if (!localStorageGet(FIRST_LAUNCH_KEY)) {
    say(strings.robot.firstLaunch);
    lingerThenHush();
    localStorageSet(FIRST_LAUNCH_KEY, '1');
  }
}

function localStorageGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function localStorageSet(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Not critical: the hint shows again next launch.
  }
}
