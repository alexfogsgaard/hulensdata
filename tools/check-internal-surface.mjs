#!/usr/bin/env node
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createReport } from './lib/report.mjs';

const PUBLIC_DIRECTORIES = new Set(['css', 'js']);
const PUBLIC_ROOT_FILES = new Set([
  '404.html',
  'charts.html',
  'companies.html',
  'deals.html',
  'index.html',
  'investors.html',
  'robots.txt',
]);
const NETLIFY_NON_PUBLISHED_DIRECTORIES = new Set(['.github']);
const NETLIFY_NON_PUBLISHED_ROOT_FILES = new Set([
  '.gitignore',
  '.nvmrc',
  '_redirects',
  'netlify.toml',
]);
// Trackede browserfiler er kun den ene halvdel af den offentlige flade.
// Gitignorede, genererede sider dækkes af det versionsstyrede rutemanifest.
const expectedRoutesPath = 'tools/expected-routes.json';

function trackedFiles() {
  const result = spawnSync('git', ['ls-files', '-z'], { encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`git ls-files fejlede: ${(result.stderr || '').trim()}`);
  return result.stdout.split('\0').filter(Boolean).sort((a, b) => a.localeCompare(b, 'en'));
}

function parseNoindexPatterns(toml) {
  const patterns = [];
  for (const block of toml.split(/(?=^\[\[headers\]\]\s*$)/m)) {
    const path = block.match(/^\s*for\s*=\s*"([^"]+)"\s*$/m)?.[1];
    const robots = block.match(/^\s*X-Robots-Tag\s*=\s*"([^"]+)"\s*$/mi)?.[1];
    if (path && robots?.split(',').map(token => token.trim().toLowerCase()).includes('noindex')) patterns.push(path);
  }
  return [...new Set(patterns)].sort((a, b) => a.localeCompare(b, 'en'));
}

// Netlify-headerregler: * matcher vilkårlige tegn, også på tværs af
// efterfølgende path-segmenter; :placeholder matcher præcis ét segment.
// De to former må ikke blandes i samme segment.
function compileHeaderPattern(pattern) {
  if (!pattern.startsWith('/')) throw new Error(`Headerpattern skal begynde med /: ${pattern}`);
  const escapeRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  let expression = '^';

  for (const segment of pattern.split('/').slice(1)) {
    expression += '/';
    if (segment.startsWith(':')) {
      if (!/^:[A-Za-z][A-Za-z0-9_-]*$/.test(segment)) {
        throw new Error(`Ugyldig Netlify-placeholder i headerpattern: ${pattern}`);
      }
      expression += '[^/]+';
    } else {
      if (segment.includes(':')) throw new Error(`Ugyldig Netlify-placeholder i headerpattern: ${pattern}`);
      expression += segment.split('*').map(escapeRegex).join('.*');
    }
  }

  return new RegExp(`${expression}$`);
}

function expectedRoutes() {
  const manifest = JSON.parse(readFileSync(expectedRoutesPath, 'utf8'));
  if (manifest.version !== 1 || !Array.isArray(manifest.routes)) {
    throw new Error('tools/expected-routes.json skal have version 1 og et routes-array');
  }
  return manifest.routes;
}

function classify(paths) {
  const publicPaths = [];
  const internalPaths = [];
  const internalDirectories = new Set();
  const internalRootFiles = new Set();

  for (const path of paths) {
    const slash = path.indexOf('/');
    if (slash !== -1) {
      const directory = path.slice(0, slash);
      if (NETLIFY_NON_PUBLISHED_DIRECTORIES.has(directory)) continue;
      if (PUBLIC_DIRECTORIES.has(directory)) publicPaths.push(`/${path}`);
      else {
        internalPaths.push(`/${path}`);
        internalDirectories.add(directory);
      }
      continue;
    }

    if (NETLIFY_NON_PUBLISHED_ROOT_FILES.has(path)) continue;
    if (PUBLIC_ROOT_FILES.has(path)) publicPaths.push(`/${path}`);
    else {
      internalPaths.push(`/${path}`);
      internalRootFiles.add(path);
    }
  }

  return {
    publicPaths,
    internalPaths,
    internalDirectories: [...internalDirectories].sort((a, b) => a.localeCompare(b, 'en')),
    internalRootFiles: [...internalRootFiles].sort((a, b) => a.localeCompare(b, 'en')),
  };
}

function inspect(toml, paths, routes) {
  const patterns = parseNoindexPatterns(toml);
  const surface = classify(paths);
  const findings = [];
  const matchers = new Map();

  for (const pattern of patterns) {
    try {
      matchers.set(pattern, compileHeaderPattern(pattern));
    } catch (error) {
      findings.push({
        code: 'INTERNAL_HEADER_PATTERN',
        message: error.message,
        context: 'netlify.toml',
      });
    }
  }

  const matchingPattern = path => patterns.find(pattern => matchers.get(pattern)?.test(path));

  for (const directory of surface.internalDirectories) {
    const requiredPattern = `/${directory}/*`;
    if (!patterns.includes(requiredPattern)) {
      findings.push({
        code: 'INTERNAL_HEADER_DIRECTORY',
        message: `Intern mappe mangler sin eksplicitte noindex-regel: ${requiredPattern}`,
        context: 'netlify.toml',
      });
    }
  }

  for (const file of surface.internalRootFiles) {
    const requiredPattern = `/${file}`;
    if (!patterns.includes(requiredPattern)) {
      findings.push({
        code: 'INTERNAL_HEADER_ROOT',
        message: `Intern rodfil mangler sin eksplicitte noindex-regel: ${requiredPattern}`,
        context: 'netlify.toml',
      });
    }
  }

  for (const path of surface.internalPaths) {
    if (!matchingPattern(path)) {
      findings.push({
        code: 'INTERNAL_HEADER_MISSING',
        message: `Tracket intern fil er ikke dækket af noindex: ${path}`,
        context: 'netlify.toml',
      });
    }
  }

  for (const path of surface.publicPaths) {
    const pattern = matchingPattern(path);
    if (pattern) {
      findings.push({
        code: 'INTERNAL_HEADER_PUBLIC',
        message: `Noindex-reglen ${pattern} rammer offentlig fil ${path}`,
        context: 'netlify.toml',
      });
    }
  }

  for (const route of routes) {
    const pattern = matchingPattern(route);
    if (pattern) {
      findings.push({
        code: 'INTERNAL_HEADER_PUBLIC',
        message: `Noindex-reglen ${pattern} rammer versionsstyret offentlig rute ${route}`,
        context: expectedRoutesPath,
      });
    }
  }

  return { findings, patterns, surface };
}

function reportInspection(toml, paths, routes, { fixture = false } = {}) {
  const report = createReport('Intern deployflade');
  const result = inspect(toml, paths, routes);
  for (const finding of result.findings) report.blocker(finding.code, finding.message, finding.context);
  if (!fixture) {
    report.info(
      'INTERNAL_SURFACE_COVERAGE',
      `${result.surface.internalPaths.length} trackede interne filer dækket af ${result.patterns.length} noindex-regler`,
      'netlify.toml',
    );
    report.info('INTERNAL_SURFACE_PUBLIC', `${routes.length} versionsstyrede offentlige ruter krydstjekket`, expectedRoutesPath);
  }
  return { ...result, report };
}

const fixtureIndex = process.argv.indexOf('--fixture');
if (fixtureIndex !== -1) {
  const fixture = JSON.parse(readFileSync(process.argv[fixtureIndex + 1], 'utf8'));
  reportInspection(fixture.toml, fixture.paths, fixture.routes, { fixture: true }).report.finish();
} else {
  const netlifyPath = 'netlify.toml';
  const original = readFileSync(netlifyPath);
  const originalHash = createHash('sha256').update(original).digest('hex');
  const routesOriginal = readFileSync(expectedRoutesPath);
  const routesOriginalHash = createHash('sha256').update(routesOriginal).digest('hex');
  const toml = original.toString('utf8');
  const paths = trackedFiles();
  const routes = expectedRoutes();
  const result = reportInspection(toml, paths, routes);
  const fixtureDirectory = mkdtempSync(join(tmpdir(), 'hulensdata-internal-surface-'));

  const toolsBlock = `\n[[headers]]\n  for = "/tools/*"\n  [headers.values]\n    X-Robots-Tag = "noindex, nofollow"\n`;
  const packageBlock = `\n[[headers]]\n  for = "/package.json"\n  [headers.values]\n    X-Robots-Tag = "noindex, nofollow"\n`;
  const mutations = [
    {
      label: 'fjernet mapperegel',
      code: 'INTERNAL_HEADER_DIRECTORY',
      toml: toml.replace(toolsBlock, '\n'),
      paths,
      routes,
    },
    {
      label: 'ny intern mappe',
      code: 'INTERNAL_HEADER_DIRECTORY',
      toml,
      paths: [...paths, 'operations/recovery-note.md'],
      routes,
    },
    {
      label: 'fjernet rodfilsregel',
      code: 'INTERNAL_HEADER_ROOT',
      toml: toml.replace(packageBlock, '\n'),
      paths,
      routes,
    },
    {
      label: 'for bred regel',
      code: 'INTERNAL_HEADER_PUBLIC',
      toml: `${toml}\n[[headers]]\n  for = "/*"\n  [headers.values]\n    X-Robots-Tag = "noindex, nofollow"\n`,
      paths,
      routes,
    },
    {
      label: 'genereret offentlig rute',
      code: 'INTERNAL_HEADER_PUBLIC',
      toml: `${toml}\n[[headers]]\n  for = "/virksomheder/*"\n  [headers.values]\n    X-Robots-Tag = "noindex, nofollow"\n`,
      paths,
      routes,
    },
  ];

  try {
    assert.ok(toml.includes(toolsBlock), 'tools-reglen skal findes før mutationstesten');
    assert.ok(toml.includes(packageBlock), 'package.json-reglen skal findes før mutationstesten');
    for (const [index, mutation] of mutations.entries()) {
      const fixturePath = join(fixtureDirectory, `mutation-${index + 1}.json`);
      writeFileSync(fixturePath, JSON.stringify({ toml: mutation.toml, paths: mutation.paths, routes: mutation.routes }));
      const child = spawnSync(process.execPath, [process.argv[1], '--fixture', fixturePath], { encoding: 'utf8' });
      const output = `${child.stdout || ''}${child.stderr || ''}`;
      assert.notEqual(child.status, 0, `${mutation.label} skulle give en fejlet exit code`);
      assert.match(output, new RegExp(`\\b${mutation.code}\\b`), `${mutation.label} skulle rapportere ${mutation.code}`);
    }
    result.report.info('INTERNAL_SURFACE_MUTATIONS', `${mutations.length} mutationer afvist; midlertidige fixtures fjernet`);
  } catch (error) {
    result.report.blocker('INTERNAL_SURFACE_MUTATION', error.message, 'tools/check-internal-surface.mjs');
  } finally {
    rmSync(fixtureDirectory, { recursive: true, force: true });
  }

  const finalHash = createHash('sha256').update(readFileSync(netlifyPath)).digest('hex');
  if (finalHash !== originalHash) {
    result.report.blocker('INTERNAL_SURFACE_RESTORE', 'netlify.toml blev ikke gendannet efter mutationstest', netlifyPath);
  }
  const routesFinalHash = createHash('sha256').update(readFileSync(expectedRoutesPath)).digest('hex');
  if (routesFinalHash !== routesOriginalHash) {
    result.report.blocker('INTERNAL_SURFACE_RESTORE', 'Rutelisten blev ikke gendannet efter mutationstest', expectedRoutesPath);
  }
  result.report.finish();
}
