#!/usr/bin/env node
// Værn mod tavse eksklusioner i analysegrundlaget.
//
// Baggrund: `andel_solgt = 0` er falsy i JavaScript. Så længe de implicitte
// værdiansættelser blev afgjort med en truthy-test, forsvandt to reelle
// aftaler ud af prissammenligningen, uden at nogen tælling viste det.
// Denne fil holder tre ting fast:
//
//   1. `0`, `null` og positive tal behandles forskelligt og bevidst.
//   2. Enhver aftale, der ikke indgår i prissammenligningen, har en
//      navngiven årsag — populationen går altid op.
//   3. De globale nøgletal afgøres af fravær af data, ikke af sandhedsværdi.

import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';
import { createReport } from './lib/report.mjs';

const report = createReport('Analysepopulation');

function sandbox(arkiv) {
  const ctx = createContext({ console });
  for (const fil of ['js/helpers.js', 'js/supabase.js']) {
    runInContext(readFileSync(fil, 'utf8'), ctx, { filename: fil });
  }
  ctx.__arkiv = arkiv;
  runInContext(`sbFetch = async (path) => {
    const key = path.split('?')[0];
    if (!__arkiv[key]) throw new Error('ukendt tabel i arkiv: ' + key);
    return __arkiv[key];
  };`, ctx);
  return ctx;
}

const call = (ctx, expr, arg) => {
  ctx.__arg = arg;
  return runInContext(`${expr}(__arg)`, ctx);
};

/* ── 1. Enhedstest af de to rene funktioner ─────────────────────────────── */

const unitCtx = sandbox({});
const valuation = (amount, share) => {
  unitCtx.__a = amount; unitCtx.__s = share;
  return runInContext('implicitValuation(__a, __s)', unitCtx);
};

assert.equal(valuation(100000, 5), 2000000, 'almindelig beregning');
assert.equal(valuation(null, 5), null, 'ukendt beløb giver null');
assert.equal(valuation(100000, null), null, 'ukendt andel giver null');
assert.equal(valuation(100000, 0), null, 'andel 0 giver null — ingen nævner');
assert.equal(valuation(0, 20), 0, 'et beløb på 0 er et tal, ikke fravær af data');

// Fuld præcision: afrunding hører til visningslaget.
assert.equal(valuation(200000, 15), 200000 / 0.15, 'ingen tidlig afrunding');
assert.ok(!Number.isInteger(valuation(200000, 15)), 'værdien afrundes ikke i beregningslaget');

const reason = deal => call(unitCtx, 'valuationExclusionReason', deal);
const complete = { aftale: true, asked: 100000, shareOffered: 5, received: 250000, shareSold: 20 };
assert.equal(reason(complete), null, 'komplet aftale indgår');
assert.equal(reason({ ...complete, aftale: false }), 'ingen aftale i udsendelsen');
assert.equal(reason({ ...complete, asked: null }), 'ufuldstændigt udspil');
assert.equal(reason({ ...complete, shareSold: null }), 'ufuldstændige aftalevilkår');
assert.equal(reason({ ...complete, shareOffered: 0 }), 'tilbudt andel er 0 %');
assert.equal(reason({ ...complete, shareSold: 0 }), 'afgivet andel er 0 %');
// Sammenligningen divideres med udgangsprisen. Den gamle truthy-test
// beskyttede tilfældigt mod et udspil på 0; det skal nu være et bevidst værn.
assert.equal(reason({ ...complete, asked: 0 }), 'udspillets beløb er 0 — ingen udgangspris');
// Regression: en aftale med 0 % afgivet andel må have en NAVNGIVEN årsag —
// ikke samme årsag som manglende data.
assert.notEqual(reason({ ...complete, shareSold: 0 }), reason({ ...complete, shareSold: null }),
  '0 % og ukendt andel må ikke give samme eksklusionsårsag');

/* ── 1b. Procentandele skal summe til 100 ───────────────────────────────── */

const shares = (counts, decimals = 0) => {
  unitCtx.__c = counts; unitCtx.__d = decimals;
  return runInContext('percentShares(__c, __d)', unitCtx);
};
const sums = (counts, decimals = 0) =>
  Number(shares(counts, decimals).reduce((a, b) => a + b, 0).toFixed(decimals));

// Den fordeling, der faktisk gav 101 % i investortabellen.
assert.equal(sums([117, 68, 11, 1, 2]), 100, 'investorfordelingen skal summe til 100');
assert.equal(sums([117, 68, 11, 1, 2], 1), 100, 'også med én decimal');
assert.deepEqual(shares([117, 68, 11, 1, 2], 1), [58.8, 34.2, 5.5, 0.5, 1],
  'én decimal bevarer den lille gruppe frem for at vise 0 %');
assert.equal(sums([6, 5, 4, 4, 4, 2, 1, 1, 1], 1), 100, 'hændelsestyperne skal summe til 100');
assert.equal(sums([151, 37, 8]), 100, 'proportionsstriben skal summe til 100');
for (const counts of [[1], [1, 1, 1], [1, 1, 1, 1, 1, 1, 1], [2, 1], [999, 1], [1, 1, 1, 1, 1, 1]]) {
  assert.equal(sums(counts), 100, `fordelingen ${counts.join('+')} skal summe til 100`);
  assert.equal(sums(counts, 1), 100, `fordelingen ${counts.join('+')} skal summe til 100 med decimal`);
}
assert.deepEqual(shares([0, 0]), [0, 0], 'en tom helhed giver nul, ikke NaN');
assert.ok(shares([117, 68, 11, 1, 2]).every(v => v >= 0), 'andele er aldrig negative');
// Ingen gruppe med rækker må forsvinde til 0 % i de tabeller, der bruger decimal.
assert.ok(shares([117, 68, 11, 1, 2], 1).every(v => v > 0), 'en gruppe med mindst én række vises ikke som 0 %');

/* ── 2. Regressionsfixture gennem den rigtige mapping ───────────────────── */

const fixtureDeal = (over = {}) => ({
  id: 1, saeson: 1, afsnit: 1, soeger: 100000, andel_tilbudt: 10,
  beloeb_modtaget: 200000, andel_solgt: 20, aftale: true,
  company: { name: 'Fixture', slug: 'fixture', category: null, status: 'aktiv' },
  deal_investors: [{ investor: { canonical_name: 'Testløve' } }],
  ...over,
});

const fixture = {
  deals: [
    fixtureDeal({ id: 1 }),
    fixtureDeal({ id: 2, andel_solgt: 0, beloeb_modtaget: 20000 }),   // aftale uden ejerandel
    fixtureDeal({ id: 3, beloeb_modtaget: 0 }),                        // beløb 0, andel kendt
    fixtureDeal({ id: 4, beloeb_modtaget: null, andel_solgt: null, aftale: false, deal_investors: [] }),
    fixtureDeal({ id: 5, soeger: 0 }),                                 // udspil 0 kr → udgangspris 0
  ],
  investor_status: [], seasons: [{ season_number: 1, year: 2015 }],
  companies: [{ id: 1, name: 'Fixture', slug: 'fixture', category: null, status: 'aktiv', cvr_nummer: null }],
};

const ctx = sandbox(fixture);
const mapped = await runInContext('loadDeals()', ctx);
const byId = Object.fromEntries(mapped.map(d => [d.id, d]));

assert.equal(byId[2].shareSold, 0, 'en andel på 0 skal overleve mappingen som 0, ikke null');
assert.equal(byId[2].valAfter, null, 'ingen implicit pris uden nævner');
assert.equal(call(ctx, 'valuationExclusionReason', byId[2]), 'afgivet andel er 0 %');
assert.equal(byId[3].received, 0, 'et beløb på 0 skal overleve mappingen som 0');
assert.equal(byId[3].valAfter, 0, 'beløb 0 med kendt andel giver prisen 0, ikke ukendt');
assert.equal(byId[3].aftale, true, 'et beløb på 0 er stadig en aftale i udsendelsen');
assert.equal(byId[5].valBefore, 0, 'et udspil på 0 kr giver udgangsprisen 0, ikke ukendt');
assert.equal(call(ctx, 'valuationExclusionReason', byId[5]), 'udspillets beløb er 0 — ingen udgangspris');

// Ingen række i populationen må kunne give division med 0 i ændringsberegningen.
for (const deal of mapped) {
  if (call(ctx, 'valuationExclusionReason', deal) !== null) continue;
  assert.notEqual(deal.valBefore, 0, `deal ${deal.id} ville dividere med 0`);
  const change = (deal.valAfter - deal.valBefore) / deal.valBefore * 100;
  assert.ok(Number.isFinite(change), `deal ${deal.id} giver en ikke-endelig ændring`);
}

ctx.__mapped = mapped;
const stats = runInContext('getGlobalStats(__mapped)', ctx);
assert.equal(stats.dealsClosed, 4, 'aftaler tælles på fravær af data, ikke på sandhedsværdi');
assert.equal(stats.totalReceived, 420000, 'et beløb på 0 må ikke falde ud af summen');

/* ── 3. Invarianter mod det rigtige snapshot ────────────────────────────── */

const snapshotPath = 'data/arkiv.json';
if (!existsSync(snapshotPath)) {
  report.blocker('SNAPSHOT_MISSING', `${snapshotPath} mangler — kør prepare:data før denne test`, snapshotPath);
} else {
  const arkiv = JSON.parse(readFileSync(snapshotPath, 'utf8'));
  const live = sandbox(arkiv);
  const deals = await runInContext('loadDeals()', live);
  live.__deals = deals;
  const globals = runInContext('getGlobalStats(__deals)', live);

  // Invariant A: `dealsClosed` og den genererede kolonne skal være enige.
  const generated = deals.filter(d => d.aftale).length;
  if (globals.dealsClosed !== generated) {
    report.blocker('CLOSED_MISMATCH',
      `dealsClosed (${globals.dealsClosed}) er uenig med aftale-kolonnen (${generated})`, snapshotPath);
  }

  // Invariant B: populationen går op. Hver aftale i udsendelsen indgår enten
  // i prissammenligningen eller bærer en navngiven eksklusionsårsag.
  const closed = deals.filter(d => d.aftale);
  const buckets = new Map();
  let included = 0;
  for (const deal of closed) {
    const why = call(live, 'valuationExclusionReason', deal);
    if (why === null) {
      included += 1;
      // Invariant D: en inkluderet række må aldrig dividere med 0.
      if (!(deal.valBefore > 0)) {
        report.blocker('ZERO_DENOMINATOR',
          `deal ${deal.id} (${deal.name}) indgår med udgangsprisen ${deal.valBefore}`, snapshotPath);
      }
      continue;
    }
    if (!buckets.has(why)) buckets.set(why, []);
    buckets.get(why).push(`${deal.id}:${deal.name}`);
  }
  const excluded = [...buckets.values()].reduce((sum, list) => sum + list.length, 0);
  if (included + excluded !== closed.length) {
    report.blocker('POPULATION_LEAK',
      `${closed.length} aftaler, men ${included} indgår og ${excluded} er udeladt`, snapshotPath);
  }

  // Invariant C: hver udeladelse har en ikke-tom årsag.
  for (const [why, ids] of buckets) {
    if (!why || !why.trim()) report.blocker('UNNAMED_EXCLUSION', 'Udeladelse uden årsag', ids.join(', '));
  }

  console.log(`Aftaler i udsendelsen: ${closed.length} · i prissammenligningen: ${included} · udeladt: ${excluded}`);
  for (const [why, ids] of [...buckets].sort((a, b) => b[1].length - a[1].length)) {
    console.log(`  udeladt (${ids.length}): ${why} — ${ids.join(', ')}`);
  }
  console.log(`Nøgletal: ${globals.dealsClosed} aftaler · kr ${globals.totalReceived.toLocaleString('da-DK')} · ${globals.pitches} pitches`);
}

report.finish();
