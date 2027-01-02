// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The state of one session settings form: what
// the user changed (`saved`), what the form shows (`values`), and the edits
// the form makes to both. No DOM and no React: SessionConfigForm.tsx draws it.
import * as SessionConfig from '../../../../shared/src/session-config';
import type { Field } from '../../../../shared/src/session-config';

export type Values = Record<string, unknown>;

/** What the form is mounted with. */
export interface FormOptions {
  runtime: string;
  defaults?: Values | null;
  overrides?: unknown;
  /** Show, per setting, whether it follows the folder's default. */
  inherit?: boolean;
  /** Hide the settings only a new session reads. */
  resume?: boolean;
  /** Keys of settings the caller does not offer. */
  without?: readonly string[];
  /** Called with a copy of the changed settings after every edit. */
  onChange?: (saved: Values) => void;
}

/** What mount() gives back. */
export interface FormHandle {
  getOverrides(): Values;
  getOptions(): Values;
}

export class FormModel implements FormHandle {
  readonly runtime: string;
  readonly inherit: boolean;
  readonly fields: Field[];
  /** The settings the user changed (own keys only). */
  saved: Values;
  /** What each setting shows now. */
  values: Values;
  /** What each setting showed when the form opened (the markup's initial values). */
  readonly initial: Values;
  /** The optional settings without a value wait behind "More options". */
  readonly behindMore: ReadonlySet<string>;
  readonly tucked: Field[];
  readonly visible: Field[];
  private readonly defaults: Values | null | undefined;
  private readonly onChange: (saved: Values) => void;
  /** What was changed when "Dangerous Skip" was pressed. One the form opened with has no mode before it: the CLI's own. */
  private beforeSkip: Values = { dangerouslySkipPermissions: false, permissionMode: null };
  private version = 0;
  private readonly listeners = new Set<() => void>();

  /** Throws what SessionConfig throws for overrides it does not accept. */
  constructor(options: FormOptions) {
    const { runtime, defaults = {}, overrides = {}, inherit = false, resume = false, without = [], onChange = () => {} } = options;
    this.runtime = runtime;
    this.defaults = defaults;
    this.inherit = inherit;
    this.onChange = onChange;
    this.saved = SessionConfig.normalizeOverrides(runtime, overrides);
    this.values = SessionConfig.resolveOptions(runtime, defaults, this.saved);
    this.initial = { ...this.values };
    this.fields = SessionConfig.fieldsFor(runtime).filter((f) => !f.hidden && !(resume && f.newOnly) && !without.includes(f.key));
    // Revealing them is one-way, so a field typed into can never be tucked away again.
    this.behindMore = new Set(SessionConfig.fieldsBehindMore(runtime, this.values));
    this.tucked = this.fields.filter((f) => this.behindMore.has(f.key));
    this.visible = this.fields.filter((f) => !this.behindMore.has(f.key));
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getVersion = (): number => this.version;

  /** Tell the drawing the state changed, then tell the caller (onChange gets a copy of what was changed). */
  changed(): void {
    this.version++;
    for (const listener of [...this.listeners]) listener();
    this.onChange({ ...this.saved });
  }

  /** The keys one row owns: a permission row owns the skip flag too. */
  keys(field: Field): string[] {
    return field.type === 'permission' ? [field.key, 'dangerouslySkipPermissions'] : [field.key];
  }

  /** Has the user set the row (so "Use folder default" is offered)? */
  isCustom(field: Field): boolean {
    return this.keys(field).some((key) => SessionConfig.own(this.saved, key));
  }

  /** A permission button was pressed: 'dangerous-skip' (again: it is taken off), a mode, or '' for Default. */
  pickPermission(mode: string): void {
    const isSkip = mode === 'dangerous-skip';
    if (isSkip && this.values.dangerouslySkipPermissions) this.takeSkipOff();
    else {
      if (isSkip) this.beforeSkip = { ...this.saved };
      this.saved.dangerouslySkipPermissions = isSkip;
      this.saved.permissionMode = isSkip ? null : mode || null;
    }
    this.values = SessionConfig.resolveOptions(this.runtime, this.defaults, this.saved);
    this.changed();
  }

  /** The row is again as it was before the skip: on the mode it had, or following its folder. */
  private takeSkipOff(): void {
    for (const key of ['permissionMode', 'dangerouslySkipPermissions']) {
      if (SessionConfig.own(this.beforeSkip, key)) this.saved[key] = this.beforeSkip[key];
      else Reflect.deleteProperty(this.saved, key);
    }
  }

  /** "Use folder default": forget the row's own values. The caller shows the new value, then calls changed(). */
  forget(field: Field): void {
    for (const key of this.keys(field)) Reflect.deleteProperty(this.saved, key);
    this.values = SessionConfig.resolveOptions(this.runtime, this.defaults, this.saved);
  }

  /** The user typed, picked or ticked. */
  input(field: Field, value: string | boolean): void {
    this.saved[field.key] = value;
    this.values[field.key] = value;
    this.changed();
  }

  getOverrides(): Values {
    return SessionConfig.normalizeOverrides(this.runtime, this.saved);
  }

  getOptions(): Values {
    return SessionConfig.resolveOptions(this.runtime, this.defaults, this.saved);
  }
}
