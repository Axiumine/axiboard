// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What was asked of the computer and is not over, for as long as the view is there.
import { useCallback, useState } from 'react';
import { NO_MARKS, marked, type Mark, type Marks } from './marks';

export function useMarks(): { readonly marks: Marks; readonly mark: Mark } {
  const [marks, setMarks] = useState(NO_MARKS);
  const mark = useCallback<Mark>((name, keys, on) => setMarks((was) => marked(was, name, keys, on)), []);
  return { marks, mark };
}
