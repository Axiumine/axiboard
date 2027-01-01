// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The line that says GitHub's hourly budget is almost used up, and that nothing is read by itself until it comes back.
import type { ReactNode } from 'react';
import { lowBudgetText } from '@axiboard/shared/actions-screen-model';
import type { Rate } from '@axiboard/shared/remote/dto-actions';
import { Message } from '../../ui/state';

export function BudgetWarning({ rate }: Readonly<{ rate: Rate | null | undefined }>): ReactNode {
  const text = lowBudgetText(rate);
  return text ? <Message text={text} tone="warning" /> : null;
}
