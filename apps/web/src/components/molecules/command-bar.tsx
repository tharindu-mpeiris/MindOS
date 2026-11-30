'use client';

import { useState, type FormEvent } from 'react';
import { Send } from 'lucide-react';

/**
 * The workspace's single text entry point, floating at the bottom of the
 * stage. It is the typed counterpart to the orb: same agent, same turn queue,
 * just a different input device — so it deliberately has no separate history
 * or state of its own.
 */
export function CommandBar({
  onSubmit,
  busy = false,
}: {
  onSubmit: (text: string) => void;
  busy?: boolean;
}) {
  const [text, setText] = useState('');

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    onSubmit(trimmed);
    setText('');
  };

  return (
    <form
      onSubmit={submit}
      className="glass-float flex w-[min(560px,100%)] items-center gap-2.5 rounded-2xl border border-white/10 py-2 pl-4 pr-2 shadow-[0_16px_40px_-14px_rgb(0_0_0/0.65)]"
    >
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        disabled={busy}
        aria-label="Message MINDOS"
        placeholder={busy ? 'Thinking…' : 'Type to MINDOS…'}
        className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground disabled:opacity-60"
      />
      <button
        type="submit"
        disabled={busy || !text.trim()}
        aria-label="Send"
        className="bg-brand-gradient grid h-9 w-9 shrink-0 place-items-center rounded-[10px] text-primary-foreground transition-[filter] duration-150 hover:brightness-[1.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-stage disabled:opacity-40 disabled:hover:brightness-100"
      >
        <Send className="h-4 w-4" strokeWidth={2.2} />
      </button>
    </form>
  );
}
