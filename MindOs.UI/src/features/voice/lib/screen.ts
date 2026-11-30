/**
 * The screen as voice sees it, and the hands voice acts with.
 *
 * Reads the page the way a screen reader does — the role and accessible name
 * of every button, link, field, tab and switch — and acts through the same DOM
 * events a mouse or keyboard produces, so React handlers, validation and
 * confirmations run exactly as they do for a person.
 *
 * Safety is decided here, not by the model: controls that delete, discard or
 * sign out are marked `danger`, and secret fields are `manualOnly`, which
 * `fill` refuses outright.
 */
import type { ScreenElement, ScreenRole } from '@/features/voice/lib/protocol';

/** Most controls listed per screen, so one long table cannot flood the model. */
const MAX_ELEMENTS = 80;
const MAX_NAME = 80;

const SELECTOR = [
  'button',
  'a[href]',
  'input:not([type="hidden"])',
  'textarea',
  'select',
  '[role="tab"]',
  '[role="menuitem"]',
  '[role="switch"]',
  '[role="checkbox"]',
  '[role="radio"]',
  '[role="button"]',
  '[role="link"]',
  '[role="combobox"]',
].join(',');

const DANGER_WORDS =
  /\b(delete|remove|clear|discard|reset|overwrite|revoke|disconnect|purge|erase|drop|unlink|sign out|log out|abort)\b/i;
const SECRET_WORDS = /\b(password|api key|secret|token|access key|passphrase)\b/i;

/** Voice's own controls are never targets, so the agent cannot end or reconfigure itself. */
const VOICE_UI = '[data-voice-ui]';

/** Filler a person says around a control's name that is not part of it. */
const NOISE_WORDS = new Set([
  'the',
  'a',
  'an',
  'button',
  'link',
  'tab',
  'field',
  'box',
  'checkbox',
  'switch',
  'option',
  'menu',
  'please',
  'on',
  'that',
  'this',
]);

const normalise = (value: string | null | undefined): string =>
  (value ?? '').replace(/\s+/g, ' ').trim();
const clip = (value: string): string =>
  value.length > MAX_NAME ? `${value.slice(0, MAX_NAME - 1)}…` : value;

/** The open modal dialog, when there is one: commands then apply inside it, as for a mouse. */
export function activeDialog(doc: Document = document): HTMLElement | undefined {
  return [
    ...doc.querySelectorAll<HTMLElement>(
      '[role="dialog"][aria-modal="true"], [role="alertdialog"], dialog[open]',
    ),
  ]
    .filter((dialog) => !isHidden(dialog))
    .at(-1);
}

function isHidden(element: Element): boolean {
  if (element.closest('[hidden], [aria-hidden="true"], [inert]') !== null) {
    return true;
  }

  // checkVisibility covers display:none and visibility:hidden on any ancestor
  // in one native call, instead of walking computed styles up the tree.
  return !element.checkVisibility({ visibilityProperty: true });
}

/** The accessible name, in the order screen readers resolve it. */
export function accessibleName(element: HTMLElement): string {
  const aria = element.getAttribute('aria-label');

  if (aria !== null && normalise(aria) !== '') {
    return clip(normalise(aria));
  }

  const labelledBy = element.getAttribute('aria-labelledby');

  if (labelledBy !== null) {
    const text = labelledBy
      .split(/\s+/)
      .map((id) => normalise(element.ownerDocument.getElementById(id)?.textContent))
      .join(' ');

    if (normalise(text) !== '') {
      return clip(normalise(text));
    }
  }

  if (
    element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement ||
    element instanceof HTMLSelectElement
  ) {
    // `labels` covers both <label for> and a wrapping <label>, and needs no
    // selector escaping of React's ":r1:" generated ids.
    const label = element.labels?.[0];

    if (label !== undefined) {
      const clone = label.cloneNode(true) as HTMLElement;
      clone.querySelectorAll('select, textarea, input').forEach((control) => {
        control.remove();
      });

      if (normalise(clone.textContent) !== '') {
        return clip(normalise(clone.textContent));
      }
    }

    if (!(element instanceof HTMLSelectElement) && element.placeholder !== '') {
      return clip(normalise(element.placeholder));
    }
  }

  return clip(
    normalise(element.textContent) ||
      normalise(element.getAttribute('title')) ||
      normalise(element.getAttribute('name')),
  );
}

function roleOf(element: HTMLElement): ScreenRole | undefined {
  const role = element.getAttribute('role');

  switch (role) {
    case 'tab':
    case 'menuitem':
    case 'switch':
    case 'checkbox':
    case 'radio':
    case 'combobox':
    case 'link':
    case 'button':
      return role;
    default:
      break;
  }

  if (element instanceof HTMLAnchorElement) return 'link';
  if (element instanceof HTMLSelectElement) return 'combobox';
  if (element instanceof HTMLTextAreaElement) return 'textbox';
  if (element instanceof HTMLButtonElement) return 'button';

  if (element instanceof HTMLInputElement) {
    switch (element.type) {
      case 'checkbox':
        return 'checkbox';
      case 'radio':
        return 'radio';
      case 'button':
      case 'submit':
      case 'reset':
        return 'button';
      case 'file':
      case 'range':
      case 'color':
        return undefined;
      default:
        return 'textbox';
    }
  }

  return undefined;
}

/** True for controls that cannot be undone. The design system can mark them; the label says the rest. */
export function isDanger(element: HTMLElement, name: string): boolean {
  return element.dataset.danger === 'true' || DANGER_WORDS.test(name);
}

/** True for fields voice must never type into. */
export function isManualOnly(element: HTMLElement, name: string): boolean {
  if (element.dataset.voiceManual === 'true') return true;
  if (element instanceof HTMLInputElement && element.type === 'password') return true;

  return (
    (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) &&
    SECRET_WORDS.test(name)
  );
}

/** Element handles from the last snapshot, so the agent can say "e12" instead of a long name. */
let lastRefs = new Map<string, WeakRef<HTMLElement>>();

/** Every control voice can act on, in document order, scoped to the open dialog if any. */
export function collectElements(doc: Document = document): {
  elements: ScreenElement[];
  nodes: HTMLElement[];
  truncated: boolean;
} {
  const scope: ParentNode = activeDialog(doc) ?? doc;
  const candidates = [...scope.querySelectorAll<HTMLElement>(SELECTOR)].filter(
    (element) => element.closest(VOICE_UI) === null && !isHidden(element),
  );

  const elements: ScreenElement[] = [];
  const nodes: HTMLElement[] = [];
  const refs = new Map<string, WeakRef<HTMLElement>>();
  let truncated = false;

  for (const element of candidates) {
    const role = roleOf(element);
    if (role === undefined) continue;

    const name = accessibleName(element);
    if (name === '' && role !== 'textbox') continue;

    if (elements.length >= MAX_ELEMENTS) {
      truncated = true;
      break;
    }

    const ref = `e${String(elements.length + 1)}`;
    refs.set(ref, new WeakRef(element));
    elements.push(describe(element, role, name, ref));
    nodes.push(element);
  }

  lastRefs = refs;

  return { elements, nodes, truncated };
}

function describe(
  element: HTMLElement,
  role: ScreenRole,
  name: string,
  ref: string,
): ScreenElement {
  const manualOnly = role === 'textbox' && isManualOnly(element, name);
  const ariaChecked = element.getAttribute('aria-checked') ?? element.getAttribute('aria-pressed');

  let value: string | undefined;
  let options: string[] | undefined;
  let checked: boolean | undefined;

  if (element instanceof HTMLSelectElement) {
    value = normalise(element.selectedOptions[0]?.textContent);
    options = [...element.options].map((option) => normalise(option.textContent)).filter(Boolean);
  } else if (
    element instanceof HTMLInputElement &&
    (element.type === 'checkbox' || element.type === 'radio')
  ) {
    checked = element.checked;
  } else if (
    (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) &&
    !manualOnly
  ) {
    // A secret field's content is never read back, not even its length.
    value = clip(element.value);
  }

  if (checked === undefined && ariaChecked !== null) {
    checked = ariaChecked === 'true';
  }

  const disabled =
    (element as HTMLButtonElement).disabled || element.getAttribute('aria-disabled') === 'true';

  return {
    ref,
    role,
    name: name || '(unlabelled field)',
    ...(value === undefined || value === '' ? {} : { value }),
    ...(options === undefined ? {} : { options }),
    ...(checked === undefined ? {} : { checked }),
    ...(disabled ? { disabled: true } : {}),
    ...(role !== 'textbox' && isDanger(element, name) ? { danger: true } : {}),
    ...(manualOnly ? { manualOnly: true } : {}),
  };
}

/** Headings and messages that tell the agent where the user is and what just happened. */
export function readContext(doc: Document = document): {
  dialog?: string;
  headings: string[];
  messages: string[];
} {
  const dialog = activeDialog(doc);
  const scope: ParentNode = dialog ?? doc;

  const visibleText = (selector: string, from: ParentNode, limit: number) =>
    [...from.querySelectorAll<HTMLElement>(selector)]
      .filter((node) => node.closest(VOICE_UI) === null && !isHidden(node))
      .map((node) => clip(normalise(node.textContent)))
      .filter(Boolean)
      .slice(0, limit);

  const dialogName = dialog === undefined ? '' : accessibleName(dialog);

  return {
    ...(dialogName === '' ? {} : { dialog: dialogName }),
    headings: visibleText('h1, h2, h3', scope, 10),
    messages: visibleText('[role="alert"], [role="status"]', doc, 5),
  };
}

/** Outcome of resolving what the agent meant. */
export type Found = { el: HTMLElement; item: ScreenElement } | { error: string };

/** Lower-case words of a phrase with spoken filler removed. */
function words(phrase: string): string[] {
  return phrase
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((word) => word !== '' && !NOISE_WORDS.has(word));
}

/**
 * How well a control's name matches what the agent asked for, 0 to 1.
 *
 * Word-level rather than substring: speech-to-text produces "start the
 * mission" for a button named "Start mission", and "advance" for "Advance
 * phase". Exact matches score highest, then names containing every spoken
 * word, then partial overlap weighted by how much of the request matched.
 */
export function matchScore(name: string, wanted: string): number {
  const target = name.toLowerCase().trim();
  const query = wanted.toLowerCase().trim();

  if (target === query) return 1;

  const nameWords = words(name);
  const queryWords = words(wanted);

  if (queryWords.length === 0 || nameWords.length === 0) return 0;
  if (nameWords.join(' ') === queryWords.join(' ')) return 0.95;

  const hits = queryWords.filter((word) =>
    nameWords.some(
      (candidate) => candidate === word || candidate.startsWith(word) || word.startsWith(candidate),
    ),
  ).length;

  if (hits === 0) return 0;

  const coverage = hits / queryWords.length;
  const precision = hits / nameWords.length;

  return coverage === 1 ? 0.7 + 0.2 * precision : 0.5 * coverage * precision;
}

/**
 * Resolves what the agent means: a ref from the last snapshot if it is still on
 * screen, else the best name match. Two near-equal best matches are refused
 * with the candidates listed, so voice asks rather than guesses.
 */
export function findTarget(target: string, doc: Document = document): Found {
  const wanted = target.trim();
  const byRef = lastRefs.get(wanted)?.deref();
  const { elements, nodes } = collectElements(doc);

  if (byRef?.isConnected === true) {
    const index = nodes.indexOf(byRef);
    const item = elements[index];
    if (item !== undefined) return { el: byRef, item };
  }

  const ranked = elements
    .map((item, index) => ({ item, index, score: matchScore(item.name, wanted) }))
    .filter((candidate) => candidate.score >= 0.35)
    .sort((a, b) => b.score - a.score);

  const [best, runnerUp] = ranked;
  const node = best === undefined ? undefined : nodes[best.index];

  if (best === undefined || node === undefined) {
    return { error: `There is nothing called "${target}" on this screen.` };
  }

  if (runnerUp !== undefined && best.score - runnerUp.score < 0.1) {
    const options = ranked
      .slice(0, 4)
      .map(({ item }) => `${item.ref} ${item.role} "${item.name}"`)
      .join(', ');

    return { error: `More than one control matches "${target}": ${options}. Ask which one.` };
  }

  return { el: node, item: best.item };
}

/** Clicks as a mouse would: focus, then a real click, so links route in-app and handlers run. */
export function click(element: HTMLElement): void {
  element.scrollIntoView({ block: 'center', behavior: 'smooth' });
  element.focus();
  element.click();
}

/** Sets a field's text so React sees it as typed input. */
export function fill(element: HTMLElement, value: string): void {
  element.focus();

  const prototype =
    element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;

  // React tracks the last value it rendered; writing through the native setter
  // is what makes the change visible to its onChange.
  Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(element, value);
  element.dispatchEvent(new Event('input', { bubbles: true }));
  element.dispatchEvent(new Event('change', { bubbles: true }));
}

/** Chooses a native select option by text or value; returns the chosen text. */
export function choose(element: HTMLSelectElement, option: string): string | undefined {
  const options = [...element.options];
  const ranked = options
    .map((candidate) => ({
      candidate,
      score: Math.max(
        matchScore(normalise(candidate.textContent), option),
        candidate.value === option ? 1 : 0,
      ),
    }))
    .filter(({ score }) => score >= 0.35)
    .sort((a, b) => b.score - a.score);

  const hit = ranked[0]?.candidate;
  if (hit === undefined) return undefined;

  element.focus();
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set?.call(
    element,
    hit.value,
  );
  element.dispatchEvent(new Event('change', { bubbles: true }));

  return normalise(hit.textContent);
}

/** Presses a key in the focused element. Enter in a form field submits the form, as a keyboard would. */
export function pressKey(key: 'Enter' | 'Escape' | 'Tab', doc: Document = document): void {
  const target = doc.activeElement instanceof HTMLElement ? doc.activeElement : doc.body;

  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));

  if (
    key === 'Enter' &&
    (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)
  ) {
    target.form?.requestSubmit();
  }
}

/** Scrolls the page, as the wheel or Home/End would. */
export function scrollPage(direction: 'up' | 'down' | 'top' | 'bottom'): void {
  const step = Math.round(window.innerHeight * 0.8);
  const top =
    direction === 'top'
      ? 0
      : direction === 'bottom'
        ? document.body.scrollHeight
        : window.scrollY + (direction === 'down' ? step : -step);

  window.scrollTo({ top, behavior: 'smooth' });
}

/**
 * Waits for the screen to settle after an action.
 *
 * Settled means the DOM has been quiet for a short window and nothing reports
 * `aria-busy`. A fixed delay is either too short for a network round trip or
 * needlessly slow for a local toggle; watching for quiet adapts to both.
 */
export async function settle(doc: Document = document, maxMs = 4000, quietMs = 180): Promise<void> {
  await new Promise<void>((resolve) => {
    let quietTimer = window.setTimeout(check, quietMs);
    const deadline = window.setTimeout(done, maxMs);

    const observer = new MutationObserver(() => {
      window.clearTimeout(quietTimer);
      quietTimer = window.setTimeout(check, quietMs);
    });

    observer.observe(doc.body, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });

    function check() {
      if (doc.querySelector('[aria-busy="true"]') === null) {
        done();
      } else {
        quietTimer = window.setTimeout(check, quietMs);
      }
    }

    function done() {
      observer.disconnect();
      window.clearTimeout(quietTimer);
      window.clearTimeout(deadline);
      resolve();
    }
  });
}
