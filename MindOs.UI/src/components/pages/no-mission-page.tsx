import { useState } from 'react';
import { Button } from '@/components/atoms/button';
import { CornerFrame } from '@/components/atoms/corner-frame';
import { MicroLabel } from '@/components/atoms/micro-label';
import { Spinner } from '@/components/atoms/spinner';
import { Wordmark } from '@/components/atoms/wordmark';
import { Notice } from '@/components/molecules/notice';
import { AuthShell } from '@/components/templates/auth-shell';

/**
 * What the HUD shows when there is no mission to render.
 *
 * A form rather than an empty state with a button, because starting a mission
 * needs a title and a directive and asking for them here avoids a modal over an
 * empty HUD. Reuses the auth shell: the backdrop is the same, and the screen
 * has the same job of being the one thing on the page.
 */
export function NoMissionPage({
  onCreate,
  onSignOut,
  isCreating,
  error,
}: {
  onCreate: (input: { title: string; directive: string }) => void;
  onSignOut: () => void;
  isCreating: boolean;
  error?: string | undefined;
}) {
  const [title, setTitle] = useState('');
  const [directive, setDirective] = useState('');

  const canSubmit = title.trim() !== '' && directive.trim() !== '' && !isCreating;

  // Declared inline on the form below so React infers the event type. React 19
  // deprecated the standalone FormEvent aliases, and naming one here would be
  // reaching for a type the library no longer wants used.
  const submit = () => {
    if (canSubmit) {
      onCreate({ title: title.trim(), directive: directive.trim() });
    }
  };

  return (
    <AuthShell>
      <section className="relative w-full max-w-[30rem] hud-panel glass-edge animate-scale-in px-7 pb-7 pt-8">
        <CornerFrame corners={['tl', 'tr', 'bl', 'br']} size={18} strong />

        <header className="space-y-2 text-center">
          <Wordmark size="md" />
          <MicroLabel as="h1" className="block">
            No mission running
          </MicroLabel>
          <p className="pt-2 text-sm leading-relaxed text-hud-text/65">
            Start one to bring the HUD up. The standard five-phase pipeline is seeded
            automatically.
          </p>
        </header>

        <form
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
          className="mt-6 space-y-4"
        >
          {error !== undefined && (
            <Notice label="Could not start" tone="danger">
              {error}
            </Notice>
          )}

          <Field
            id="mission-title"
            label="Title"
            value={title}
            placeholder="Recon sweep"
            maxLength={200}
            onChange={setTitle}
          />

          <Field
            id="mission-directive"
            label="Directive"
            value={directive}
            placeholder="Map the target surface and rank the routes"
            maxLength={600}
            onChange={setDirective}
          />

          <div className="flex gap-2 pt-1">
            <Button type="submit" className="flex-1" disabled={!canSubmit}>
              {isCreating && <Spinner size={14} />}
              {isCreating ? 'Starting…' : 'Start mission'}
            </Button>

            <Button type="button" variant="ghost" onClick={onSignOut}>
              Sign out
            </Button>
          </div>
        </form>
      </section>
    </AuthShell>
  );
}

function Field({
  id,
  label,
  value,
  placeholder,
  maxLength,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  placeholder: string;
  maxLength: number;
  onChange: (next: string) => void;
}) {
  return (
    <div className="space-y-1.5">
      {/* A real label tied to the input, not a placeholder standing in for
          one — a placeholder disappears the moment typing starts. */}
      <label htmlFor={id}>
        <MicroLabel>{label}</MicroLabel>
      </label>

      <input
        id={id}
        value={value}
        placeholder={placeholder}
        maxLength={maxLength}
        onChange={(event) => {
          onChange(event.target.value);
        }}
        className="h-10 w-full rounded-lg border border-hud-line/25 bg-black/20 px-3 text-sm text-hud-strong placeholder:text-hud-text/30 focus-visible:outline-none"
      />
    </div>
  );
}
