/**
 * Hears the user call the robot ("Hi MindOS"), so talking needs no click.
 *
 * Listening happens on this computer only: Windows' own offline speech recogniser runs in a
 * small helper process, and nothing it hears is sent or stored. The helper runs only while the
 * robot is waiting to be called; during a conversation, while the robot is hidden or while the
 * screen is locked, it's stopped and the microphone is released.
 */
import { type ChildProcess, spawn } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { app } from 'electron';

/** What the helper prints when it's called. */
const WAKE_LINE = 'WAKE';
/** Wait before trying again when the helper stops by itself (no microphone, for example). */
const RETRY_MS = 30_000;

/**
 * The helper. Two grammars compete: the robot's names, and ordinary dictation, which wins for
 * everyday sentences and so keeps "Hi John" from waking the robot. A bare "hi" needs more
 * certainty than its name does. It ends by itself if the app is gone.
 *
 * Left alone, the recogniser silently drops matches it's unsure of, which with a South Asian
 * accent was about half the calls. So it reports them all and the thresholds here decide: in
 * recordings, calls scored 0.4 and up, and everyday speech and noise stayed below.
 *
 * No double quotes in here: the script travels as one command-line argument.
 */
function script(parentPid: number): string {
  return `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$engine = New-Object System.Speech.Recognition.SpeechRecognitionEngine ([Globalization.CultureInfo]'en-US')
$calls = New-Object System.Speech.Recognition.Choices
foreach ($name in 'mind O S', 'mindos', 'mind oss', 'minds') {
  foreach ($hi in 'hi', 'hey', 'hello', 'ok') { $calls.Add($hi + ' ' + $name) }
}
# How 'Hi Minds' is often heard. Not with 'ok': 'okay, mind it' is everyday speech.
foreach ($hi in 'hi', 'hey', 'hello') { $calls.Add($hi + ' mind') }
$calls.Add('mind O S'); $calls.Add('mindos'); $calls.Add('hi'); $calls.Add('hello')
$wake = New-Object System.Speech.Recognition.Grammar ($calls.ToGrammarBuilder())
$wake.Name = 'wake'
$engine.LoadGrammar($wake)
$engine.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))
$engine.UpdateRecognizerSetting('CFGConfidenceRejectionThreshold', 0)
$engine.SetInputToDefaultAudioDevice()
Register-ObjectEvent $engine SpeechRecognized -SourceIdentifier heard
$engine.RecognizeAsync([System.Speech.Recognition.RecognizeMode]::Multiple)
[Console]::Out.WriteLine('READY')
while (Get-Process -Id ${parentPid} -ErrorAction SilentlyContinue) {
  $event = Wait-Event -SourceIdentifier heard -Timeout 5
  if (-not $event) { continue }
  Remove-Event -EventIdentifier $event.EventIdentifier
  $result = $event.SourceEventArgs.Result
  $needed = if ($result.Text -in 'hi', 'hello') { 0.6 } else { 0.4 }
  if ($result.Grammar.Name -eq 'wake' -and $result.Confidence -ge $needed) {
    [Console]::Out.WriteLine('${WAKE_LINE}')
  }
}`;
}

/** Why the robot isn't listening for its name right now. */
export type WakePause = 'conversation' | 'hidden' | 'locked';

/** Runs the helper whenever the user allows it and nothing is in the way. */
export class WakeWord {
  private readonly file = join(app.getPath('userData'), 'wake-word.json');
  private readonly pauses = new Set<WakePause>();
  private allowed = true;
  private ready = false;
  private helper: ChildProcess | undefined;
  private retry: NodeJS.Timeout | undefined;

  /** @param onWake - Called when the user calls the robot. */
  constructor(private readonly onWake: () => void) {}

  /** Whether the user lets the robot listen for its name. */
  get enabled(): boolean {
    return this.allowed;
  }

  /** Load the user's choice (on unless they turned it off) and begin. */
  async start(): Promise<void> {
    try {
      const saved: unknown = JSON.parse(await readFile(this.file, 'utf8'));
      this.allowed = !(typeof saved === 'object' && saved !== null && 'enabled' in saved && saved.enabled === false);
    } catch {
      // Never changed, or unreadable: the default applies.
    }
    this.ready = true;
    this.update();
  }

  /** The user turned listening on or off in the menu. */
  setEnabled(enabled: boolean): void {
    this.allowed = enabled;
    void writeFile(this.file, JSON.stringify({ enabled })).catch(() => undefined);
    this.update();
  }

  /** Stop listening for a reason, or drop that reason. */
  pause(reason: WakePause, paused: boolean): void {
    if (paused) this.pauses.add(reason);
    else this.pauses.delete(reason);
    this.update();
  }

  /** Stop for good (the app is quitting). */
  stop(): void {
    this.ready = false;
    this.update();
  }

  private update(): void {
    const listen = this.ready && this.allowed && this.pauses.size === 0 && process.platform === 'win32';
    if (listen) {
      this.launch();
      return;
    }
    clearTimeout(this.retry);
    this.retry = undefined;
    const helper = this.helper;
    this.helper = undefined;
    helper?.kill();
  }

  private launch(): void {
    if (this.helper || this.retry) return;
    // Windows PowerShell ships with Windows and carries System.Speech; PowerShell 7 doesn't.
    const powershell = join(
      process.env.SystemRoot ?? 'C:\\Windows',
      'System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    );
    const helper = spawn(powershell, ['-NoProfile', '-NonInteractive', '-Command', script(process.pid)], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    this.helper = helper;
    helper.stdout.setEncoding('utf8');
    let partial = '';
    helper.stdout.on('data', (chunk: string) => {
      const lines = (partial + chunk).split(/\r?\n/);
      partial = lines.pop() ?? '';
      // A helper that was just stopped may still have something to say.
      if (this.helper === helper && lines.includes(WAKE_LINE)) this.onWake();
    });
    const ended = (): void => {
      if (this.helper !== helper) return;
      this.helper = undefined;
      this.retry = setTimeout(() => {
        this.retry = undefined;
        this.update();
      }, RETRY_MS);
    };
    helper.on('error', ended);
    helper.on('exit', ended);
  }
}
