import { Injectable } from '@nestjs/common';
import { PromptNotFoundError } from '../domain/agent.errors';
import {
  GROUNDING,
  HANDOFF_GUIDANCE,
  IDENTITY,
  SAFETY,
  TEXT_STYLE,
  TOOL_GUIDANCE,
  VOICE_STYLE,
} from './fragments';

export type Modality = 'voice' | 'text';

export interface PromptTemplate {
  id: string;
  version: number;
  modality: Modality | 'both';
  fragments: readonly string[];
}

export interface RenderedPrompt {
  text: string;
  promptId: string;
  promptVersion: number;
}

/**
 * Versioned prompt registry.
 *
 * Prompts are versioned artifacts, not string literals. The hardcoded
 * `SYSTEM_PROMPT` constant in the old VoiceAgentService could not be A/B
 * tested, rolled back, or attributed to a quality regression.
 *
 * Two properties this buys:
 *  - The active version per agent lives in `Agent.promptVersion`, so a rollback
 *    is a database update rather than a deploy.
 *  - Every AgentTurn records promptId + promptVersion, so a regression can be
 *    traced to the change that caused it.
 */
@Injectable()
export class PromptRegistry {
  private readonly templates = new Map<string, PromptTemplate>();

  constructor() {
    this.register({
      id: 'voice-assistant',
      version: 1,
      modality: 'voice',
      fragments: [IDENTITY, VOICE_STYLE, TOOL_GUIDANCE, SAFETY, GROUNDING],
    });

    this.register({
      id: 'text-assistant',
      version: 1,
      modality: 'text',
      fragments: [IDENTITY, TEXT_STYLE, TOOL_GUIDANCE, SAFETY, GROUNDING],
    });

    this.register({
      id: 'triage',
      version: 1,
      modality: 'both',
      fragments: [
        IDENTITY,
        `Your only job is routing. Decide which specialist should handle the
request and hand off immediately. Do not attempt to answer it yourself.`,
        HANDOFF_GUIDANCE,
        SAFETY,
      ],
    });

    this.register({
      id: 'knowledge-specialist',
      version: 1,
      modality: 'both',
      fragments: [
        IDENTITY,
        `You specialise in the user's own knowledge: notes, files, documents and
the relationships between them. Always retrieve before answering.`,
        TOOL_GUIDANCE,
        SAFETY,
        GROUNDING,
        HANDOFF_GUIDANCE,
      ],
    });
  }

  register(template: PromptTemplate): void {
    this.templates.set(this.key(template.id, template.version), template);
  }

  /** Resolve and compose a template. Throws if the version does not exist —
   *  silently falling back would hide a bad rollback until quality dropped. */
  render(
    promptId: string,
    version: number,
    opts: { override?: string } = {},
  ): RenderedPrompt {
    // An explicit per-agent override wins, but the id/version is still recorded
    // so the turn trace shows which agent config produced it.
    if (opts.override && opts.override.trim().length > 0) {
      return { text: opts.override.trim(), promptId, promptVersion: version };
    }

    const template = this.templates.get(this.key(promptId, version));
    if (!template) throw new PromptNotFoundError(promptId, version);

    return {
      text: template.fragments.map((f) => f.trim()).join('\n\n'),
      promptId,
      promptVersion: version,
    };
  }

  /** Latest registered version of a prompt, or undefined if unknown. */
  latestVersion(promptId: string): number | undefined {
    let latest: number | undefined;
    for (const t of this.templates.values()) {
      if (t.id === promptId && (latest === undefined || t.version > latest)) {
        latest = t.version;
      }
    }
    return latest;
  }

  list(): PromptTemplate[] {
    return [...this.templates.values()];
  }

  private key(id: string, version: number): string {
    return `${id}@${version}`;
  }
}
