/** Query keys for the voice feature, built from one factory so invalidations always match. */
export const voiceKeys = {
  all: ['voice'] as const,

  /** Whether the server offers voice. */
  availability: () => [...voiceKeys.all, 'availability'] as const,
} as const;
