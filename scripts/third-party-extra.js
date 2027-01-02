// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
// third-party-extra.js — what third-party-notices.js cannot read from the
// installed packages: the licence chosen where a package offers several, the
// text of the packages that ship none, and the work copied into the code by
// hand. Copying an icon or a piece of code from another project? Add it to
// `copied`, with its licence text.

const fs = require('fs');
const path = require('path');

/** @param {...string} parts */
const read = (...parts) => fs.readFileSync(path.join(__dirname, ...parts), 'utf8');

/** @param {string} copyright */
const mit = (copyright) => `MIT License

${copyright}

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`;

module.exports = {
  // Licences accepted for one named component alone.
  exceptions: { ...require('./pdfium-licenses').exceptions, ...require('./folio-licenses').exceptions },

  // The licence the app uses a package under, where the package offers several.
  choices: {
    dompurify: 'Apache-2.0',
    'expand-template': 'MIT',
    jszip: 'MIT',
    rc: 'MIT',
  },

  // The text of the packages that ship none, for the version it was checked
  // for: another version has to be checked again.
  texts: {
    // From its README.md.
    'isarray@1.0.0': mit('Copyright (c) 2013 Julian Gruber <julian@juliangruber.com>'),
    // The native part of koffi for each computer the app is built on or for: koffi's own text, which these leave out.
    ...Object.fromEntries(['darwin-arm64', 'darwin-x64', 'linux-arm64', 'linux-x64', 'win32-arm64', 'win32-x64'].map((system) => [`@koromix/koffi-${system}@3.5.1`, read('..', 'node_modules', 'koffi', 'LICENSE.txt')])),
    // From https://github.com/lddubeau/saxes/blob/master/LICENSE
    'saxes@6.0.0': read('licenses', 'saxes.txt'),
    // The same repository and licence as folio-core, which the package leaves out.
    '@stll/template-conditions@0.7.2': read('..', 'node_modules', '@stll', 'folio-core', 'LICENSE'),
    // Neither the package nor its repository has a licence file: the licence
    // and the author are the ones its package.json names.
    'lazy-val@1.0.5': mit('Copyright (c) Vladimir Krivosheev'),
    // From https://github.com/kazuhikoarase/qrcode-generator/blob/master/LICENSE
    'qrcode-generator@2.0.4': mit('Copyright (c) 2009 Kazuhiko Arase'),
    // Axiboard Server: a peer of @opentui/react. From https://github.com/facebook/react/blob/main/LICENSE
    'react-devtools-core@7.0.1': mit('Copyright (c) Meta Platforms, Inc. and affiliates.'),
    // The Generative UI's packages (OpenUI's react-ui); their repositories' licence files, which the packages leave out.
    // From https://github.com/theKashey/react-remove-scroll-bar/blob/master/LICENSE
    'react-remove-scroll-bar@2.3.8': mit('Copyright (c) 2025 Anton Korzunov <thekashey@gmail.com>'),
    // From https://github.com/remarkjs/remark-math/blob/main/license (the monorepo's, for both packages).
    'rehype-katex@7.0.1': mit('Copyright (c) Junyoung Choi <fluke8259@gmail.com>'),
    'remark-math@6.0.0': mit('Copyright (c) Junyoung Choi <fluke8259@gmail.com>'),
  },

  // Work copied into the code, what is compiled into git-mq, for dictation and into the PDF engine, and the skills and texts of the agent catalog.
  copied: [
    ...require('./git-mq-licenses').components(),
    ...require('./pdfium-licenses').components(),
    ...require('./folio-licenses').components(),
    ...require('./agent-catalog-licenses').components(),
    {
      name: 'TinyASR',
      license: 'Apache-2.0',
      url: 'https://github.com/dkaraush/tinyasr',
      note: 'Runs the TinyASR speech models of dictation (bin/tinyasr.wasm), compiled by after-pack-tinyasr.js. The models are not in the app.',
      text: read('licenses', 'TinyASR.txt'),
    },
    {
      name: 'crew',
      license: 'MIT',
      url: 'https://github.com/mrfoxes/crew',
      note: 'Command rules and matching logic in agent-forbid.ts.',
      text: mit('Copyright (c) 2026 Andrea Volpi'),
    },
    {
      name: 'Freefall',
      license: 'MIT',
      url: 'https://github.com/walidboulanouar/freefall',
      note: 'The mapping from an image to the screen and the limits of a drawing, written again in screen/coordinates.ts and screen/marks.ts.',
      text: mit('Copyright (c) 2026 Freefall contributors'),
    },
    {
      name: 'Colour themes',
      license: 'MIT',
      url: 'https://github.com/Axiumine/axiboard/blob/main/shared/THEME-LICENSES.md',
      note: 'The colours of the app themes (app-theme-data.ts).',
      // The .ts extension is what node loads here; the scripts config does not allow it in an import path.
      // @ts-ignore TS5097
      text: require('../shared/src/app-theme-licenses.ts').LICENSE_NOTICES,
    },
    {
      name: 'Lucide',
      license: 'ISC AND MIT',
      url: 'https://lucide.dev',
      note: 'Icons, among them the ones of action-icons.ts. Some of them come from Feather, under the MIT License.',
      text: read('licenses', 'Lucide.txt'),
    },
    {
      name: 'Boxicons',
      license: 'MIT',
      url: 'https://boxicons.com',
      note: 'The archive icon of icons.ts (bx-archive-in).',
      text: read('licenses', 'Boxicons.txt'),
    },
    {
      name: 'Material Icons',
      license: 'Apache-2.0',
      url: 'https://github.com/google/material-design-icons',
      note: 'The launch settings icon of icons.ts (video_settings).',
      text: read('licenses', 'Material-Icons.txt'),
    },
  ],
};
