export const BOOTSTRAP_REPOSITORY = Symbol('BootstrapRepository');

export interface UserProfile {
  name: string | null;
  /** Free-form preferences from UserSettings.preferences. */
  preferences: Record<string, unknown>;
  locale: string;
}

export interface GraphHighlight {
  label: string;
  type: string;
  /** Edge count — used to pick what is worth mentioning. */
  degree: number;
}

/**
 * Everything the assistant needs to know before the user has said anything.
 *
 * Assembled in one round trip rather than four sequential ones: this sits
 * directly in front of the greeting, which is the first thing the user
 * experiences, so it is on the critical path for perceived startup latency.
 */
export interface SessionBootstrap {
  profile: UserProfile;
  /** Most connected graph nodes — the user's current centres of gravity. */
  highlights: GraphHighlight[];
  /** Rolling summary of the previous session, if there was one. */
  lastSummary: string | null;
  lastSessionEndedAt: Date | null;
  /** Highest-importance long-term memories, for the standing context block. */
  salientMemories: string[];
}

export interface BootstrapRepositoryPort {
  load(userId: string): Promise<SessionBootstrap>;
}
