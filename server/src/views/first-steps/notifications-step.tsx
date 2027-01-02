// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The second step: what Axiboard calls the user for, the settings of Settings › Notifications, and one alert to try how
// this terminal takes it.
import { FIRST_STEPS } from '@axiboard/shared/first-steps';
import type { GlobalSettingsInfo } from '@axiboard/shared/remote/dto-review';
import { ALERT_FIELDS } from '@axiboard/shared/settings-choices';
import { useMemo, useState, type ReactNode } from 'react';
import type { ViewProps } from '../../ui/contract';
import { useShell, type Loaded } from '../../ui/hooks';
import { useHost } from '../../ui/host';
import { List, Message, State, type ListRow } from '../../ui/kit';
import { editRow } from '../settings/edit';
import { catalogRows, type SettingRow } from '../settings/rows';
import { createSave, type SettingsData } from '../settings/store';
import { StepPage } from './step-page';

const ALERTS: ReadonlySet<string> = new Set(ALERT_FIELDS.map(({ key }) => key));

export const alertRows = (info: GlobalSettingsInfo): SettingRow[] => catalogRows('notifications', info).filter(({ id }) => ALERTS.has(id));

const TRY = { id: 'try', title: 'Try it', help: 'A bell, and a notification where your terminal shows one, as when a session needs you.' } as const;

const TRIED = { title: 'Axiboard Server', body: 'This is how a session calls you.' };

interface Row {
  readonly id: string;
  readonly title: string;
  readonly help: string;
  readonly value?: string;
  readonly setting?: SettingRow;
}

const listRow = ({ title, value }: Row): ListRow => ({ title, detail: value });

function rowsOf(info: GlobalSettingsInfo): Row[] {
  return [...alertRows(info).map((setting) => ({ id: setting.id, title: setting.title, help: setting.help, value: setting.value, setting })), TRY];
}

interface AlertsProps {
  readonly data: SettingsData;
  readonly reload: () => void;
  readonly focused: boolean;
}

function Alerts({ data, reload, focused }: AlertsProps): ReactNode {
  const { link, dialogs } = useShell();
  const { ring } = useHost();
  const save = useMemo(() => createSave(link), [link]);
  const [selected, setSelected] = useState<string | null>(null);
  const rows = rowsOf(data.info);
  const change = async (setting: SettingRow): Promise<void> => {
    const note = await editRow(setting, { dialogs, info: data.info, clis: data.clis, save });
    if (note && 'error' in note) dialogs.notice(note.error, 'error');
    reload();
  };
  const open = ({ setting }: Row): void => {
    if (setting) {
      void change(setting);
      return;
    }
    ring(TRIED);
    dialogs.notice('Sent to your terminal: a bell, and a notification where it shows them.');
  };
  return (
    <>
      <List items={rows} keyOf={({ id }) => id} row={listRow} focused={focused} selected={selected} onSelect={({ id }) => setSelected(id)} onOpen={open} />
      <Message text={(rows.find(({ id }) => id === selected) ?? TRY).help} />
    </>
  );
}

export function NotificationsStep({ settings, focused }: Readonly<{ settings: Loaded<SettingsData>; focused: ViewProps['focused'] }>): ReactNode {
  return (
    <StepPage title={FIRST_STEPS.notifications.title} text={FIRST_STEPS.notifications.text}>
      <State of={settings}>{(data) => <Alerts data={data} reload={settings.reload} focused={focused} />}</State>
    </StepPage>
  );
}
