// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { needShell } from '../shell';

// expo-secure-store on a computer: the shell's vault (the system's keychain).

export const getItemAsync = (key: string): Promise<string | null> => needShell().vault.get(key);
export const setItemAsync = (key: string, value: string): Promise<void> => needShell().vault.set(key, value);
export const deleteItemAsync = (key: string): Promise<void> => needShell().vault.remove(key);
