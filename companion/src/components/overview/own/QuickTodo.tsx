// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { TodoField } from '../bodies/TodoField';
import type { OwnProps } from './index';

/** Add a todo (quicktodo): only the field. How many are open is in the head of the card. */
export const QuickTodo = ({ onAction }: Pick<OwnProps, 'onAction'>) => <TodoField placeholder="What is left to do?" onAction={onAction} />;
