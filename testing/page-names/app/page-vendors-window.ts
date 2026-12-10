// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// R23g part c: app/page-vendors.ts for the component tests (vitest): the registry the modules ask for the editor,
// marked and DOMPurify, bound to the test's window, so a stub a test puts there (createCodeEditor, a fake
// DOMPurify, nothing at all) is what the modules find. vitest.config.mts points every import of the registry here;
// a module the test loads again after vi.resetModules() gets a fresh registry, bound the same way. The test
// bundles built by esbuild do it with testing/page-vendors-window.js.
import { bindPageVendors } from '../../../src/renderer/app/page-vendors';

export * from '../../../src/renderer/app/page-vendors';

bindPageVendors(() => window);
