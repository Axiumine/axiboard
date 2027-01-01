// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An interface opened by its id, as the desktop's window of one: from a link of a terminal (axiboard-ui://<id>).
import type { ReactNode } from 'react';
import type { ViewProps } from '../../ui/contract';
import { useLoaded } from '../../ui/hooks';
import { Message } from '../../ui/state';
import { UiView } from './ui-view';

export function InterfaceView({ target, focused }: ViewProps): ReactNode {
  const id = target.focusOn?.id ?? '';
  const record = useLoaded(`gen-ui:${id}`, (link) => (id ? link.computer('get-gen-ui', id) : Promise.resolve(null)));
  if (record.error) return <Message text={record.error} tone="danger" />;
  if (record.data === undefined) return <Message text="Loading…" />;
  if (record.data === null) return <Message text="This interface is no longer available." />;
  const { title, source, sessionId } = record.data;
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={title} tone="accent" />
      <UiView source={source} sessionId={target.sessionId || sessionId} focused={focused} />
    </box>
  );
}
