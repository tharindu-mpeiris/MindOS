/**
 * The sign-in dialog page: provider buttons, then "finish in your browser" until the main
 * process reports how it ended. Closes itself on success (the main process closes it).
 */
import { html, render } from 'lit';
import { api } from '../core/api-client';
import { announce } from '../core/announce';
import { strings } from '../core/strings';
import '../design-system/organisms/mos-sign-in-panel';
import type { ProviderChoice } from '../design-system/organisms/mos-sign-in-panel';
import '../design-system/templates/mos-dialog';

/** Mount the sign-in page into `root`. */
export async function mountSignInPage(root: HTMLElement): Promise<void> {
  const reason = new URLSearchParams(location.search).get('reason');
  let providers: ProviderChoice[] = [];
  let status: 'idle' | 'loading' | 'waiting' = 'loading';
  let error = '';

  const view = () => html`<mos-dialog
    variant="hero"
    .heading=${strings.signIn.title}
    .description=${reason ? strings.signIn.reason(reason) : strings.signIn.generic}
  >
    <mos-sign-in-panel
      .providers=${providers}
      .status=${status}
      .error=${error}
      .labels=${strings.signIn}
      @mos-provider=${(event: CustomEvent<{ id: 'google' | 'microsoft' }>) => void start(event.detail.id)}
      @mos-retry=${() => void loadProviders()}
      @mos-cancel=${() => void cancel()}
    ></mos-sign-in-panel>
  </mos-dialog>`;
  const update = (): void => {
    render(view(), root);
  };

  async function start(provider: 'google' | 'microsoft'): Promise<void> {
    error = '';
    status = 'waiting';
    update();
    announce(strings.signIn.waiting);
    await window.mindos.auth.start(provider);
  }

  async function cancel(): Promise<void> {
    await window.mindos.auth.cancel();
    window.mindos.dialogs.closeSelf();
  }

  window.mindos.auth.onSignInEnded((ended) => {
    if (ended.outcome === 'signed-in') return;
    if (ended.outcome === 'cancelled') {
      window.mindos.dialogs.closeSelf();
      return;
    }
    status = 'idle';
    error = ended.message ?? strings.signIn.failed;
    announce(error, 'assertive');
    update();
  });

  // Closing the window with its X counts as cancelling.
  window.addEventListener('beforeunload', () => {
    if (status === 'waiting') void window.mindos.auth.cancel();
  });

  // Escape is the standard "dismiss this dialog" key; it means the same as Cancel.
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') void cancel();
  });

  /** Fetch the configured providers; also behind "Try again" when none came back. */
  async function loadProviders(): Promise<void> {
    error = '';
    status = 'loading';
    update();
    const result = await api<{ providers: { id: 'google' | 'microsoft'; displayName: string }[] }>(
      'GET',
      '/api/auth/providers',
    );
    providers = result.ok
      ? result.data.providers.map((p) => ({ id: p.id, label: strings.signIn.continueWith(p.displayName) }))
      : [];
    if (!result.ok) error = result.error.message;
    status = 'idle';
    update();
  }

  await loadProviders();
}
