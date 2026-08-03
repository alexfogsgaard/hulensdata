#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createReport } from './lib/report.mjs';
import { listPublicHtml, routeForFile } from './lib/site.mjs';

const root = process.cwd();
const report = createReport('Forventede offentlige ruter');
const manifestPath = join(root, 'tools', 'expected-routes.json');

let manifest = null;
try {
  manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
} catch (error) {
  report.blocker('EXPECTED_ROUTES_MANIFEST', `Rutelisten kunne ikke læses: ${error.message}`, 'tools/expected-routes.json');
  report.finish();
  process.exit();
}

if (manifest.version !== 1 || !Array.isArray(manifest.routes)) {
  report.blocker('EXPECTED_ROUTES_SCHEMA', 'Rutelisten skal have version 1 og et routes-array', 'tools/expected-routes.json');
}

const expectedRoutes = Array.isArray(manifest.routes) ? manifest.routes : [];
const uniqueRoutes = new Set(expectedRoutes);
if (uniqueRoutes.size !== expectedRoutes.length) {
  report.blocker('EXPECTED_ROUTES_DUPLICATE', 'Rutelisten indeholder dubletter', 'tools/expected-routes.json');
}
const sortedRoutes = [...expectedRoutes].sort((a, b) => a.localeCompare(b, 'en'));
if (JSON.stringify(expectedRoutes) !== JSON.stringify(sortedRoutes)) {
  report.blocker('EXPECTED_ROUTES_ORDER', 'Rutelisten skal være deterministisk sorteret', 'tools/expected-routes.json');
}
for (const route of expectedRoutes) {
  if (typeof route !== 'string' || !route.startsWith('/') || route.includes('?') || route.includes('#')) {
    report.blocker('EXPECTED_ROUTE_FORMAT', `Ugyldig offentlig rute: ${String(route)}`, 'tools/expected-routes.json');
  }
}

const generatedRoutes = new Set(listPublicHtml(root, { include404: false }).map(file => routeForFile(root, file)));
const permanentRedirects = new Map();
const redirectLines = readFileSync(join(root, '_redirects'), 'utf8')
  .split(/\r?\n/)
  .map(line => line.trim())
  .filter(line => line && !line.startsWith('#'));

for (const line of redirectLines) {
  const [from, to, status] = line.split(/\s+/);
  if (!from || !to || !['301', '308'].includes(status)) continue;
  if (permanentRedirects.has(from)) {
    report.blocker('EXPECTED_REDIRECT_DUPLICATE', `Flere permanente redirects har samme kilde: ${from}`, '_redirects');
    continue;
  }
  permanentRedirects.set(from, to);
}

function resolveExpectedRoute(route) {
  const visited = new Set();
  let current = route;
  while (!generatedRoutes.has(current)) {
    if (visited.has(current)) return { ok: false, reason: `redirect-loop ved ${current}` };
    visited.add(current);
    const target = permanentRedirects.get(current);
    if (!target) return { ok: false, reason: 'hverken genereret side eller permanent redirect' };
    if (!target.startsWith('/')) return { ok: false, reason: `eksternt redirectmål ${target}` };
    current = target;
  }
  return { ok: true, target: current, redirected: current !== route };
}

let redirectsUsed = 0;
for (const route of expectedRoutes) {
  const result = resolveExpectedRoute(route);
  if (!result.ok) report.blocker('EXPECTED_ROUTE_MISSING', `Tidligere offentlig rute er forsvundet: ${result.reason}`, route);
  else if (result.redirected) redirectsUsed++;
}

report.info('EXPECTED_ROUTES_COVERAGE', `${expectedRoutes.length} versionsstyrede ruter kontrolleret; ${redirectsUsed} opfyldes via permanent redirect`, 'tools/expected-routes.json');
report.finish();
