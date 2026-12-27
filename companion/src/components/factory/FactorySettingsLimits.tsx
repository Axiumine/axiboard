// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { StyleSheet, Text } from 'react-native';

import { SwitchRow } from '@/components/form';
import { budgetSection, hoursSection, limitSections, ruleSections, ruleSwitches, switchRows, type NumberKey, type SwitchKey } from '@/factory/settings-fields-model';
import { colors } from '@/theme';
import type { Draft } from '@axiboard/shared/factory-settings-draft';
import { FieldBlock, NumberBox } from './FactorySettingsBox';

type Change = (patch: Partial<Draft>) => void;

/** One switch of the form, with the label and the hint of its field. */
function Switch({ draft, which, onChange }: { draft: Draft; which: SwitchKey; onChange: Change }) {
  const row = switchRows(draft).find((one) => one.key === which);
  if (!row) return null;
  return (
    <FieldBlock label={row.title} hint={row.hint}>
      <SwitchRow label={row.label} value={row.value} onChange={(value) => onChange({ [row.key]: value })} />
    </FieldBlock>
  );
}

/** The limits of the factory, in the order of the desktop: the jobs at once, the machine room, the rounds, the jobs a day, the quota and what to do when it cannot be read. */
export function FactorySettingsLimits({ draft, onChange }: { draft: Draft; onChange: Change }) {
  const change = (key: NumberKey, text: string) => onChange({ [key]: text });
  return (
    <>
      {limitSections(draft).map((section) => (
        <FieldBlock key={section.key} label={section.label} hint={section.hint}>
          {section.boxes.map((box) => (
            <NumberBox key={box.key} box={box} caption={section.boxes.length > 1 ? box.label : undefined} onChange={change} />
          ))}
          {section.warning ? <Text style={styles.warn}>{section.warning}</Text> : null}
        </FieldBlock>
      ))}
      <Switch draft={draft} which="runWithoutQuota" onChange={onChange} />
    </>
  );
}

/** How far the factory goes by itself: the numbers, then the switches, as the desktop lists them. */
export function FactorySettingsRules({ draft, onChange }: { draft: Draft; onChange: Change }) {
  const set = (patch: Partial<Draft['rules']>) => onChange({ rules: { ...draft.rules, ...patch } });
  return (
    <>
      {ruleSections(draft).map((rule) => (
        <FieldBlock key={rule.key} label={rule.label} hint={rule.hint}>
          <NumberBox box={rule.box} caption={undefined} onChange={(key, text) => set({ [key]: text })} />
        </FieldBlock>
      ))}
      {ruleSwitches(draft).map((rule) => (
        <SwitchRow key={rule.key} label={rule.label} help={rule.hint} value={rule.value} onChange={(on) => set({ [rule.key]: on })} />
      ))}
    </>
  );
}

/** The switch that offers the Gantt view. */
export function FactorySettingsView({ draft, onChange }: { draft: Draft; onChange: Change }) {
  return <Switch draft={draft} which="gantt" onChange={onChange} />;
}

/** The hours the autopilot may start work: any time, or from one hour to another. */
export function FactorySettingsHours({ draft, onChange }: { draft: Draft; onChange: Change }) {
  const hours = hoursSection(draft);
  return (
    <FieldBlock label={hours.label} hint={hours.hint}>
      <SwitchRow label={hours.switchLabel} value={hours.any} onChange={(anyHours) => onChange({ anyHours })} />
      {hours.boxes.map((box) => (
        <NumberBox key={box.key} box={box} caption={box.label} onChange={(key, text) => onChange({ [key]: text })} />
      ))}
    </FieldBlock>
  );
}

/** The most a run of a judge and of a build may cost, in dollars. */
export function FactorySettingsBudgets({ draft, onChange }: { draft: Draft; onChange: Change }) {
  const budgets = budgetSection(draft);
  return (
    <FieldBlock label={budgets.label} hint={budgets.hint}>
      {budgets.boxes.map((box, index) => (
        <NumberBox key={box.key} box={box} caption={budgets.names[index]} onChange={(key, text) => onChange({ [key]: text })} />
      ))}
    </FieldBlock>
  );
}

const styles = StyleSheet.create({
  warn: { color: colors.attention, fontSize: 13, lineHeight: 18 },
});
