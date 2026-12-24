// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Add a todo (quicktodo): only the field. How many are open is in the head of the card.
import type { ReactElement } from 'react';
import { TodoField } from '../bodies/TodoField';
import type { OwnProps } from './index';

export const QuickTodo = ({ onAction }: Pick<OwnProps, 'onAction'>): ReactElement => <TodoField placeholder="What is left to do?" onAction={onAction} />;
