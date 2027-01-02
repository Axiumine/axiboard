// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The computer's microphone for the rest of the app: the settings turn on its
// global shortcut and always listening, the pages open it to dictate, and what
// was a command goes to whoever carries out commands. Without a downloaded
// engine nothing of it is on, and no window is made.
//
// Always listening never waits for an engine: whatever brings one later, a
// paired phone too, would open the microphone with nobody at the computer. It
// is turned off once its engine is known to be missing, or is there only after
// it was not, and only the user, at the computer, turns it on again.
import type { Rectangle } from 'electron';
import type { DictationRequest, ListeningNow } from '../../common/ipc/listening-api';
import type { VoiceChoices } from '../../common/voice-choices';
import { mayHear, wordsFor } from './access';
import type { AccessDeps } from './access';
import { AwayWatch } from './away-watch';
import { Dictations } from './dictations';
import type { DictationPage } from './dictations';
import { VoiceShortcut } from './global-shortcut';
import type { SystemShortcuts } from './global-shortcut';
import { putInSession } from './in-session';
import type { InSessionDeps, PutDone } from './in-session';
import { Listener } from './listener';
import type { Away, VoiceCommand } from './listener';
import { LockWatch } from './lock-watch';
import type { HeardMeanwhile } from './name-watch';
import type { EngineState, SpeechAtRest } from '../speech/service';
import type { OpenEngine } from './take';
import { ListeningWindow } from './window';
import type { ListeningWindowDeps } from './window';

export interface ListeningServiceDeps extends AccessDeps, Omit<ListeningWindowDeps, 'onGone' | 'platform'> {
  speech: { open: OpenEngine; engineState: () => Promise<EngineState>; atRest: () => Pick<SpeechAtRest, 'first'>; warmUp: () => Promise<void> };
  globalShortcut: SystemShortcuts;
  powerMonitor: { on(event: string, listener: () => void): unknown };
  /** Whether the screen is locked, where the system does not say so by itself. */
  isLocked: (() => Promise<boolean>) | null;
  isWayland: boolean;
  choices: () => VoiceChoices;
  /** The user closed the microphone: always listening is over until they turn it on again. */
  turnOffAlways: () => void;
  /** Always listening is over because its engine is not there, which the user is told. */
  giveUpAlways: () => Promise<void>;
  inSession: InSessionDeps;
  /** Every page of the app is told. */
  broadcast: (channel: string, value: unknown) => void;
  /** This computer opens no microphone (Axiboard Server). The settings are read and kept as everywhere. */
  noMicrophone?: boolean;
}

const NO_ENGINE = 'Download an engine first, in Settings › Voice.';
const NO_MICROPHONE = 'A server opens no microphone: dictate from a paired phone.';
const ALWAYS_IS_OFF = 'Always listening is off: its engine was not ready.';
/** The microphone may be open for so long without its sign. */
const SIGN_EVERY_MS = 500;
/** What the system says when nobody is in front of the computer any more, and when they are back. */
const AWAY: readonly { why: Away; from: string; to: string }[] = [
  { why: 'locked', from: 'lock-screen', to: 'unlock-screen' },
  { why: 'asleep', from: 'suspend', to: 'resume' },
];

export class ListeningService {
  private readonly deps: ListeningServiceDeps;
  private readonly window: ListeningWindow;
  private readonly listener: Listener;
  private readonly shortcut: VoiceShortcut;
  private readonly dictations: Dictations;
  /** Of what no event tells: the sign out of sight and, on Linux, the lock of the screen. */
  private readonly awayWatches: readonly AwayWatch[];
  /** The engine as it was seen last; null until it is looked for. */
  private engine: EngineState | null = null;
  private toDownload: ListeningNow['toDownload'] = null;
  /** As the settings have it, once they are read. */
  private dictation: ListeningNow['dictation'] = { hasButton: false, isLive: false };
  /** The user turned always listening on, or off, and that is not carried out yet. */
  private isAsked = false;
  private isWanted = false;
  private isGivingUp = false;
  /** Of the settings that are being read: the last one counts. */
  private turn = 0;
  private carryOut: (command: VoiceCommand) => void = () => {};
  private readonly watchers = new Set<(now: ListeningNow) => void>();
  /** What everybody was told last, but how loud it was. */
  private told = '';

  constructor(deps: ListeningServiceDeps) {
    this.deps = deps;
    this.window = new ListeningWindow({
      ...deps,
      onGone: () => {
        this.listener.lost('The page of the microphone stopped.');
      },
    });
    this.listener = new Listener({
      microphone: {
        open: () => {
          void this.openMicrophone();
        },
        close: () => {
          this.closeMicrophone();
        },
      },
      open: (request) => deps.speech.open(request),
      onCommand: (command) => {
        this.carryOut(command);
      },
      onState: () => {
        this.tell();
      },
      onLevel: () => {
        this.tellLevel();
      },
    });
    this.shortcut = new VoiceShortcut({
      system: deps.globalShortcut,
      isWayland: deps.isWayland,
      platform: deps.platform,
      onPress: () => {
        this.openCommand();
      },
    });
    this.dictations = new Dictations({ listener: this.listener, inSession: deps.inSession });
    const away =
      (why: Away) =>
      (isAway: boolean): void => {
        this.listener.setAway(why, isAway);
      };
    const sign = new AwayWatch({ everyMs: SIGN_EVERY_MS, isAway: () => Promise.resolve(this.window.isUnseen()), onChange: away('unseen') });
    this.awayWatches = deps.isLocked ? [sign, new LockWatch({ isLocked: deps.isLocked, onChange: away('locked') })] : [sign];
  }

  private get hasEngine(): boolean {
    return this.engine === 'ready';
  }

  private get mayListen(): boolean {
    return this.hasEngine && !this.deps.noMicrophone;
  }

  get now(): ListeningNow {
    return { state: this.listener.state, shortcut: this.shortcut.state, hasEngine: this.hasEngine, toDownload: this.toDownload, dictation: this.dictation };
  }

  /** Once Electron is ready. */
  start(): void {
    for (const { why, from, to } of AWAY) {
      this.deps.powerMonitor.on(from, () => {
        this.listener.setAway(why, true);
      });
      this.deps.powerMonitor.on(to, () => {
        this.listener.setAway(why, false);
      });
    }
    void this.settle();
  }

  /** The one who carries out what is said as a command. */
  onCommand(carryOut: (command: VoiceCommand) => void): void {
    this.carryOut = carryOut;
  }

  /** While Axiboard does something that a word must be able to stop. Only always listening hears: it opens no microphone by itself. */
  during(hear: (said: HeardMeanwhile) => void): () => void {
    return this.listener.during(hear);
  }

  onChange(watcher: (now: ListeningNow) => void): () => void {
    this.watchers.add(watcher);
    return () => {
      this.watchers.delete(watcher);
    };
  }

  /** What the global shortcut does: open for a command, or end the one that is being said. */
  openCommand(): void {
    if (this.canOpen()) this.listener.openCommand();
  }

  dictate(page: DictationPage, request: DictationRequest): number | null {
    return this.canOpen() ? this.dictations.start(page, request) : null;
  }

  endDictation(page: unknown, id: unknown): void {
    this.dictations.finish(page, id);
  }

  /** The user closes the microphone, whoever has it. */
  close(): void {
    this.listener.close();
    if (!this.deps.choices().isAlwaysListening) return;
    this.listener.setAlways(false);
    this.deps.turnOffAlways();
  }

  /** Before a paired phone changes the engines: always listening that does not hear now will not begin with what the phone brings. */
  async keepClosed(): Promise<void> {
    if (!this.deps.choices().isAlwaysListening) return;
    // As the app starts nobody has looked yet.
    const engine = this.engine ?? (await this.deps.speech.engineState());
    if (engine !== 'ready') await this.giveUpAlways();
  }

  putInSession(sessionId: string, text: string): Promise<PutDone> {
    return putInSession(this.deps.inSession, sessionId, text);
  }

  /** Where the sign of the microphone is on the screen, or null while there is none. */
  bounds(): Rectangle | null {
    return this.window.bounds();
  }

  /** The settings of the voice changed (`changed`: their keys), or its engines. */
  async settingsChanged(changed: readonly string[]): Promise<void> {
    // By the user, here or from a device of theirs.
    if (changed.includes('voiceAlwaysListening')) this.isAsked = true;
    if (changed.includes('voiceMicrophone') && this.isWanted) this.window.want(true, this.deps.choices().microphone);
    await this.settle();
    if (!changed.includes('voiceEngine') && !changed.includes('voiceLanguage')) return;
    this.listener.refresh();
    if (this.hasEngine) await this.deps.speech.warmUp();
  }

  // --- The page that has the microphone ---

  isPage(sender: unknown): boolean {
    return this.window.isPage(sender);
  }

  get wanted(): ListeningWindow['wanted'] {
    return this.window.wanted;
  }

  heard(samples: Float32Array): void {
    this.listener.heard(samples);
  }

  lost(why: unknown): void {
    this.listener.lost(wordsFor(why, this.deps.platform));
  }

  devicesChanged(): void {
    this.listener.retry();
  }

  dispose(): void {
    this.turn += 1;
    for (const watch of this.awayWatches) watch.stop();
    this.shortcut.set('');
    this.listener.dispose();
    this.window.dispose();
  }

  private canOpen(): boolean {
    if (!this.mayListen) this.listener.refuse(this.deps.noMicrophone ? NO_MICROPHONE : NO_ENGINE);
    return this.mayListen;
  }

  private async settle(): Promise<void> {
    this.turn += 1;
    const { turn } = this;
    const engine = await this.deps.speech.engineState();
    if (turn !== this.turn) return;
    const mayBeAlways = this.look(engine);
    const { shortcut, isAlwaysListening, dictation } = this.deps.choices();
    this.dictation = dictation;
    this.shortcut.set(this.mayListen ? shortcut : '');
    if (this.shortcut.state.isOn) this.window.prepare();
    this.listener.setAlways(mayBeAlways && !this.deps.noMicrophone && isAlwaysListening);
    if (isAlwaysListening && !mayBeAlways && engine !== 'unknown') await this.giveUpAlways();
  }

  /** Takes the engine as it is now, and gives whether always listening may hear with it: not with one that was not there until now, unless the user just asked. */
  private look(engine: EngineState): boolean {
    const isLate = this.engine !== null && !this.hasEngine && !this.isAsked;
    this.engine = engine;
    this.toDownload = this.deps.speech.atRest().first;
    this.isAsked = false;
    return this.hasEngine && !isLate;
  }

  /** Once, while the setting is being saved. */
  private async giveUpAlways(): Promise<void> {
    if (this.isGivingUp) return;
    this.isGivingUp = true;
    this.listener.refuse(ALWAYS_IS_OFF);
    try {
      await this.deps.giveUpAlways();
    } finally {
      this.isGivingUp = false;
    }
  }

  private async openMicrophone(): Promise<void> {
    this.isWanted = true;
    for (const watch of this.awayWatches) watch.follow(true);
    const isAllowed = await mayHear(this.deps);
    // Closed while the system was asking.
    if (!this.isStillWanted()) return;
    if (isAllowed) {
      this.window.want(true, this.deps.choices().microphone);
      this.tell();
    } else this.lost('denied');
  }

  private isStillWanted(): boolean {
    return this.isWanted;
  }

  private closeMicrophone(): void {
    this.isWanted = false;
    for (const watch of this.awayWatches) watch.follow(false);
    this.window.want(false, this.deps.choices().microphone);
  }

  private tell(): void {
    const { now } = this;
    this.window.show(now.state);
    const told = JSON.stringify({ ...now, state: { ...now.state, level: 0 } });
    if (told === this.told) return;
    this.told = told;
    this.deps.broadcast('listening-changed', now);
    for (const watcher of this.watchers) watcher(now);
  }

  /** Ten times a second: only for those who show it. */
  private tellLevel(): void {
    const { now } = this;
    this.window.tell('listening-changed', now);
    this.dictations.tellTries('listening-changed', now);
  }
}
