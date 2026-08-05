#!/usr/bin/env node
/* Genberegner en ledgers rækkehashes mod en bevaringseksport.
 *
 * Brug:
 *   node tools/verify-ledger-hashes.mjs --ledger <fil.ndjson> --export <backup-mappe>
 *
 * Kontrollerer for hver revisionspost med hash_recipe = v2-export-row, at
 * after_hash svarer til rækken i eksporten. Poster uden hash_recipe er
 * historiske (v1-unspecified) og springes bevidst over — de omskrives ikke.
 *
 * Læser kun. Ingen netværk, ingen databaseadgang, ingen skrivning.
 */
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createReport } from './lib/report.mjs';
import { EditorialError } from './lib/editorial-files.mjs';
import { recordHash, RECIPE_VERSION, TABLE_TO_ENTITY, FIELDS } from './lib/record-hash.mjs';

function option(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : null;
}

export function verifyLedgerHashes(ledgerFile, exportDir) {
  const report = createReport('Ledger-rækkehashes');
  const entries = readFileSync(ledgerFile, 'utf8').split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));

  const rows = new Map();
  for (const [table, entity] of Object.entries(TABLE_TO_ENTITY)) {
    const file = join(exportDir, `${table}.json`);
    if (!existsSync(file)) continue;
    for (const row of JSON.parse(readFileSync(file, 'utf8'))) {
      const key = entity === 'season' ? row.season_number : row.id;
      rows.set(`${entity}:${key}`, row);
    }
  }

  let checked = 0;
  let skipped = 0;
  for (const entry of entries) {
    if (entry.hash_recipe !== RECIPE_VERSION) {
      skipped += 1;
      report.info('LEDGER_HASH_SKIPPED', `Historisk post uden ${RECIPE_VERSION} springes over (omskrives ikke)`, entry.revision_id);
      continue;
    }
    for (const change of entry.changes || []) {
      if (change.field !== 'record') continue;
      const row = rows.get(change.record_key);
      if (!row) {
        report.blocker('LEDGER_HASH_ROW_MISSING', `Rækken findes ikke i eksporten: ${change.record_key}`, entry.revision_id);
        continue;
      }
      const entity = change.record_key.split(':')[0];
      if (!FIELDS[entity]) {
        report.blocker('LEDGER_HASH_ENTITY', `Ukendt entitetstype i record_key: ${entity}`, entry.revision_id);
        continue;
      }
      const actual = recordHash(entity, row);
      checked += 1;
      if (actual !== change.after_hash) {
        report.blocker('LEDGER_HASH_MISMATCH', `after_hash svarer ikke til eksporten for ${change.record_key}`, entry.revision_id);
      }
    }
  }

  report.info('LEDGER_HASH_COVERAGE', `${checked} rækkehashes genberegnet · ${skipped} historiske poster sprunget over`, ledgerFile);
  report.finish();
  return { checked, skipped };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const ledger = option('--ledger');
    const exportDir = option('--export');
    if (!ledger || !exportDir) throw new EditorialError('CLI_USAGE', 'Brug --ledger <fil.ndjson> --export <backup-mappe>');
    verifyLedgerHashes(ledger, exportDir);
  } catch (error) {
    console.error(`[BLOCKER] ${error.code || 'LEDGER_HASH_ERROR'}: ${error.message}${error.context ? ` (${error.context})` : ''}`);
    process.exitCode = 1;
  }
}
