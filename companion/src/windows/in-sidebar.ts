// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { createContext } from 'react';

/** Whether what is drawn is the sidebar in a window of its own: narrow as it is, it is a sidebar's list and not a phone's page. */
export const InSidebar = createContext(false);
