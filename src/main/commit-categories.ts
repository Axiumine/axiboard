// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What kind of file a path is, for the commit message written by rules: each has one category, the first that fits
// (commit-message.ts lists them).

export type FileCategory = 'ci' | 'test' | 'docs' | 'build' | 'style' | 'config' | 'asset' | 'source';

const CI_RE = /^\.github\/(workflows|actions)\/|^\.circleci\/|^\.github\/dependabot\.ya?ml$|(^|\/)(\.gitlab-ci\.yml|\.travis\.yml|azure-pipelines\.yml|bitbucket-pipelines\.yml|Jenkinsfile)$/;
const TEST_DIR_RE = /(^|\/)(test|tests|__tests__|__mocks__|__snapshots__)\//;
const TEST_NAME_RE = /\.(test|spec)\.[^./]+$|_test\.(go|py|rb)$|^test_[^/]*\.py$/;
const DOCS_DIR_RE = /(^|\/)docs?\//;
const DOCS_EXT_RE = /\.(md|mdx|markdown|rst|adoc)$/i;
const DOCS_NAME_RE = /^(readme|license|licence|notice|copying|authors|contributors|changelog)(\.txt)?$/i;
const BUILD_NAMES = new Set([
  'package.json',
  'package-lock.json',
  'npm-shrinkwrap.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'bun.lock',
  'bun.lockb',
  'cargo.toml',
  'cargo.lock',
  'go.mod',
  'go.sum',
  'gemfile',
  'gemfile.lock',
  'composer.json',
  'composer.lock',
  'pyproject.toml',
  'poetry.lock',
  'uv.lock',
  'pipfile',
  'pipfile.lock',
  'setup.py',
  'setup.cfg',
  'build.gradle',
  'build.gradle.kts',
  'settings.gradle',
  'settings.gradle.kts',
  'gradle.properties',
  'gradle-wrapper.properties',
  'pom.xml',
  'makefile',
  'gnumakefile',
  'cmakelists.txt',
  'meson.build',
  'flake.nix',
  'flake.lock',
  'app.json',
  'eas.json',
  'jsconfig.json',
  '.dockerignore',
  '.babelrc',
]);
// One expression for each kind of name. Where a name may hold a second part (`tsconfig.base.json`), the two ways are
// written as alternatives, so that no repetition is inside another.
const BUILD_NAME_RES = [
  /^requirements[^/]*\.txt$/i,
  /^dockerfile$|^dockerfile\..+$/i,
  /^(?:docker-)?compose(?:\.|[-.].+\.)ya?ml$/i,
  /^tsconfig(?:\.|[-.].+\.)json$/i,
  /^(?:webpack|vite|rollup|esbuild|babel|metro|turbo)(?:\.|\.[\w-]+\.)config\.(?:[cm]?[jt]s|json)$/i,
  /^electron-builder(?:\.|[-.][\w-]+\.)(?:yml|yaml|json|json5|toml|[cm]?js)$/i,
];
const BUILD_DIR_RE = /(?:^|\/)build\//;
const BUILD_SCRIPT_RE = /(?:^|\/)scripts\/(?:build|bundle|pack|package|release|after-pack|before-pack|notarize|dist|sign)(?:$|[-_.][^/]*$)/;
const STYLE_RE = /\.(css|scss|sass|less|styl)$/i;
const CONFIG_RE = /(^|\/)\.[^/]+|\.(yml|yaml|toml|ini|cfg|conf|properties)$|\.config\.[cm]?[jt]s$/i;
const ASSET_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg', 'ico', 'icns', 'bmp', 'tif', 'tiff', 'woff', 'woff2', 'ttf', 'otf', 'eot', 'mp3', 'mp4', 'webm', 'wav', 'ogg', 'pdf']);

function baseName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

function isBuild(path: string, name: string): boolean {
  if (BUILD_NAMES.has(name.toLowerCase()) || BUILD_NAME_RES.some((pattern) => pattern.test(name))) return true; // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- anchored at the start, each repetition once
  return BUILD_DIR_RE.test(path) || BUILD_SCRIPT_RE.test(path); // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- one repetition, which stops at the next slash
}

function isAsset(name: string): boolean {
  const dot = name.lastIndexOf('.');
  return dot !== -1 && ASSET_EXTENSIONS.has(name.slice(dot + 1).toLowerCase());
}

type Rule = [FileCategory, (path: string, name: string, binary: boolean) => boolean];

// In the order they are tried.
const RULES: Rule[] = [
  ['ci', (path) => CI_RE.test(path)], // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- fixed names and folders, with nothing repeated
  ['test', (path, name) => TEST_DIR_RE.test(path) || TEST_NAME_RE.test(name)], // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- each repetition stops at a dot, or starts at the first character only
  ['docs', (path) => DOCS_DIR_RE.test(path)], // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- one folder name, with nothing repeated
  ['build', isBuild],
  ['docs', (_path, name) => DOCS_EXT_RE.test(name) || DOCS_NAME_RE.test(name)],
  ['style', (_path, name) => STYLE_RE.test(name)],
  ['config', (path) => CONFIG_RE.test(path)], // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- nothing must follow the one repetition, so it never backtracks over it
  ['asset', (_path, name, binary) => isAsset(name) || binary],
];

function categorize(path: string, binary = false): FileCategory {
  const name = baseName(path);
  return RULES.find(([, fits]) => fits(path, name, binary))?.[0] ?? 'source';
}

export { baseName, categorize };
