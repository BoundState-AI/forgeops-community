// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { readdirSync, readFileSync } from 'node:fs';
import { basename, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const SOURCE_EXTENSION_PATTERN = /\.(?:c|m)?(?:j|t)sx?$/u;
const TEST_FILE_PATTERN = /\.(?:spec|test)\.(?:c|m)?(?:j|t)sx?$/u;
const FIXTURE_OR_SEED_TOKEN_PATTERN = /(?:^|[./_-])(?:fixture|fixtures|seed|seeds)(?:[./_-]|$)/u;
const IGNORED_DIRECTORY_SEGMENTS = new Set([
  '__tests__',
  'coverage',
  'dist',
  'fixtures',
  'generated',
  'node_modules',
  'seeds',
  'test',
  'test-results',
  'tests',
]);

function portablePath(value) {
  return value.replaceAll('\\', '/');
}

function pathSegments(value) {
  return portablePath(value)
    .split('/')
    .filter((segment) => segment.length > 0);
}

function isFixtureOrSeedPath(value) {
  return FIXTURE_OR_SEED_TOKEN_PATTERN.test(portablePath(value).toLowerCase());
}

export function isProductionModule(relativePath) {
  const normalized = portablePath(relativePath);
  const segments = pathSegments(normalized);
  const workspaceRootSegment = segments[2]?.toLowerCase();
  if (
    !SOURCE_EXTENSION_PATTERN.test(normalized) ||
    (segments[0] !== 'apps' && segments[0] !== 'packages') ||
    segments.some((segment) => IGNORED_DIRECTORY_SEGMENTS.has(segment.toLowerCase())) ||
    ['prisma', 'scripts', 'tools'].includes(workspaceRootSegment ?? '')
  ) {
    return false;
  }

  const fileName = basename(normalized).toLowerCase();
  return !TEST_FILE_PATTERN.test(fileName) && !isFixtureOrSeedPath(fileName);
}

export function isForbiddenImportTarget(specifier) {
  const normalized = portablePath(specifier.split(/[?#]/u, 1)[0] ?? '').toLowerCase();
  const segments = pathSegments(normalized);
  return (
    TEST_FILE_PATTERN.test(normalized) ||
    isFixtureOrSeedPath(normalized) ||
    segments.some((segment) =>
      ['__tests__', 'fixtures', 'seeds', 'test', 'tests'].includes(segment),
    )
  );
}

/**
 * Removes comments without disturbing strings or newlines. Import-looking text in documentation
 * must not create a false dependency violation, while the retained newlines preserve diagnostics.
 */
function stripComments(source) {
  let output = '';
  let index = 0;
  let quote = null;

  while (index < source.length) {
    const current = source[index];
    const next = source[index + 1];

    if (quote !== null) {
      output += current;
      if (current === '\\') {
        output += next ?? '';
        index += 2;
        continue;
      }
      if (current === quote) quote = null;
      index += 1;
      continue;
    }

    if (current === "'" || current === '"' || current === '`') {
      quote = current;
      output += current;
      index += 1;
      continue;
    }

    if (current === '/' && next === '/') {
      output += '  ';
      index += 2;
      while (index < source.length && source[index] !== '\n') {
        output += ' ';
        index += 1;
      }
      continue;
    }

    if (current === '/' && next === '*') {
      output += '  ';
      index += 2;
      while (index < source.length) {
        if (source[index] === '*' && source[index + 1] === '/') {
          output += '  ';
          index += 2;
          break;
        }
        output += source[index] === '\n' ? '\n' : ' ';
        index += 1;
      }
      continue;
    }

    output += current;
    index += 1;
  }

  return output;
}

function lineAt(source, index) {
  return source.slice(0, index).split('\n').length;
}

export function staticModuleSpecifiers(source) {
  const withoutComments = stripComments(source);
  const matches = [];
  const patterns = [
    /\b(?:import|export)\s+(?:type\s+)?[^;]*?\s+from\s*(['"])([^'"\r\n]+)\1/gu,
    /\bimport\s*(['"])([^'"\r\n]+)\1/gu,
    /\b(?:import|require)\s*\(\s*(['"])([^'"\r\n]+)\1\s*\)/gu,
  ];

  for (const pattern of patterns) {
    for (const match of withoutComments.matchAll(pattern)) {
      const specifier = match[2];
      if (specifier) {
        matches.push({ index: match.index, line: lineAt(withoutComments, match.index), specifier });
      }
    }
  }

  return [
    ...new Map(
      matches.map((match) => [`${String(match.index)}:${match.specifier}`, match]),
    ).values(),
  ]
    .sort((left, right) => left.index - right.index)
    .map(({ line, specifier }) => ({ line, specifier }));
}

function sourceFiles(rootDirectory) {
  const files = [];

  function visit(directory) {
    for (const entry of readdirSync(directory, { withFileTypes: true }).sort((left, right) =>
      left.name.localeCompare(right.name),
    )) {
      if (entry.isSymbolicLink()) continue;
      const absolutePath = resolve(directory, entry.name);
      if (entry.isDirectory()) {
        if (!IGNORED_DIRECTORY_SEGMENTS.has(entry.name.toLowerCase())) visit(absolutePath);
      } else if (SOURCE_EXTENSION_PATTERN.test(entry.name)) {
        files.push(absolutePath);
      }
    }
  }

  for (const rootName of ['apps', 'packages']) {
    const sourceRoot = resolve(rootDirectory, rootName);
    try {
      visit(sourceRoot);
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
    }
  }

  return files;
}

export function checkProductionImports(rootDirectory = process.cwd()) {
  const root = resolve(rootDirectory);
  const violations = [];

  for (const absolutePath of sourceFiles(root)) {
    const sourcePath = portablePath(relative(root, absolutePath));
    if (!isProductionModule(sourcePath)) continue;

    const source = readFileSync(absolutePath, 'utf8');
    for (const imported of staticModuleSpecifiers(source)) {
      if (isForbiddenImportTarget(imported.specifier)) {
        violations.push({
          sourcePath,
          line: imported.line,
          specifier: imported.specifier,
        });
      }
    }
  }

  return violations.sort(
    (left, right) =>
      left.sourcePath.localeCompare(right.sourcePath) ||
      left.line - right.line ||
      left.specifier.localeCompare(right.specifier),
  );
}

function rootArgument(argv) {
  const rootIndex = argv.indexOf('--root');
  if (rootIndex < 0) return process.cwd();
  const value = argv[rootIndex + 1];
  if (!value) throw new Error('--root requires a repository directory.');
  return value;
}

export function runProductionImportBoundaryCli(argv = process.argv.slice(2)) {
  const violations = checkProductionImports(rootArgument(argv));
  if (violations.length === 0) {
    console.log('Production import boundary passed: no production test, fixture, or seed imports.');
    return 0;
  }

  console.error('Production import boundary failed:');
  for (const violation of violations) {
    console.error(
      `- ${violation.sourcePath}:${String(violation.line)} imports forbidden module "${violation.specifier}"`,
    );
  }
  return 1;
}

const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : null;
if (invokedPath === import.meta.url) {
  process.exitCode = runProductionImportBoundaryCli();
}
