/**
 * Carries out one voice command and reports the screen afterwards — the
 * browser half of the voice contract. The agent decides; this code acts, and
 * it alone decides what is allowed.
 */
import {
  findVoiceAction,
  listVoiceActions,
  listVoiceContext,
} from '@/features/voice/lib/action-registry';
import type {
  ScreenSnapshot,
  VoiceCommand,
  VoiceCommandResult,
} from '@/features/voice/lib/protocol';
import {
  choose,
  click,
  collectElements,
  fill,
  findTarget,
  pressKey,
  readContext,
  scrollPage,
  settle,
} from '@/features/voice/lib/screen';

/** What a command needs from the voice controller around it. */
export interface CommandHost {
  /** Called for the `end` command, after the answer has been sent. */
  onEnd(reason: string): void;
  /** A short line for the dock, such as "Clicked Start mission". */
  onActivity(line: string): void;
}

/** The screen right now, including what mounted pages say about themselves. */
export function snapshot(doc: Document = document): ScreenSnapshot {
  const { elements, truncated } = collectElements(doc);

  return {
    title: doc.title,
    path: window.location.pathname,
    ...readContext(doc),
    context: listVoiceContext(),
    elements,
    truncated,
    actions: listVoiceActions().map(({ name, description, params, confirm }) => ({
      name,
      description: confirm === undefined ? description : `${description} Needs a spoken yes first.`,
      params: params ?? {},
    })),
  };
}

const failed = (message: string): VoiceCommandResult => ({
  ok: false,
  message,
  screen: snapshot(),
});

const succeeded = async (message: string, data?: unknown): Promise<VoiceCommandResult> => {
  await settle();

  return { ok: true, message, ...(data === undefined ? {} : { data }), screen: snapshot() };
};

/** Runs one command. Never throws: a failure comes back as `{ ok: false }` with a message the agent can say. */
export async function runCommand(
  command: VoiceCommand,
  host: CommandHost,
): Promise<VoiceCommandResult> {
  try {
    return await dispatch(command, host);
  } catch (error) {
    return failed(error instanceof Error ? error.message : 'Something went wrong in the app.');
  }
}

async function dispatch(command: VoiceCommand, host: CommandHost): Promise<VoiceCommandResult> {
  switch (command.kind) {
    case 'screen':
      return { ok: true, message: 'This is the current screen.', screen: snapshot() };

    case 'click': {
      const found = findTarget(command.target);
      if ('error' in found) return failed(found.error);

      const { el, item } = found;
      if (item.disabled === true) return failed(`"${item.name}" is disabled right now.`);

      if (item.danger === true && command.confirmed !== true) {
        // The agent must hear a yes; the browser holds the line even if the
        // model forgets to ask.
        return {
          ok: false,
          message: `"${item.name}" cannot be undone, so it needs the user's spoken confirmation.`,
          needsConfirmation: `${item.name} — are you sure?`,
          screen: snapshot(),
        };
      }

      click(el);
      host.onActivity(`Clicked ${item.name}`);

      return succeeded(`Clicked "${item.name}".`);
    }

    case 'fill': {
      const found = findTarget(command.target);
      if ('error' in found) return failed(found.error);

      const { el, item } = found;
      if (item.role !== 'textbox') return failed(`"${item.name}" is not a text field.`);
      if (item.manualOnly === true)
        return failed(`"${item.name}" holds a secret, so the user has to type it.`);
      if (item.disabled === true) return failed(`"${item.name}" is disabled right now.`);

      fill(el, command.value);
      host.onActivity(`Typed into ${item.name}`);

      if (command.submit === true) {
        pressKey('Enter');
        return succeeded(`Entered the text in "${item.name}" and submitted.`);
      }

      return succeeded(`Entered the text in "${item.name}".`);
    }

    case 'select': {
      const found = findTarget(command.target);
      if ('error' in found) return failed(found.error);

      const { el, item } = found;

      if (!(el instanceof HTMLSelectElement)) {
        // A custom dropdown: open it, then the option is an ordinary target.
        click(el);
        await settle();

        const option = findTarget(command.option);
        if ('error' in option) return failed(`Opened "${item.name}". ${option.error}`);

        click(option.el);
        host.onActivity(`Chose ${option.item.name}`);

        return succeeded(`Chose "${option.item.name}".`);
      }

      const chosen = choose(el, command.option);
      if (chosen === undefined) {
        return failed(
          `"${item.name}" has no option "${command.option}". Options: ${(item.options ?? []).join(', ')}.`,
        );
      }

      host.onActivity(`Chose ${chosen}`);

      return succeeded(`Chose "${chosen}" in "${item.name}".`);
    }

    case 'check': {
      const found = findTarget(command.target);
      if ('error' in found) return failed(found.error);

      const { el, item } = found;
      if (item.disabled === true) return failed(`"${item.name}" is disabled right now.`);

      if (item.checked === command.checked) {
        return {
          ok: true,
          message: `"${item.name}" is already ${command.checked ? 'on' : 'off'}.`,
          screen: snapshot(),
        };
      }

      click(el);
      host.onActivity(`${command.checked ? 'Turned on' : 'Turned off'} ${item.name}`);

      return succeeded(`Turned "${item.name}" ${command.checked ? 'on' : 'off'}.`);
    }

    case 'key':
      pressKey(command.key);
      return succeeded(`Pressed ${command.key}.`);

    case 'scroll':
      scrollPage(command.direction);
      return succeeded(`Scrolled ${command.direction}.`);

    case 'action': {
      const action = findVoiceAction(command.name);

      if (action === undefined) {
        return failed(
          `"${command.name}" is not available on this screen. Use a listed action, or click and type instead.`,
        );
      }

      if (action.confirm !== undefined && command.confirmed !== true) {
        return {
          ok: false,
          message: `"${action.name}" cannot be undone, so it needs the user's spoken confirmation.`,
          needsConfirmation: action.confirm,
          screen: snapshot(),
        };
      }

      host.onActivity(action.description.split('.')[0] ?? action.name);
      const outcome = await action.run(command.args ?? {});

      return outcome.ok ? succeeded(outcome.message, outcome.data) : failed(outcome.message);
    }

    case 'end':
      // Answer first; the session closes a moment later, so the agent still
      // hears that it worked and can finish its goodbye.
      window.setTimeout(() => {
        host.onEnd(command.reason ?? 'goodbye');
      }, 0);

      return { ok: true, message: 'Ending the voice session.' };
  }
}
