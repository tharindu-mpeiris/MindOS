/**
 * Every user-facing string, in one place, ready for translation.
 */
export const strings = {
  robot: {
    label: 'Talk to MindOS',
    firstLaunch: "Hi, I'm MindOS. Click me to talk.",
    unavailable: "Voice isn't available right now. Try again shortly.",
    agentMissing: "I couldn't connect just now. Click me to try again.",
    micBlocked: 'I need your microphone to hear you. Allow it in Windows settings.',
    signInNeeded: (reason: string) =>
      `You need to sign in first to ${reason}. Shall I open the sign-in window?`,
    noProblem: 'No problem. Just ask whenever you want.',
    signInCancelled: "Sign-in didn't finish. Ask again whenever you want.",
    signedIn: (name?: string) => (name ? `You're signed in, ${name}.` : "You're signed in."),
    hiddenHint: 'Press Ctrl+Shift+M to bring me back.',
    yes: 'Yes',
    notNow: 'Not now',
  },
  signIn: {
    title: 'Sign in to MindOS',
    reason: (reason: string) => `Sign in to ${reason}.`,
    generic: 'Sign in to save your settings.',
    continueWith: (provider: string) => `Continue with ${provider}`,
    waiting: 'Finish signing in in your browser…',
    noProviders: 'Sign-in isn’t set up on this server yet.',
    failed: 'Sign-in could not be completed. Try again.',
    cancel: 'Cancel',
  },
  modelConfig: {
    title: 'AI settings',
    intro: 'Choose which AI MindOS talks with. Changes apply from your next conversation.',
    provider: 'Provider',
    providers: { gemini: 'Google Gemini', anthropic: 'Anthropic Claude' },
    apiKey: 'API key',
    keyHint: { gemini: 'Starts with “AIza”.', anthropic: 'Starts with “sk-ant-”.' },
    keyFormat: "That doesn't look like a key for this provider.",
    loadModels: 'Load models',
    loading: 'Loading models…',
    model: 'Model',
    chooseModel: 'Choose a model',
    noModels: 'No chat models are available with this key.',
    save: 'Save',
    saving: 'Saving…',
    cancel: 'Cancel',
    saved: 'Saved. MindOS will use it from your next conversation.',
    retry: 'Retry',
  },
} as const;
