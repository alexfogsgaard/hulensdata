#!/usr/bin/env node
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import vm from 'node:vm';

const fixturePath = 'test/fixtures/components/client-renderers.json';
const fixtureBytes = readFileSync(fixturePath);
const fixtureHash = createHash('sha256').update(fixtureBytes).digest('hex');
const fixtures = JSON.parse(fixtureBytes);
const helpersSource = readFileSync('js/helpers.js', 'utf8');
const supabaseSource = readFileSync('js/supabase.js', 'utf8');
const componentsPath = 'js/components.js';
const componentsBytes = readFileSync(componentsPath);
const componentsHash = createHash('sha256').update(componentsBytes).digest('hex');
const componentsSource = componentsBytes.toString('utf8');

const CLIENT_ONLY_RENDERERS = [
  'renderCompanyCard',
  'renderHomepageEvent',
  'renderEditorialStat',
  'renderSkeletonCards',
  'renderSkeletonRows',
  'renderInvestorCard',
];
const STATIC_RENDERERS = [
  'renderCvrLink',
  'renderDealRow',
  'renderInvestorProfile',
  'renderSourceList',
  'renderArchiveEvent',
  'renderCompanyProfile',
  'renderSeasonProfile',
  'renderRegisterEntry',
];

// Udtømmenhedskontrollen dækker både klassiske function-deklarationer og
// const/let/var-renderere med function expression eller arrow.
const RENDER_DECLARATION_PATTERNS = [
  /^[ \t]*(?:async\s+)?function\s+(render[A-Z][A-Za-z0-9_]*)\s*\(/gm,
  /^[ \t]*(?:const|let|var)\s+(render[A-Z][A-Za-z0-9_]*)\s*=\s*(?:async\s+)?function(?:\s+[A-Za-z_$][A-Za-z0-9_$]*)?\s*\(/gm,
  /^[ \t]*(?:const|let|var)\s+(render[A-Z][A-Za-z0-9_]*)\s*=\s*(?:async\s+)?(?:\([^)]*\)|[A-Za-z_$][A-Za-z0-9_$]*)\s*=>/gm,
];

function declaredRendererNames(source) {
  const names = new Set();
  for (const pattern of RENDER_DECLARATION_PATTERNS) {
    for (const match of source.matchAll(pattern)) names.add(match[1]);
  }
  return [...names].sort();
}

function assertRendererClassification(source) {
  assert.deepEqual(
    [...CLIENT_ONLY_RENDERERS, ...STATIC_RENDERERS].sort(),
    declaredRendererNames(source),
    'alle render-funktioner skal være klassificeret som klient-only eller statisk build-dækket',
  );
}

const enumerationFixtureIndex = process.argv.indexOf('--enumeration-fixture');
if (enumerationFixtureIndex !== -1) {
  assertRendererClassification(readFileSync(process.argv[enumerationFixtureIndex + 1], 'utf8'));
  console.log('Renderer-enumereringsfixture: klassifikation komplet');
  process.exit(0);
}

assert.deepEqual(
  declaredRendererNames([
    'const renderArrowFixture = value => value;',
    'let renderFunctionFixture = function(value) { return value; };',
    'var renderNamedFunctionFixture = function local(value) { return value; };',
  ].join('\n')),
  ['renderArrowFixture', 'renderFunctionFixture', 'renderNamedFunctionFixture'],
  'renderer-enumereringen skal dække arrow- og function-expressions via const/let/var',
);

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function clone(value) {
  return structuredClone(value);
}

function createSandbox(source = componentsSource) {
  const context = vm.createContext({ console });
  new vm.Script(helpersSource, { filename: 'js/helpers.js' }).runInContext(context);
  new vm.Script(supabaseSource, { filename: 'js/supabase.js' }).runInContext(context);
  new vm.Script(source, { filename: 'js/components.js' }).runInContext(context);
  assert.equal(vm.runInContext('typeof document', context), 'undefined', 'sandkassen må ikke tilbyde document');
  assert.equal(vm.runInContext('typeof window', context), 'undefined', 'sandkassen må ikke tilbyde window');
  assert.equal(vm.runInContext('typeof fetch', context), 'undefined', 'sandkassen må ikke tilbyde netværk via fetch');
  return context;
}

function render(context, renderer, args, globals = {}) {
  const before = clone(args);
  Object.assign(context, globals, { __componentArgs: args });
  const html = vm.runInContext(`${renderer}(...__componentArgs)`, context);
  assert.equal(typeof html, 'string', `${renderer} skal returnere en HTML-streng`);
  assert.deepEqual(args, before, `${renderer} må ikke mutere input`);
  return html;
}

function parseAttributes(source) {
  const attributes = {};
  for (const match of source.matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    attributes[match[1].toLowerCase()] = match[2] ?? match[3];
  }
  return attributes;
}

function anchorsIn(html) {
  return [...html.matchAll(/<a\b([^>]*)>/gi)].map(match => parseAttributes(match[1]));
}

function assertNoNestedAnchors(html) {
  let depth = 0;
  for (const token of html.matchAll(/<\/?a\b[^>]*>/gi)) {
    if (/^<\/a/i.test(token[0])) {
      depth -= 1;
      assert.ok(depth >= 0, 'anker lukkes uden et åbent anker');
    } else {
      depth += 1;
      assert.ok(depth <= 1, 'HTML må ikke indeholde indlejrede ankre');
    }
  }
  assert.equal(depth, 0, 'alle ankre skal lukkes');
}

function assertKnownCvr(html, cvr) {
  const expectedHref = `https://datacvr.virk.dk/enhed/virksomhed/${encodeURIComponent(cvr)}`;
  const link = anchorsIn(html).find(anchor => anchor.href === expectedHref);
  assert.ok(link, 'kendt CVR skal linke til det URL-encodede officielle register');
  assert.ok((link.rel || '').split(/\s+/).includes('noopener'), 'CVR-link skal have rel="noopener"');
  assert.match(html, new RegExp(`CVR ${escapeHtml(cvr).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`), 'CVR-nummeret skal vises escaped');
}

function assertNullCvr(html) {
  assert.match(html, /CVR ikke dokumenteret|>Ikke dokumenteret</, 'NULL-CVR skal forklares eksplicit');
  assert.ok(!anchorsIn(html).some(anchor => /^https:\/\/datacvr\.virk\.dk\//.test(anchor.href || '')), 'NULL-CVR må ikke blive et link');
}

function assertEscaped(html, hostileText, minimumOccurrences) {
  assert.ok(!html.includes(hostileText), 'fjendtlig DB-tekst må ikke stå råt i HTML');
  const occurrences = html.split(escapeHtml(hostileText)).length - 1;
  assert.ok(occurrences >= minimumOccurrences, `alle viste DB-tekstfelter skal escapes (forventede mindst ${minimumOccurrences}, fandt ${occurrences})`);
}

function assertNullHonesty(html) {
  for (const label of ['Kategori ikke dokumenteret', 'Ukendt status', 'Pitchede uden aftale']) {
    assert.ok(html.includes(label), `NULL-tilstanden skal vises som "${label}"`);
  }
}

function assertExternalNoopener(html) {
  for (const anchor of anchorsIn(html)) {
    if (!/^https?:\/\//i.test(anchor.href || '')) continue;
    assert.ok((anchor.rel || '').split(/\s+/).includes('noopener'), `eksternt link mangler rel="noopener": ${anchor.href}`);
  }
}

function buildOutputs(source = componentsSource) {
  const context = createSandbox(source);
  const known = fixtures.companyCardKnown;
  const unknown = fixtures.companyCardNull;
  const investor = fixtures.investorCard;
  const event = fixtures.homepageEvent;
  const stat = fixtures.editorialStat;

  const commonCompanyGlobals = {
    COMPANY_SLUGS: {
      [known.name]: 'kendt-virksomhed',
      [unknown.name]: 'uoplyst-virksomhed',
      [event.company.name]: 'haendelses-virksomhed',
    },
    COMPANIES: {
      [known.name]: known.company,
      [unknown.name]: unknown.company,
    },
    INVESTOR_STATUS: {
      [investor.investor.name]: { slug: 'test-investor' },
    },
  };

  return {
    companyKnown: render(context, 'renderCompanyCard', [known.name, clone(known.deals)], commonCompanyGlobals),
    companyNull: render(context, 'renderCompanyCard', [unknown.name, clone(unknown.deals)], commonCompanyGlobals),
    investor: render(context, 'renderInvestorCard', [clone(investor.investor), investor.latestSeason], commonCompanyGlobals),
    homepageEvent: render(context, 'renderHomepageEvent', [clone(event.event), clone(event.company)], commonCompanyGlobals),
    editorialStat: render(context, 'renderEditorialStat', [stat.label, stat.value, stat.note], commonCompanyGlobals),
    skeletonCards: render(context, 'renderSkeletonCards', [2], commonCompanyGlobals),
    skeletonRows: render(context, 'renderSkeletonRows', [2, 10], commonCompanyGlobals),
  };
}

function assertContracts(outputs) {
  for (const [renderer, html] of Object.entries(outputs)) {
    assertNoNestedAnchors(html);
    assertExternalNoopener(html);
    assert.ok(!/\b(?:document|window)\b/.test(html), `${renderer} må ikke lække DOM-referencer til output`);
  }
  assertKnownCvr(outputs.companyKnown, fixtures.companyCardKnown.company.cvr_nummer);
  assertNullCvr(outputs.companyNull);
  assertNullHonesty(outputs.companyNull);
  for (const [key, minimumOccurrences] of Object.entries({ companyKnown: 4, investor: 2, homepageEvent: 2, editorialStat: 3 })) {
    assertEscaped(outputs[key], fixtures.hostileText, minimumOccurrences);
  }
}

const first = buildOutputs();
assertContracts(first);
const second = buildOutputs();
assertContracts(second);
assert.deepEqual(second, first, 'to identiske kørsler skal give identisk output');

assertRendererClassification(componentsSource);
for (const renderer of CLIENT_ONLY_RENDERERS) {
  assert.ok(declaredRendererNames(componentsSource).includes(renderer), `${renderer} skal findes i components.js`);
}

const mutations = [];
function mutationCaught(label, mutateAndAssert) {
  assert.throws(mutateAndAssert, undefined, `${label}: mutationen skulle blive afvist`);
  mutations.push(label);
}

mutationCaught('indlejrede ankre', () => assertNoNestedAnchors('<a href="/ydre/"><span><a href="/indre/">Indre</a></span></a>'));
mutationCaught('kendt CVR-link', () => assertKnownCvr(first.companyKnown.replace('datacvr.virk.dk', 'example.invalid'), fixtures.companyCardKnown.company.cvr_nummer));
mutationCaught('NULL-CVR', () => assertNullCvr(first.companyNull.replace('CVR ikke dokumenteret', '<a href="https://datacvr.virk.dk/enhed/virksomhed/null">CVR null</a>')));
mutationCaught('escaping', () => assertEscaped(first.editorialStat.replace(escapeHtml(fixtures.hostileText), fixtures.hostileText), fixtures.hostileText, 3));
for (const label of ['Kategori ikke dokumenteret', 'Ukendt status', 'Pitchede uden aftale']) {
  mutationCaught(`NULL-ærlighed: ${label}`, () => assertNullHonesty(first.companyNull.replace(label, 'Ukendt')));
}
mutationCaught('DOM-frihed', () => {
  const mutatedSource = componentsSource.replace(
    'function renderCompanyCard(name, deals) {',
    'function renderCompanyCard(name, deals) { document.body;',
  );
  assert.notEqual(mutatedSource, componentsSource, 'DOM-mutationen skal ændre kilden i hukommelsen');
  buildOutputs(mutatedSource);
});
mutationCaught('input-immutabilitet', () => {
  const mutatedSource = componentsSource.replace(
    'function renderCompanyCard(name, deals) {',
    "function renderCompanyCard(name, deals) { deals[0].category = 'muteret';",
  );
  assert.notEqual(mutatedSource, componentsSource, 'inputmutationen skal ændre kilden i hukommelsen');
  buildOutputs(mutatedSource);
});
mutationCaught('eksterne links', () => assertExternalNoopener(first.companyKnown.replace(' rel="noopener"', '')));

const enumerationFixtureDirectory = mkdtempSync(join(tmpdir(), 'hulensdata-renderer-enumeration-'));
try {
  const mutatedSource = `${componentsSource}\nconst renderUnclassifiedFixture = value => \`<div>\${value}</div>\`;\n`;
  const mutationPath = join(enumerationFixtureDirectory, 'components-const-arrow.js');
  writeFileSync(mutationPath, mutatedSource);
  const child = spawnSync(process.execPath, [process.argv[1], '--enumeration-fixture', mutationPath], { encoding: 'utf8' });
  const output = `${child.stdout || ''}${child.stderr || ''}`;
  assert.notEqual(child.status, 0, 'uklassificeret const-arrow-renderer skulle give en fejlet exit code');
  assert.match(output, /alle render-funktioner skal være klassificeret/, 'const-arrow-mutationen skulle ramme klassifikationsværnet');
  mutations.push('renderer-enumerering: const-arrow');
} finally {
  rmSync(enumerationFixtureDirectory, { recursive: true, force: true });
}

assert.equal(
  createHash('sha256').update(readFileSync(fixturePath)).digest('hex'),
  fixtureHash,
  'fixturefilen skal være uændret efter mutationstestene',
);
assert.equal(
  createHash('sha256').update(readFileSync(componentsPath)).digest('hex'),
  componentsHash,
  'js/components.js skal være uændret efter renderer-mutationstesten',
);

console.log(`Komponentkontrakter: ${CLIENT_ONLY_RENDERERS.length} klient-only renderere · DOM-fri · offline · deterministisk`);
console.log(`Kontrakter: ingen indlejrede ankre · CVR/NULL · escaping · NULL-ærlighed · ingen inputmutation · rel=noopener`);
console.log(`Mutationer fanget: ${mutations.length} · fixtures gendannet/uændret`);
