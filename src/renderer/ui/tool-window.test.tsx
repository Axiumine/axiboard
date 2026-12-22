// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { setupWindowPin } from './tool-window';

// tool-window.js read the page's ICONS by name when called: the TypeScript twin imports ./icons, pointed here at it.
vi.mock('./icons', () => ({
  get ICONS(): unknown {
    const icons: unknown = Reflect.get(globalThis, 'ICONS');
    return icons;
  },
}));

// Characterization: setupWindowPin in tool-window.ts does what the pages' tool-window.js did: the DOM and the window.api
// calls of each run below are the ones recorded from that script (R23a's hand-frozen copy), for the same inputs.

type Pin = HTMLElement | null;

beforeAll(() => {
  Reflect.set(globalThis, 'ICONS', { pin: (size: number) => `<svg pin ${size}></svg>` });
  Reflect.set(window, 'api', { getWindowOnTop: () => Promise.resolve(false), setWindowOnTop: () => Promise.resolve(false) });
});

beforeEach(() => {
  document.body.innerHTML = '';
});

afterEach(() => {
  vi.restoreAllMocks();
});

type Snapshot = ReturnType<typeof snapshot>;

/** What tool-window.js did, per [window on top, setWindowOnTop resolves]: recorded from the script. */
const RECORDED: Record<string, Run> = {
  "false,false": {
    "initial": {
      "html": "<svg pin=\"\" 14=\"\"></svg>",
      "className": "",
      "on": false,
      "ariaPressed": null,
      "title": "",
      "ariaLabel": null
    },
    "afterLoad": {
      "html": "<svg pin=\"\" 14=\"\"></svg>",
      "className": "",
      "on": false,
      "ariaPressed": "false",
      "title": "Keep above other windows",
      "ariaLabel": "Keep above other windows"
    },
    "afterClick": {
      "html": "<svg pin=\"\" 14=\"\"></svg>",
      "className": "",
      "on": false,
      "ariaPressed": "false",
      "title": "Keep above other windows",
      "ariaLabel": "Keep above other windows"
    },
    "afterSecondClick": {
      "html": "<svg pin=\"\" 14=\"\"></svg>",
      "className": "",
      "on": false,
      "ariaPressed": "false",
      "title": "Keep above other windows",
      "ariaLabel": "Keep above other windows"
    },
    "getCalls": 1,
    "setCalls": [
      [
        true
      ],
      [
        true
      ]
    ]
  },
  "false,true": {
    "initial": {
      "html": "<svg pin=\"\" 14=\"\"></svg>",
      "className": "",
      "on": false,
      "ariaPressed": null,
      "title": "",
      "ariaLabel": null
    },
    "afterLoad": {
      "html": "<svg pin=\"\" 14=\"\"></svg>",
      "className": "",
      "on": false,
      "ariaPressed": "false",
      "title": "Keep above other windows",
      "ariaLabel": "Keep above other windows"
    },
    "afterClick": {
      "html": "<svg pin=\"\" 14=\"\"></svg>",
      "className": "on",
      "on": true,
      "ariaPressed": "true",
      "title": "Kept above other windows: click to let it go behind them",
      "ariaLabel": "Kept above other windows: click to let it go behind them"
    },
    "afterSecondClick": {
      "html": "<svg pin=\"\" 14=\"\"></svg>",
      "className": "on",
      "on": true,
      "ariaPressed": "true",
      "title": "Kept above other windows: click to let it go behind them",
      "ariaLabel": "Kept above other windows: click to let it go behind them"
    },
    "getCalls": 1,
    "setCalls": [
      [
        true
      ],
      [
        false
      ]
    ]
  },
  "true,false": {
    "initial": {
      "html": "<svg pin=\"\" 14=\"\"></svg>",
      "className": "",
      "on": false,
      "ariaPressed": null,
      "title": "",
      "ariaLabel": null
    },
    "afterLoad": {
      "html": "<svg pin=\"\" 14=\"\"></svg>",
      "className": "on",
      "on": true,
      "ariaPressed": "true",
      "title": "Kept above other windows: click to let it go behind them",
      "ariaLabel": "Kept above other windows: click to let it go behind them"
    },
    "afterClick": {
      "html": "<svg pin=\"\" 14=\"\"></svg>",
      "className": "",
      "on": false,
      "ariaPressed": "false",
      "title": "Keep above other windows",
      "ariaLabel": "Keep above other windows"
    },
    "afterSecondClick": {
      "html": "<svg pin=\"\" 14=\"\"></svg>",
      "className": "",
      "on": false,
      "ariaPressed": "false",
      "title": "Keep above other windows",
      "ariaLabel": "Keep above other windows"
    },
    "getCalls": 1,
    "setCalls": [
      [
        false
      ],
      [
        true
      ]
    ]
  },
  "true,true": {
    "initial": {
      "html": "<svg pin=\"\" 14=\"\"></svg>",
      "className": "",
      "on": false,
      "ariaPressed": null,
      "title": "",
      "ariaLabel": null
    },
    "afterLoad": {
      "html": "<svg pin=\"\" 14=\"\"></svg>",
      "className": "on",
      "on": true,
      "ariaPressed": "true",
      "title": "Kept above other windows: click to let it go behind them",
      "ariaLabel": "Kept above other windows: click to let it go behind them"
    },
    "afterClick": {
      "html": "<svg pin=\"\" 14=\"\"></svg>",
      "className": "on",
      "on": true,
      "ariaPressed": "true",
      "title": "Kept above other windows: click to let it go behind them",
      "ariaLabel": "Kept above other windows: click to let it go behind them"
    },
    "afterSecondClick": {
      "html": "<svg pin=\"\" 14=\"\"></svg>",
      "className": "on",
      "on": true,
      "ariaPressed": "true",
      "title": "Kept above other windows: click to let it go behind them",
      "ariaLabel": "Kept above other windows: click to let it go behind them"
    },
    "getCalls": 1,
    "setCalls": [
      [
        false
      ],
      [
        false
      ]
    ]
  }
};

/** A getWindowOnTop that rejects: the pin as drawn, as tool-window.js left it. */
const FAILING: Snapshot = {"html": "<svg pin=\"\" 14=\"\"></svg>", "className": "", "on": false, "ariaPressed": null, "title": "", "ariaLabel": null};

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function button(): HTMLButtonElement {
  const b = document.createElement('button');
  document.body.appendChild(b);
  return b;
}

function snapshot(pin: HTMLElement) {
  return {
    html: pin.innerHTML,
    className: pin.className,
    on: pin.classList.contains('on'),
    ariaPressed: pin.getAttribute('aria-pressed'),
    title: pin.title,
    ariaLabel: pin.getAttribute('aria-label'),
  };
}

interface Run {
  initial: ReturnType<typeof snapshot>;
  afterLoad: ReturnType<typeof snapshot>;
  afterClick: ReturnType<typeof snapshot>;
  afterSecondClick: ReturnType<typeof snapshot>;
  getCalls: number;
  setCalls: unknown[][];
}

async function run(setup: (pin: Pin) => void, initialOnTop: boolean, setResult: boolean): Promise<Run> {
  const getWindowOnTop = vi.fn(() => Promise.resolve(initialOnTop));
  const setWindowOnTop = vi.fn((_onTop: boolean) => Promise.resolve(setResult));
  Reflect.set(window, 'api', { getWindowOnTop, setWindowOnTop });
  const pin = button();
  setup(pin);
  const initial = snapshot(pin);
  await settle();
  const afterLoad = snapshot(pin);
  pin.click();
  await settle();
  const afterClick = snapshot(pin);
  pin.click();
  await settle();
  const afterSecondClick = snapshot(pin);
  return {
    initial,
    afterLoad,
    afterClick,
    afterSecondClick,
    getCalls: getWindowOnTop.mock.calls.length,
    setCalls: setWindowOnTop.mock.calls,
  };
}

describe('setupWindowPin', () => {
  test.each([
    [false, false],
    [false, true],
    [true, false],
    [true, true],
  ])('window on top %s, setWindowOnTop resolves %s: same DOM and same api calls', async (initialOnTop, setResult) => {
    const recorded = RECORDED[`${initialOnTop},${setResult}`];
    const tsRun = await run(setupWindowPin, initialOnTop, setResult);
    expect(tsRun).toEqual(recorded);
    expect(tsRun.initial.html).toBe(recorded.initial.html);
    expect(tsRun.initial.html).toContain('14');
    expect(tsRun.getCalls).toBe(1);
    expect(tsRun.setCalls.length).toBe(2);
  });

  test('a click asks for the opposite of the current state', async () => {
    const result = await run(setupWindowPin, true, false);
    expect(result.setCalls).toEqual([[false], [true]]);
    expect(result.afterLoad.ariaPressed).toBe('true');
    expect(result.afterLoad.title).toBe('Kept above other windows: click to let it go behind them');
    expect(result.afterClick.ariaPressed).toBe('false');
    expect(result.afterClick.title).toBe('Keep above other windows');
    expect(result.afterClick.ariaLabel).toBe('Keep above other windows');
  });

  test('a failing getWindowOnTop is swallowed and leaves the pin as drawn', async () => {
    Reflect.set(window, 'api', {
      getWindowOnTop: vi.fn(() => Promise.reject(new Error('no'))),
      setWindowOnTop: vi.fn(() => Promise.resolve(true)),
    });
    const pin = button();
    setupWindowPin(pin);
    await settle();
    expect(snapshot(pin)).toEqual(FAILING);
  });

  test('no pin: nothing happens and window.api is not called', () => {
    const getWindowOnTop = vi.fn(() => Promise.resolve(true));
    Reflect.set(window, 'api', { getWindowOnTop, setWindowOnTop: vi.fn() });
    setupWindowPin(null);
    expect(getWindowOnTop).not.toHaveBeenCalled();
  });

  test('importing the module does not touch ICONS or window.api', async () => {
    vi.resetModules();
    const before: { icons: unknown; api: unknown } = { icons: Reflect.get(globalThis, 'ICONS'), api: Reflect.get(window, 'api') };
    Reflect.deleteProperty(globalThis, 'ICONS');
    Reflect.deleteProperty(window, 'api');
    try {
      await expect(import('./tool-window')).resolves.toHaveProperty('setupWindowPin');
    } finally {
      Reflect.set(globalThis, 'ICONS', before.icons);
      Reflect.set(window, 'api', before.api);
    }
  });
});
