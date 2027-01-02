// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
// folio-licenses.js — the Rust crates compiled into the two WebAssembly programs of the Word editor (text_shaper_bg.wasm of
// @stll/folio-core 0.112.0 and docx_kernel_bg.wasm of @stll/docx-core 0.68.1, inside document-word-bundle.js), whose packages
// carry no notice of theirs. The versions with code in them are the ones their paths name in the programs; the others are
// what those crates depend on. With another version of folio, read the programs again.

const fs = require('fs');
const path = require('path');

const NOTE = 'Compiled into the Word editor (document-word-bundle.js).';

// name, version, and the licence it is used under. The texts are in licenses/folio.
const CRATES = [
  ['adler2', '2.0.1', 'MIT'],
  ['bitflags', '2.9.4', 'MIT'],
  ['bytemuck', '1.23.2', 'MIT'],
  ['cfg-if', '1.0.3', 'MIT'],
  ['dlmalloc', '0.2.14', 'MIT'],
  ['hashbrown', '0.17.1', 'MIT'],
  ['js-sys', '0.3.107', 'MIT'],
  ['log', '0.4.28', 'MIT'],
  ['memchr', '2.7.5', 'MIT'],
  ['miniz_oxide', '0.9.1', 'MIT'],
  ['quick-xml', '0.43.0', 'MIT'],
  ['rawzip', '0.5.3', 'MIT'],
  ['rustybuzz', '0.20.1', 'MIT'],
  ['smallvec', '1.16.5', 'MIT'],
  ['ttf-parser', '0.25.1', 'MIT'],
  ['unicode-bidi', '0.3.18', 'MIT'],
  ['unicode-bidi-mirroring', '0.4.0', 'MIT'],
  ['unicode-ccc', '0.4.0', 'MIT'],
  ['unicode-properties', '0.1.5', 'MIT AND Unicode-3.0'],
  ['unicode-script', '0.5.9', 'MIT'],
  ['wasm-bindgen', '0.2.105', 'MIT'],
];

const components = () =>
  CRATES.map(([name = '', version = '', license = '']) => ({
    name,
    version,
    license,
    url: `https://crates.io/crates/${name}/${version}`,
    note: NOTE,
    purl: `pkg:cargo/${name}@${version}`,
    text: fs.readFileSync(path.join(__dirname, 'licenses', 'folio', `${name}.txt`), 'utf8'),
  }));

const exceptions = { 'unicode-properties': ['Unicode-3.0'] };

module.exports = { components, exceptions };
