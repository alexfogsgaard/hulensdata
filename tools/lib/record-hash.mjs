/* Kanonisk rækkehash til revisionsledgeren.
 *
 * BAGGRUND. `revision-entry.schema.json` kræver before_hash/after_hash, men
 * definerede aldrig hvordan de beregnes. To revisioner nåede derfor at bruge to
 * forskellige recepter, og hashene blev indbyrdes usammenlignelige — et
 * revisionsspor, der ser efterprøvbart ud uden at være det. Denne fil gør
 * opskriften eksplicit, versioneret og maskinelt reproducerbar.
 *
 * OPSKRIFT v2-export-row:
 *   grundlag      rækken som den står i bevaringseksporten (tools/backup.sh),
 *                 altså den fulde, flade tabelrække med alle kolonner. Valgt
 *                 frem for det publicerede snapshot, fordi snapshottet udelader
 *                 kolonner (website/description/bio) og indlejrer relationer;
 *                 en hash over det ville være tavst delvis.
 *   felter        eksplicit liste pr. entitetstype, se FIELDS. Et ukendt felt i
 *                 inputtet er en fejl, ikke noget der ignoreres. En ny kolonne
 *                 kræver derfor en bevidst ændring af opskriften — og en ny
 *                 version.
 *   normalisering felter sorteres alfabetisk. null bevares som null. Heltal-
 *                 værdige tal skrives uden decimaler (7.0 → 7), så JSON-
 *                 afsenderens formatering ikke ændrer hashen. Alt andet
 *                 serialiseres som JSON-tekst.
 *   serialisering JSON.stringify over et objekt med sorterede nøgler, ingen
 *                 mellemrum, ingen ASCII-escaping. UTF-8.
 *   hash          sha256, hex, små bogstaver.
 *
 * REPRODUCÉRBARHED. Givet `backup/<dato>/` kan enhver genberegne hashene med
 * tools/verify-ledger-hashes.mjs. Tidsstempler indgår bevidst: before/after på
 * en konkret ændring skal afspejle rækken som den faktisk så ud.
 *
 * HISTORIK. Poster uden `hash_recipe` er fra før denne fil og er v1-unspecified.
 * De omskrives ikke. En tavs migrering af et revisionsspor ville underminere
 * præcis den egenskab, sporet findes for.
 */
import { createHash } from 'node:crypto';
import { EditorialError } from './editorial-files.mjs';

export const RECIPE_VERSION = 'v2-export-row';
export const KNOWN_RECIPES = new Set(['v1-unspecified', 'v2-export-row']);

/* Eksplicit feltliste pr. entitetstype — svarer til tabellernes kolonner i
 * bevaringseksporten. Rækkefølgen her er uden betydning; hashen sorterer selv. */
export const FIELDS = {
  season: ['note', 'season_number', 'year'],
  investor: ['bio', 'canonical_name', 'created_at', 'id', 'initials', 'proff_url', 'short_bio', 'slug', 'updated_at', 'website_url'],
  panel_membership: ['investor_id', 'role', 'season_number'],
  company: ['category', 'created_at', 'cvr_nummer', 'description', 'id', 'name', 'slug', 'status', 'updated_at', 'website'],
  deal: ['afsnit', 'aftale', 'andel_solgt', 'andel_tilbudt', 'beloeb_modtaget', 'company_id', 'id', 'saeson', 'soeger'],
  deal_investor: ['amount', 'deal_id', 'equity', 'investor_id'],
  company_event: ['amount', 'company_id', 'created_at', 'date_precision', 'description', 'event_date', 'event_type', 'id', 'title', 'updated_at'],
  source: ['confidence', 'created_at', 'entity_id', 'entity_type', 'field_name', 'id', 'note', 'source_date', 'source_name', 'source_url'],
};

/* Eksporttabel → entitetstype. Ledgeren bruger ental. */
export const TABLE_TO_ENTITY = {
  seasons: 'season', investors: 'investor', panel_memberships: 'panel_membership',
  companies: 'company', deals: 'deal', deal_investors: 'deal_investor',
  company_events: 'company_event', sources: 'source',
};

function normalise(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value)) return value;
  return value;
}

export function canonicalRecord(entityType, row) {
  const fields = FIELDS[entityType];
  if (!fields) throw new EditorialError('RECORD_HASH_ENTITY', `Ukendt entitetstype: ${entityType}`);
  if (row === null || typeof row !== 'object' || Array.isArray(row)) {
    throw new EditorialError('RECORD_HASH_ROW', `Rækken skal være et objekt: ${entityType}`);
  }
  const unknown = Object.keys(row).filter(key => !fields.includes(key));
  if (unknown.length) {
    throw new EditorialError('RECORD_HASH_UNKNOWN_FIELD', `Felt uden plads i opskriften: ${unknown.join(', ')}`, entityType);
  }
  const missing = fields.filter(key => !(key in row));
  if (missing.length) {
    throw new EditorialError('RECORD_HASH_MISSING_FIELD', `Felt mangler i rækken: ${missing.join(', ')}`, entityType);
  }
  const canonical = {};
  for (const key of [...fields].sort()) canonical[key] = normalise(row[key]);
  return JSON.stringify(canonical);
}

export function recordHash(entityType, row) {
  return createHash('sha256').update(canonicalRecord(entityType, row), 'utf8').digest('hex');
}

export function recordKey(entityType, row) {
  const key = entityType === 'season' ? row.season_number : row.id;
  if (key === undefined) throw new EditorialError('RECORD_HASH_KEY', `Rækken mangler nøgle: ${entityType}`);
  return `${entityType}:${key}`;
}
