/* ═══════════════════════════════════════════════════════════════
   js/supabase.js — Supabase config + data loading (normaliseret model)
   ═══════════════════════════════════════════════════════════════ */

const SUPABASE_URL = 'https://upaxzfytumsijnbhjihd.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVwYXh6Znl0dW1zaWpuYmhqaWhkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzUxNjEwMzIsImV4cCI6MjA5MDczNzAzMn0.GOB9cg8CWmC2Qn73Wg2A9AEoDrOKjB7IXZwndXwfKSk';

// Investor-status fra investor_status-viewet (panel_memberships i databasen
// er sandheden — aldrig hardcodet i frontend). Udfyldes af loadDeals();
// læses af buildInvestorIndex() i helpers.js.
var INVESTOR_STATUS = {};

// Sæson → år (fra seasons-tabellen). Udfyldes af loadDeals().
var SEASON_YEARS = {};

// Virksomheds-slugs (fra companies-tabellen) — slug er nøglen i URL-laget,
// navnet forbliver intern nøgle i aggregeringerne. Udfyldes af loadDeals();
// læses af companyUrl() i helpers.js og slug-opslag på companies.html.
var COMPANY_SLUGS = {};   // name → slug
var COMPANY_NAMES = {};   // slug → name
var COMPANIES = {};       // name → fuld virksomhedsidentitet

// Læsestien går gennem det trykte arkiv (/data/arkiv.json fra seneste
// build) — Supabase er redaktionsdatabase, CDN'en er publikationen.
// Fallback til live REST når arkivet ikke findes (lokal udvikling uden tryk).
var ARKIV = null;
var ARKIV_PROMISE = null;
const REST_PAGE_SIZE = 1000;
const REST_MAX_PAGES = 1000;

async function sbFetchRestAll(path) {
  const cleanPath = path
    .replace(/([?&])(?:limit|offset)=[^&]*&?/g, '$1')
    .replace(/[?&]$/, '');
  const rows = [];
  let offset = 0;
  for (let page = 0; page < REST_MAX_PAGES; page++) {
    const response = await fetch(`${SUPABASE_URL}/rest/v1/${cleanPath}`, {
      headers: {
        'apikey': SUPABASE_KEY,
        'Authorization': `Bearer ${SUPABASE_KEY}`,
        'Prefer': 'count=exact',
        'Range': `${offset}-${offset + REST_PAGE_SIZE - 1}`,
        'Range-Unit': 'items',
      }
    });
    if (!response.ok) {
      console.error('Supabase fejl:', response.status, await response.text());
      throw new Error('Supabase svarede med status ' + response.status);
    }
    const pageRows = await response.json();
    if (!Array.isArray(pageRows)) throw new Error('Supabase-svaret er ikke en liste');
    if (!pageRows.length) return rows;

    const contentRange = response.headers.get('content-range');
    const rangeMatch = contentRange && contentRange.trim().match(/^(\d+)-(\d+)\/(\d+|\*)$/);
    if (contentRange && !rangeMatch) throw new Error(`Supabase returnerede ugyldig Content-Range: ${contentRange}`);
    if (rangeMatch && Number(rangeMatch[1]) !== offset) {
      throw new Error(`Supabase-pagination gentog eller sprang et interval over: forventede start ${offset}, fik ${rangeMatch[1]}`);
    }
    if (rangeMatch && Number(rangeMatch[2]) - Number(rangeMatch[1]) + 1 !== pageRows.length) {
      throw new Error('Supabase-paginationens Content-Range matcher ikke svarets rækkeantal');
    }

    rows.push(...pageRows);
    offset += pageRows.length;
    const total = rangeMatch && rangeMatch[3] !== '*' ? Number(rangeMatch[3]) : null;
    if (total != null && offset >= total) return rows;
  }
  throw new Error(`Supabase-pagination overskred ${REST_MAX_PAGES} sider`);
}

async function sbFetch(path) {
  if (ARKIV === null) {
    if (!ARKIV_PROMISE) {
      ARKIV_PROMISE = (async () => {
        try {
          const r = await fetch('/data/arkiv.json');
          ARKIV = r.ok ? await r.json() : false;
        } catch (e) {
          ARKIV = false;
        } finally {
          ARKIV_PROMISE = null;
        }
        return ARKIV;
      })();
    }
    await ARKIV_PROMISE;
  }
  const key = path.split('?')[0];
  if (ARKIV) {
    if (!Object.prototype.hasOwnProperty.call(ARKIV, key) || !Array.isArray(ARKIV[key])) {
      throw new Error(`Arkivsnapshot mangler den forventede tabel ${key}`);
    }
    return ARKIV[key];
  }
  return sbFetchRestAll(path);
}

// Henter alle deals (med investor-relationer via deal_investors) samt
// investor-status, og returnerer deals i det format resten af koden forventer
async function loadDeals() {
  const [rows, statuses, seasons, companies] = await Promise.all([
    sbFetch('deals?select=id,saeson,afsnit,soeger,andel_tilbudt,beloeb_modtaget,andel_solgt,aftale,company:companies(name,slug,category,status),deal_investors(investor:investors(canonical_name))&order=saeson.asc,afsnit.asc,id.asc'),
    sbFetch('investor_status?select=canonical_name,slug,status,first_season,last_season,panel_seasons&order=canonical_name.asc'),
    sbFetch('seasons?select=season_number,year&order=season_number.asc'),
    sbFetch('companies?select=id,name,slug,category,status,cvr_nummer&order=name.asc,id.asc'),
  ]);

  INVESTOR_STATUS = Object.fromEntries(statuses.map(s => [s.canonical_name, s]));
  SEASON_YEARS = Object.fromEntries(seasons.map(s => [s.season_number, s.year]));
  COMPANY_SLUGS = Object.fromEntries(companies.map(c => [c.name, c.slug]));
  COMPANY_NAMES = Object.fromEntries(companies.map(c => [c.slug, c.name]));
  COMPANIES = Object.fromEntries(companies.map(c => [c.name, c]));

  return rows.map(row => {
    const investorList = row.deal_investors.map(di => di.investor.canonical_name).sort();
    return {
      // Virksomhedsfakta kommer fra companies-relationen — deals ejer kun
      // TV-øjeblikkets tal. Én redigerbar sandhed pr. domænefaktum.
      id:           row.id,
      name:         row.company.name,
      slug:         row.company.slug,
      season:       row.saeson,
      episode:      row.afsnit,
      asked:        row.soeger,
      shareOffered: row.andel_tilbudt,
      received:     row.beloeb_modtaget,
      shareSold:    row.andel_solgt,
      investors:    investorList.join(', '),   // visningsstreng (fx title-attributter)
      investorList,
      category:     row.company.category || '',
      status:       row.company.status || '',
      aftale:       row.aftale,
      // Beregn valuations fra de rå tal. Fuld præcision her; afrunding hører
      // til visningslaget, så en tidlig afrunding ikke flytter en beregning.
      valBefore:    implicitValuation(row.soeger, row.andel_tilbudt),
      valAfter:     implicitValuation(row.beloeb_modtaget, row.andel_solgt),
    };
  });
}

// Implicit værdiansættelse = beløb ÷ andel.
//
// En andel på 0 er IKKE manglende data. Det er en aftale, hvor der ikke blev
// afgivet ejerandel, og så findes der ingen nævner at dividere med. Forskellen
// mellem `null` (ukendt) og `0` (kendt og nul) skal afgøres eksplicit — en
// truthy-test slår de to sammen og udelader rækken i stilhed.
function implicitValuation(amount, sharePercent) {
  if (amount == null || sharePercent == null) return null;   // ukendt
  if (sharePercent === 0) return null;                       // ingen nævner
  return amount / (sharePercent / 100);
}

// Hvorfor en aftale ikke kan indgå i en sammenligning af implicitte priser.
// Returnerer null, når rækken kan indgå. Enhver udeladelse skal kunne
// navngives; ingen række må forsvinde som biprodukt af typekonvertering.
function valuationExclusionReason(deal) {
  if (!deal.aftale) return 'ingen aftale i udsendelsen';
  if (deal.asked == null || deal.shareOffered == null) return 'ufuldstændigt udspil';
  if (deal.received == null || deal.shareSold == null) return 'ufuldstændige aftalevilkår';
  if (deal.shareOffered === 0) return 'tilbudt andel er 0 %';
  if (deal.shareSold === 0) return 'afgivet andel er 0 %';
  // Sammenligningen divideres med udgangsprisen. Et udspil på 0 kr giver en
  // udgangspris på 0, og så findes der ingen procentvis forskel at måle.
  if (deal.asked === 0) return 'udspillets beløb er 0 — ingen udgangspris';
  return null;
}

// ─── Arkivet: efterlivs-events + kilder (fodnoter) ───
// Kaldes kun på sider med sagsprofiler (companies.html). Fejler blødt:
// arkivlaget er berigelse — profilen skal kunne vises uden.
var COMPANY_EVENTS = {};  // company-slug → [events, kronologisk]
var SOURCES = {};         // 'entity_type:entity_id' → [kilder]
var ARCHIVE_EVENTS = [];  // flad liste til forsiden og registre
var ARCHIVE_AVAILABLE = false;

async function loadCompanyArchive() {
  try {
    const [events, sources] = await Promise.all([
      sbFetch('company_events?select=id,event_date,date_precision,event_type,title,description,amount,created_at,updated_at,company:companies(slug)&order=event_date.asc,id.asc'),
      sbFetch('sources?select=id,entity_type,entity_id,field_name,source_name,source_url,note,confidence&order=id.asc'),
    ]);
    ARCHIVE_EVENTS = events;
    COMPANY_EVENTS = {};
    events.forEach(e => {
      (COMPANY_EVENTS[e.company.slug] = COMPANY_EVENTS[e.company.slug] || []).push(e);
    });
    SOURCES = {};
    sources.forEach(s => {
      const k = s.entity_type + ':' + s.entity_id;
      (SOURCES[k] = SOURCES[k] || []).push(s);
    });
    ARCHIVE_AVAILABLE = true;
  } catch (err) {
    ARCHIVE_AVAILABLE = false;
    console.error('Arkiv-data kunne ikke hentes (profilen vises uden efterliv):', err);
  }
}
