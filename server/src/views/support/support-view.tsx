// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Application › Support: the desktop's donation box. The amounts, each with its PayPal page: a server opens no
// browser, so the address is a link of the terminal and is copied.
import { DONATE_AMOUNTS, DONATE_DEFAULT_AMOUNT, donateLabel, donateUrl } from '@axiboard/shared/donate';
import { useState, type ReactNode } from 'react';
import type { ViewProps } from '../../ui/contract';
import { List, Message, useCopy, useTheme } from '../../ui/kit';
import { STAR_TITLE } from './star-box';

export function SupportView({ focused }: ViewProps): ReactNode {
  const theme = useTheme();
  const copy = useCopy();
  const [amount, setAmount] = useState<string>(DONATE_DEFAULT_AMOUNT);
  const url = donateUrl(amount);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={STAR_TITLE} tone="text" />
      <Message text="Support the work done so far with a donation." />
      <box flexDirection="column" flexShrink={0} height={DONATE_AMOUNTS.length}>
        <List items={DONATE_AMOUNTS} keyOf={(one) => one} row={(one) => ({ title: `Donate ${donateLabel(one)}` })} focused={focused} selected={amount} onSelect={setAmount} onOpen={(one) => copy(donateUrl(one))} />
      </box>
      <box paddingLeft={1} flexShrink={0}>
        <text fg={theme.accent}>
          <a href={url}>{url}</a>
        </text>
      </box>
      <Message text="Enter copies the address: open it in a browser." />
    </box>
  );
}
