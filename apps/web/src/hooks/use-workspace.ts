'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';

/** Which configuration popup is open. Only one at a time, by design. */
export type ConfigPanel =
  | 'mcp'
  | 'agent'
  | 'graph'
  | 'appearance'
  | 'shortcuts';

export interface GraphSettings {
  /** 0..100 — node repulsion strength. */
  repel: number;
  /** 0..100 — preferred edge length. */
  linkDistance: number;
  showLabels: boolean;
  animateEdges: boolean;
  /** Dot grid behind the graph — the only thing giving the canvas a sense of scale. */
  showGrid: boolean;
  /** 0..100 — how strongly that grid reads. */
  gridIntensity: number;
}

export interface AgentSettings {
  model: string;
  temperature: number;
  useRagByDefault: boolean;
  systemPrompt: string;
}

/**
 * Accents, applied by rewriting `--accent-hsl` and the `--primary*`/`--ring`
 * tokens derived from it.
 *
 * These are the *same* accent Mission Control uses, not a parallel scheme.
 * Before the HUD redesign these presets wrote a lime palette straight onto
 * `:root`, which — because the choice persists in localStorage and is applied
 * to the document element — would have re-tinted Mission Control lime the
 * moment someone opened the workspace once.
 *
 * Each is a hand-tuned set rather than a single hue rotation: the gradient end
 * (`primary2`) and the text that sits on top of the fill both need to hold
 * contrast, and a naive hue shift breaks that at the yellow end of the wheel.
 */
export const ACCENTS = {
  cyan: {
    label: 'Cyan',
    primary: '187 85% 53%',
    primary2: '199 89% 60%',
    foreground: '205 90% 6%',
    accent: '199 60% 18%',
    accentForeground: '199 95% 84%',
  },
  emerald: {
    label: 'Emerald',
    primary: '142 69% 58%',
    primary2: '160 64% 48%',
    foreground: '150 80% 6%',
    accent: '150 45% 15%',
    accentForeground: '142 69% 82%',
  },
  violet: {
    label: 'Violet',
    primary: '258 90% 76%',
    primary2: '271 81% 66%',
    foreground: '265 80% 8%',
    accent: '258 45% 20%',
    accentForeground: '258 90% 88%',
  },
  rose: {
    label: 'Rose',
    primary: '330 81% 71%',
    primary2: '340 82% 62%',
    foreground: '336 80% 8%',
    accent: '330 40% 19%',
    accentForeground: '330 81% 86%',
  },
} as const;

export type AccentKey = keyof typeof ACCENTS;

/** Guards against an accent key persisted by an older build of the app. */
function isAccentKey(value: unknown): value is AccentKey {
  return typeof value === 'string' && value in ACCENTS;
}

export interface AppearanceSettings {
  accent: AccentKey;
  /** 0..100 — how opaque frosted surfaces are. */
  glassOpacity: number;
}

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  accent: 'cyan',
  glassOpacity: 72,
};

export const DEFAULT_GRAPH_SETTINGS: GraphSettings = {
  repel: 35,
  linkDistance: 30,
  showLabels: true,
  animateEdges: true,
  showGrid: true,
  gridIntensity: 50,
};

export const DEFAULT_AGENT_SETTINGS: AgentSettings = {
  model: 'gemini-3.5-flash',
  temperature: 0.4,
  useRagByDefault: true,
  systemPrompt: '',
};

export interface WorkspaceState {
  sidebarOpen: boolean;
  toggleSidebar: () => void;

  activePanel: ConfigPanel | null;
  openPanel: (panel: ConfigPanel) => void;
  closePanel: () => void;

  graphSettings: GraphSettings;
  setGraphSettings: (patch: Partial<GraphSettings>) => void;

  agentSettings: AgentSettings;
  setAgentSettings: (patch: Partial<AgentSettings>) => void;

  appearance: AppearanceSettings;
  setAppearance: (patch: Partial<AppearanceSettings>) => void;
}

export const WorkspaceContext = createContext<WorkspaceState | null>(null);

export function useWorkspace(): WorkspaceState {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error('useWorkspace must be used within <WorkspaceProvider>');
  }
  return ctx;
}

const STORAGE_KEY = 'mindos:workspace';

interface PersistedState {
  sidebarOpen: boolean;
  graphSettings: GraphSettings;
  agentSettings: AgentSettings;
  appearance: AppearanceSettings;
}

/**
 * Builds the workspace state. View preferences persist to localStorage so the
 * layout survives a reload; they are deliberately client-only — nothing here is
 * shared across devices, unlike MCP servers which are stored in Postgres.
 */
export function useWorkspaceState(): WorkspaceState {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [activePanel, setActivePanel] = useState<ConfigPanel | null>(null);
  const [graphSettings, setGraph] = useState(DEFAULT_GRAPH_SETTINGS);
  const [agentSettings, setAgent] = useState(DEFAULT_AGENT_SETTINGS);
  const [appearance, setAppearanceState] = useState(DEFAULT_APPEARANCE);

  // Hydrate after mount — reading localStorage during render would break SSR.
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as Partial<PersistedState>;
      if (typeof saved.sidebarOpen === 'boolean') {
        setSidebarOpen(saved.sidebarOpen);
      }
      if (saved.graphSettings) {
        setGraph({ ...DEFAULT_GRAPH_SETTINGS, ...saved.graphSettings });
      }
      if (saved.agentSettings) {
        setAgent({ ...DEFAULT_AGENT_SETTINGS, ...saved.agentSettings });
      }
      if (saved.appearance) {
        const { accent, ...rest } = saved.appearance;
        setAppearanceState({
          ...DEFAULT_APPEARANCE,
          ...rest,
          // A retired accent (the workspace used to offer violet/cyan/rose)
          // would otherwise index ACCENTS to undefined on the next render.
          ...(isAccentKey(accent) ? { accent } : {}),
        });
      }
    } catch {
      /* corrupt or unavailable storage — fall back to defaults */
    }
  }, []);

  useEffect(() => {
    try {
      const payload: PersistedState = {
        sidebarOpen,
        graphSettings,
        agentSettings,
        appearance,
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      /* private mode / quota — preferences just won't persist */
    }
  }, [sidebarOpen, graphSettings, agentSettings, appearance]);

  // Appearance drives the CSS custom properties the whole UI reads from.
  useEffect(() => {
    const root = document.documentElement;
    const accent = ACCENTS[appearance.accent];
    // `--accent-hsl` is the root of the HUD's tint chain; the tokens below are
    // the workspace-era aliases that read from the same choice. Setting only
    // the aliases would leave Mission Control on its default cyan while the
    // workspace changed colour.
    root.style.setProperty('--accent-hsl', accent.primary);
    root.style.setProperty('--signal-hsl', accent.primary2);
    root.style.setProperty('--primary', accent.primary);
    root.style.setProperty('--primary-2', accent.primary2);
    root.style.setProperty('--primary-foreground', accent.foreground);
    root.style.setProperty('--ring', accent.primary);
    // `--success` deliberately stays green. It used to follow the accent, which
    // only worked while the accent *was* green — with a cyan or violet accent a
    // "connected" indicator would stop reading as a success state at all.
    root.style.setProperty('--accent', accent.accent);
    root.style.setProperty('--accent-foreground', accent.accentForeground);
    root.style.setProperty(
      '--glass-alpha',
      String(appearance.glassOpacity / 100),
    );
  }, [appearance]);

  const setGraphSettings = useCallback(
    (patch: Partial<GraphSettings>) =>
      setGraph((prev) => ({ ...prev, ...patch })),
    [],
  );

  const setAgentSettings = useCallback(
    (patch: Partial<AgentSettings>) =>
      setAgent((prev) => ({ ...prev, ...patch })),
    [],
  );

  const setAppearance = useCallback(
    (patch: Partial<AppearanceSettings>) =>
      setAppearanceState((prev) => ({ ...prev, ...patch })),
    [],
  );

  const toggleSidebar = useCallback(() => setSidebarOpen((v) => !v), []);
  const openPanel = useCallback((panel: ConfigPanel) => setActivePanel(panel), []);
  const closePanel = useCallback(() => setActivePanel(null), []);

  return useMemo(
    () => ({
      sidebarOpen,
      toggleSidebar,
      activePanel,
      openPanel,
      closePanel,
      graphSettings,
      setGraphSettings,
      agentSettings,
      setAgentSettings,
      appearance,
      setAppearance,
    }),
    [
      sidebarOpen,
      toggleSidebar,
      activePanel,
      openPanel,
      closePanel,
      graphSettings,
      setGraphSettings,
      agentSettings,
      setAgentSettings,
      appearance,
      setAppearance,
    ],
  );
}
