'use client';

import {
  Keyboard,
  Network,
  Palette,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import { Button } from '@/components/atoms/button';
import { Input } from '@/components/atoms/input';
import { Kbd } from '@/components/atoms/kbd';
import { Select } from '@/components/atoms/select';
import { Slider } from '@/components/atoms/slider';
import { Switch } from '@/components/atoms/switch';
import { Textarea } from '@/components/atoms/textarea';
import { Field } from '@/components/molecules/field';
import { HudPanel } from '@/components/molecules/hud-panel';
import { Modal } from '@/components/molecules/modal';
import {
  ACCENTS,
  DEFAULT_GRAPH_SETTINGS,
  type AccentKey,
  type AgentSettings,
  type AppearanceSettings,
  type GraphSettings,
} from '@/hooks/use-workspace';
import { cn } from '@/lib/utils';

/** Label + control row used across the settings panels. */
function ToggleRow({
  title,
  description,
  checked,
  onChange,
}: {
  title: string;
  description: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 border-t border-white/5 py-3 first:border-0 first:pt-0">
      <div className="space-y-0.5">
        <p className="text-xs font-medium">{title}</p>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      <Switch label={title} checked={checked} onCheckedChange={onChange} />
    </div>
  );
}

function SliderRow({
  title,
  description,
  value,
  suffix,
  onChange,
}: {
  title: string;
  description: string;
  value: number;
  suffix?: string;
  onChange: (value: number) => void;
}) {
  return (
    <div className="space-y-2 border-t border-white/5 py-3 first:border-0 first:pt-0">
      <div className="flex items-baseline justify-between gap-4">
        <p className="text-xs font-medium">{title}</p>
        <span className="text-xs tabular-nums text-muted-foreground">
          {value}
          {suffix}
        </span>
      </div>
      <Slider label={title} value={value} onValueChange={onChange} />
      <p className="text-xs text-muted-foreground">{description}</p>
    </div>
  );
}

// ── Agent ────────────────────────────────────────────────────────────────────

// Gemini only. `flash` is the default for its free-tier RPM allowance;
// `flash-lite` trades quality for a larger quota, `pro` the reverse.
const MODELS = ['gemini-3.5-flash', 'gemini-3.5-flash-lite', 'gemini-3.5-pro'];

export function AgentSettingsPanel({
  open,
  onClose,
  settings,
  onChange,
}: {
  open: boolean;
  onClose: () => void;
  settings: AgentSettings;
  onChange: (patch: Partial<AgentSettings>) => void;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Agent settings"
      description="How the assistant reasons and what it grounds answers in."
      icon={<SlidersHorizontal className="h-4 w-4" />}
      footer={<Button onClick={onClose}>Done</Button>}
    >
      <div className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Model">
            <Select
              value={settings.model}
              onChange={(e) => onChange({ model: e.target.value })}
            >
              {MODELS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </Select>
          </Field>

          <Field
            label="Temperature"
            hint="Lower is more focused, higher more exploratory."
          >
            <Input
              type="number"
              min={0}
              max={2}
              step={0.1}
              value={settings.temperature}
              onChange={(e) =>
                onChange({ temperature: Number(e.target.value) })
              }
            />
          </Field>
        </div>

        <Field
          label="System prompt"
          hint="Prepended to every conversation. Leave empty for the MindOS default."
        >
          <Textarea
            rows={4}
            value={settings.systemPrompt}
            placeholder="You are MindOS, the user's AI second brain…"
            onChange={(e) => onChange({ systemPrompt: e.target.value })}
          />
        </Field>

        <HudPanel corners={[]} padded={false} className="px-4 py-1">
          <ToggleRow
            title="Ground answers by default"
            description="New conversations start with knowledge retrieval enabled."
            checked={settings.useRagByDefault}
            onChange={(useRagByDefault) => onChange({ useRagByDefault })}
          />
        </HudPanel>
      </div>
    </Modal>
  );
}

// ── Graph ────────────────────────────────────────────────────────────────────

export function GraphSettingsPanel({
  open,
  onClose,
  settings,
  onChange,
}: {
  open: boolean;
  onClose: () => void;
  settings: GraphSettings;
  onChange: (patch: Partial<GraphSettings>) => void;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Graph settings"
      description="Tune the force simulation and what the canvas renders."
      icon={<Network className="h-4 w-4" />}
      footer={
        <>
          <Button
            variant="ghost"
            onClick={() => onChange(DEFAULT_GRAPH_SETTINGS)}
          >
            <RotateCcw className="h-4 w-4" />
            Reset
          </Button>
          <Button onClick={onClose}>Done</Button>
        </>
      }
    >
      <HudPanel corners={[]} padded={false} className="px-4 py-1">
        <SliderRow
          title="Repulsion"
          description="How strongly nodes push each other apart."
          value={settings.repel}
          onChange={(repel) => onChange({ repel })}
        />
        <SliderRow
          title="Link distance"
          description="Preferred length of the edges between connected nodes."
          value={settings.linkDistance}
          onChange={(linkDistance) => onChange({ linkDistance })}
        />
        <ToggleRow
          title="Show labels"
          description="Draw node names once you zoom past the threshold."
          checked={settings.showLabels}
          onChange={(showLabels) => onChange({ showLabels })}
        />
        <ToggleRow
          title="Animate edges"
          description="Trace particles along the edges of the focused node."
          checked={settings.animateEdges}
          onChange={(animateEdges) => onChange({ animateEdges })}
        />
        <ToggleRow
          title="Show grid"
          description="A dot grid behind the canvas, so panning reads as movement."
          checked={settings.showGrid}
          onChange={(showGrid) => onChange({ showGrid })}
        />
        {settings.showGrid && (
          <SliderRow
            title="Grid intensity"
            description="How present that grid is behind the graph."
            value={settings.gridIntensity}
            suffix="%"
            onChange={(gridIntensity) => onChange({ gridIntensity })}
          />
        )}
      </HudPanel>
    </Modal>
  );
}

// ── Appearance ───────────────────────────────────────────────────────────────

export function AppearancePanel({
  open,
  onClose,
  settings,
  onChange,
}: {
  open: boolean;
  onClose: () => void;
  settings: AppearanceSettings;
  onChange: (patch: Partial<AppearanceSettings>) => void;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Appearance"
      description="MindOS Agent is a dark-only workspace — these tune its character."
      icon={<Palette className="h-4 w-4" />}
      footer={<Button onClick={onClose}>Done</Button>}
    >
      <div className="space-y-5">
        <div className="space-y-2">
          <p className="text-xs font-medium">Accent</p>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Accent color">
            {(Object.keys(ACCENTS) as AccentKey[]).map((key) => {
              const accent = ACCENTS[key];
              const selected = settings.accent === key;
              return (
                <button
                  key={key}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => onChange({ accent: key })}
                  className={cn(
                    'flex items-center gap-2 rounded-lg border px-3 py-2 text-xs transition-colors',
                    selected
                      ? 'border-white/25 bg-white/8 text-foreground'
                      : 'border-white/10 text-muted-foreground hover:bg-white/5',
                  )}
                >
                  <span
                    className="h-3 w-3 rounded-full"
                    style={{
                      backgroundImage: `linear-gradient(135deg, hsl(${accent.primary}), hsl(${accent.primary2}))`,
                    }}
                    aria-hidden
                  />
                  {accent.label}
                </button>
              );
            })}
          </div>
        </div>

        <HudPanel corners={[]} padded={false} className="px-4 py-1">
          <SliderRow
            title="Glass opacity"
            description="How much the workspace shows through floating panels."
            value={settings.glassOpacity}
            suffix="%"
            onChange={(glassOpacity) => onChange({ glassOpacity })}
          />
        </HudPanel>

        <p className="text-xs text-muted-foreground">
          Motion follows your system&apos;s reduced-motion preference
          automatically.
        </p>
      </div>
    </Modal>
  );
}

// ── Shortcuts ────────────────────────────────────────────────────────────────

const SHORTCUTS: { keys: string[]; action: string }[] = [
  { keys: ['⌘', 'B'], action: 'Toggle chat sidebar' },
  { keys: ['⌘', 'K'], action: 'New conversation' },
  { keys: ['⌘', ','], action: 'Open MCP servers' },
  { keys: ['Esc'], action: 'Close dialog or deselect node' },
  { keys: ['Enter'], action: 'Send message' },
  { keys: ['Shift', 'Enter'], action: 'New line in message' },
  { keys: ['Drag'], action: 'Move and pin a graph node' },
  { keys: ['Scroll'], action: 'Zoom the graph' },
];

export function ShortcutsPanel({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Keyboard shortcuts"
      icon={<Keyboard className="h-4 w-4" />}
      footer={<Button onClick={onClose}>Done</Button>}
    >
      <ul className="divide-y divide-white/5">
        {SHORTCUTS.map((s) => (
          <li
            key={s.action}
            className="flex items-center justify-between gap-4 py-2.5"
          >
            <span className="text-sm text-muted-foreground">{s.action}</span>
            <span className="flex shrink-0 items-center gap-1">
              {s.keys.map((k) => (
                <Kbd key={k}>{k}</Kbd>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
