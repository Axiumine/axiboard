// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { FactoryApi } from '../../../common/ipc/factory-api';

/** The part of window.api the Factory tab uses (src/main/factory/ipc.ts answers it). */
export const factoryApi = (): FactoryApi => window.api;
