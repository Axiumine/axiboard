// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › CLIs & sessions › Who does the work: a provider, a model and an effort for
// reasoning and for the sessions started for the user (settings-work.ts has the
// fields and their rules). Each change is saved at once.
import * as React from 'react';
import { CODEX_EFFORTS } from '../../../../shared/src/session-config';
import { WORK_FIELDS, workChoice, type WorkChoice, type WorkRole } from '../../../../shared/src/settings-work';
import { workOptions, type CliChoices } from '../../../../shared/src/cli-choices';
import { present } from '../../../common/present';
import { AllowedThinkers } from './AllowedThinkers';
import { FieldNote } from './FieldNote';
import type { FieldState } from './field-state';
import { useTabSeen } from './first-view';
import { isOff, problemsOf, useCliChoices, useWorkSettings, type ListedHarness, type SaveWork, type WorkSettings } from './who-works';

/** What an empty name shows: an example where there is no list to pick from. */
const EXAMPLES: Readonly<Record<string, string>> = { local: 'qwen3.5:4b-q4_K_M', opencode: 'provider/model' };

/** The choice that turns the list into a field to write a name in. No name of a model has a space. */
const OTHER = 'another name';

interface WrittenNameProps {
  label: string;
  value: string;
  example: string;
  isAsked: boolean;
  save: (value: string) => void;
  done: () => void;
}

/** A name that is written: saved when the field is left, or with Enter. `isAsked` when it took the place of a list. */
function WrittenName({ label, value, example, isAsked, save, done }: Readonly<WrittenNameProps>): React.ReactElement {
  const [typed, setTyped] = React.useState<string | null>(null);
  const end = (): void => {
    done();
    if (typed === null) return;
    setTyped(null);
    if (typed.trim() !== value) save(typed.trim());
  };
  return (
    <label className="sv-work-part">
      <span>{label}</span>
      <input
        type="text"
        className="settings-input"
        placeholder={example}
        spellCheck={false}
        autoComplete="off"
        value={typed ?? value}
        autoFocus={isAsked}
        onFocus={(event) => {
          event.target.select();
        }}
        onChange={(event) => {
          setTyped(event.target.value);
        }}
        onBlur={end}
        onKeyDown={(event) => {
          if (event.key === 'Enter') end();
        }}
      />
    </label>
  );
}

interface NamePartProps {
  label: string;
  value: string;
  example: string;
  names: readonly string[];
  save: (value: string) => void;
}

/**
 * A name picked among all there are, or written. It is not a field with
 * suggestions: that one shows only the names like the one already in it.
 */
function NamePart({ label, value, example, names, save }: Readonly<NamePartProps>): React.ReactElement {
  const [isAsked, setAsked] = React.useState(false);
  if (isAsked || !names.length) {
    return (
      <WrittenName
        label={label}
        value={value}
        example={example}
        isAsked={isAsked}
        save={save}
        done={() => {
          setAsked(false);
        }}
      />
    );
  }
  const listed = ['', ...names];
  const pick = (next: string): void => {
    if (next === OTHER) setAsked(true);
    else save(next);
  };
  return (
    <label className="sv-work-part">
      <span>{label}</span>
      <select
        className="settings-select"
        value={value}
        onChange={(event) => {
          pick(event.target.value);
        }}
      >
        {(listed.includes(value) ? listed : [...listed, value]).map((name) => (
          <option key={name} value={name}>
            {name || 'Default'}
          </option>
        ))}
        <option value={OTHER}>Other…</option>
      </select>
    </label>
  );
}

const effortLabel = (effort: string): string => CODEX_EFFORTS.find(({ value }) => value === effort)?.label ?? effort;

/** The efforts there are to choose from, with the saved one even when it is no longer among them. */
function EffortPart({ value, efforts, save }: Readonly<{ value: string; efforts: readonly string[]; save: (value: string) => void }>): React.ReactElement {
  const listed = ['', ...efforts];
  return (
    <label className="sv-work-part">
      <span>Effort</span>
      <select
        className="settings-select"
        value={value}
        onChange={(event) => {
          save(event.target.value);
        }}
      >
        {(listed.includes(value) ? listed : [...listed, value]).map((effort) => (
          <option key={effort} value={effort}>
            {effortLabel(effort)}
          </option>
        ))}
      </select>
    </label>
  );
}

interface RoleProps {
  role: WorkRole;
  choice: WorkChoice;
  clis: readonly CliChoices[];
  save: SaveWork;
}

/** The model and the effort, as far as the chosen provider has them. */
function ModelAndEffort({ role, choice: { provider, model, effort }, clis, save }: Readonly<RoleProps>): React.ReactElement | null {
  if (!provider) return null;
  const slot = `${role}Provider`;
  const { models, efforts } = workOptions(clis, provider, model);
  const saveEffort = (next: string): void => {
    save(slot, { [`${role}Effort`]: next });
  };
  const saveModel = (next: string): void => {
    // An effort the new model does not take goes back to the default with it.
    const taken = workOptions(clis, provider, next).efforts;
    save(slot, { [`${role}Model`]: next, ...(effort && taken && !taken.includes(effort) ? { [`${role}Effort`]: '' } : {}) });
  };
  return (
    <>
      <NamePart key={provider} label="Model" value={model} example={EXAMPLES[provider] ?? 'Default'} names={models} save={saveModel} />
      {efforts?.length ? <EffortPart value={effort} efforts={efforts} save={saveEffort} /> : null}
      {efforts === null && model ? <NamePart key={model} label="Effort" value={effort} example="Default" names={[]} save={saveEffort} /> : null}
    </>
  );
}

function RoleField({ fields, ...props }: Readonly<RoleProps & { fields: FieldState }>): React.ReactElement {
  const { role, choice, clis, save } = props;
  const slot = `${role}Provider`;
  const {
    label,
    help,
    choices = [],
  } = present(
    WORK_FIELDS.find(({ key }) => key === slot),
    slot,
  );
  return (
    <div className="settings-field settings-field-wide">
      <div className="settings-field-info">
        <span className="settings-label">{label}</span>
        <FieldNote fields={fields} slot={slot} />
        <div className="settings-description">{help}</div>
        {problemsOf(role, choice, clis).map((problem) => (
          <div key={problem} className="settings-notice">
            {problem}
          </div>
        ))}
      </div>
      <div className="settings-field-control sv-work" role="group" aria-label={label}>
        <label className="sv-work-part">
          <span>Who</span>
          <select
            className="settings-select"
            value={choice.provider}
            onChange={(event) => {
              save(slot, { [slot]: event.target.value });
            }}
          >
            {choices.map(({ value, label: name }) => {
              const provider = String(value);
              return (
                <option key={provider} value={provider} disabled={provider !== choice.provider && isOff(clis, provider)}>
                  {name}
                </option>
              );
            })}
          </select>
        </label>
        <ModelAndEffort {...props} />
      </div>
    </div>
  );
}

/** `settings` are the global ones as the page opened; `harnesses` the CLIs of the computer. */
export function WhoWorksSection({ settings, harnesses, fields }: Readonly<{ settings: WorkSettings; harnesses: readonly ListedHarness[]; fields: FieldState }>): React.ReactElement {
  const { values, save } = useWorkSettings(settings, fields);
  const section = React.useRef<HTMLDivElement>(null);
  const clis = useCliChoices(harnesses, values, useTabSeen(section));
  return (
    <div className="settings-section" id="sv-who-works" ref={section}>
      <div className="settings-section-title">Who does the work</div>
      {(['workReasoning', 'workSessions'] as const).map((role) => (
        <RoleField key={role} role={role} choice={workChoice(role, values)} clis={clis} save={save} fields={fields} />
      ))}
      <AllowedThinkers />
    </div>
  );
}
