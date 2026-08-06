/* ═══════════════════════════════════════════════════════════════
   js/helpers.js — Delte hjælpefunktioner brugt på tværs af sider
   ═══════════════════════════════════════════════════════════════ */

// Escape HTML-specialtegn — brug ved al interpolation af DB-data i innerHTML
function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Formatér tal til dansk valuta
const fmt = n => n == null ? '—' : 'kr ' + n.toLocaleString('da-DK');

// Kompakt beløbsformat til nøgletal: kr 450k / kr 2.0M
const fmtShort = n => n == null ? '—' : n >= 1000000 ? `kr ${(n/1000000).toFixed(1)}M` : `kr ${(n/1000).toFixed(0)}k`;

// Formatér procent
const pct = n => n == null ? '—' : n + '%';

// Ukendte domæneværdier skal forklares, ikke skjules bag en tankestreg.
const knownMoney = n => n == null ? 'Ikke dokumenteret' : fmt(n);
const knownPercent = n => n == null ? 'Ikke dokumenteret' : pct(n);
const episodeLabel = deal => deal.episode == null
  ? `Sæson ${deal.season} · Afsnit ikke dokumenteret`
  : `Sæson ${deal.season} · Afsnit ${deal.episode}`;

// URL'er til profilerne = de statisk trykte bind (/virksomheder/, /loever/).
// Navne-param kun som fallback hvis slug mangler (bør ikke ske).
function companyUrl(name) {
  const slug = COMPANY_SLUGS[name];
  return slug ? '/virksomheder/' + encodeURIComponent(slug) + '/'
              : 'companies.html?name=' + encodeURIComponent(name);
}
function investorUrl(name) {
  const st = INVESTOR_STATUS[name];
  return st && st.slug ? '/loever/' + encodeURIComponent(st.slug) + '/'
                       : 'investors.html?name=' + encodeURIComponent(name);
}

// Kilder for en entitet (fodnoter) — tom liste hvis arkivlaget ikke er loadet
function sourcesFor(entityType, entityId) {
  return (typeof SOURCES !== 'undefined' && SOURCES[entityType + ':' + entityId]) || [];
}

// Arkivdato med præcisionsærlighed: "2018" ≠ "17.04.2018"
function fmtEventDate(isoDate, precision) {
  const [y, m, d] = isoDate.split('-');
  if (precision === 'day') return `${d}.${m}.${y}`;
  if (precision === 'month') return `${m}.${y}`;
  return y;
}

// Byg investor-indeks: aggregater udledes af deals-data (observerbar sandhed),
// status/panel-sæsoner kommer fra investor_status-viewet (redaktionel sandhed,
// udfyldt i INVESTOR_STATUS af loadDeals). Intet er hardcodet.
// Returnerer { investors: [...], latestSeason }
function buildInvestorIndex(deals) {
  const latestSeason = Math.max(...deals.map(d => d.season));
  const map = {};
  deals.forEach(d => {
    d.investorList.forEach(inv => {
      if (!map[inv]) map[inv] = {
        name: inv, deals: 0, received: 0, seasons: new Set(),
        latestSeasonDeals: 0, latestSeasonReceived: 0, shares: [],
        bySeason: {}, largest: null,
      };
      const m = map[inv];
      m.deals++;
      m.received += d.received || 0;
      m.seasons.add(d.season);
      m.shares.push(d.shareSold);
      const bs = m.bySeason[d.season] || (m.bySeason[d.season] = { deals: 0, received: 0 });
      bs.deals++;
      bs.received += d.received || 0;
      if ((d.received || 0) > (m.largest ? m.largest.received : 0)) {
        m.largest = { name: d.name, received: d.received };
      }
      if (d.season === latestSeason) {
        m.latestSeasonDeals++;
        m.latestSeasonReceived += d.received || 0;
      }
    });
  });
  const investors = Object.values(map);
  investors.forEach(m => {
    m.avgShare = avg(m.shares);
    const st = INVESTOR_STATUS[m.name];
    m.status = st ? st.status : 'tidligere';
    m.panelSeasons = st && st.panel_seasons ? st.panel_seasons : [...m.seasons].sort((a, b) => a - b);
  });
  return { investors, latestSeason };
}

// Procentandele af samme helhed, afrundet så de summer til præcis 100.
//
// Almindelig afrunding pr. række gav 101 % i investortabellen (59 + 34 + 6 +
// 1 + 1). Største-rest-metoden fordeler forskellen til de andele, der taber
// mest ved nedrunding — så tabellen kan læses som den fordeling, den er.
// Bruges KUN på andele af én fælles helhed, aldrig på dækningstal, hvor hver
// procent har sin egen nævner.
// `decimals` styrer opløsningen. Nul decimaler er nok, når grupperne er
// store; med små grupper er én decimal nødvendig, for at en gruppe på én
// række ikke ender med at vise 0 %.
function percentShares(counts, decimals = 0) {
  const scale = 100 * 10 ** decimals;
  const total = counts.reduce((sum, value) => sum + value, 0);
  if (!total) return counts.map(() => 0);
  const exact = counts.map(value => value / total * scale);
  const units = exact.map(Math.floor);
  const order = exact
    .map((value, index) => ({ index, rest: value - Math.floor(value) }))
    .sort((a, b) => b.rest - a.rest || a.index - b.index);
  let remaining = scale - units.reduce((sum, value) => sum + value, 0);
  for (let i = 0; i < order.length && remaining > 0; i += 1, remaining -= 1) {
    units[order[i].index] += 1;
  }
  return units.map(value => value / 10 ** decimals);
}

// Andel som dansk tekst med fast antal decimaler, så en kolonne flugter.
function shareLabel(value, decimals = 0) {
  return value.toLocaleString('da-DK', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

// Gennemsnit af array (ignorerer null)
function avg(arr) {
  const valid = arr.filter(x => x != null && isFinite(x));
  return valid.length ? valid.reduce((a, b) => a + b, 0) / valid.length : null;
}

// Profildata for én investor — beriger et buildInvestorIndex-element med
// mønstre, der kun bruges på profilsiden (median, partnere, solo-andel)
function buildInvestorProfile(m, allDeals) {
  const dealList = allDeals.filter(d => d.investorList.includes(m.name));
  const panelDeals = allDeals.filter(d => m.panelSeasons.includes(d.season));
  const received = dealList.map(d => d.received).filter(v => v != null).sort((a, b) => a - b);
  const mid = received.length / 2;
  const medianDeal = received.length
    ? (received.length % 2 ? received[Math.floor(mid)] : (received[mid - 1] + received[mid]) / 2)
    : null;

  const partnerCounts = {};
  let solo = 0;
  dealList.forEach(d => {
    const others = d.investorList.filter(i => i !== m.name);
    if (others.length === 0) solo++;
    others.forEach(p => partnerCounts[p] = (partnerCounts[p] || 0) + 1);
  });
  const partners = Object.entries(partnerCounts)
    .sort((a, b) => b[1] - a[1])
    .map(([name, count]) => ({ name, count }));

  return {
    m,
    dealList,
    panelPitchCount: panelDeals.length,
    knownAmountCount: dealList.filter(d => d.received != null).length,
    knownShareCount: dealList.filter(d => d.shareSold != null).length,
    companyCount: new Set(dealList.map(d => d.name)).size,
    medianDeal,
    partners,
    solo,
    shared: dealList.length - solo,
  };
}

const RELATED_COMPANIES_EXPLANATION = 'Relaterede virksomheder deler mindst én registreret investor i TV-aftalerne.';

// Profildata for én virksomhed — kapitalhistorik, investornetværk og sæsonkontekst
function buildCompanyProfile(name, allDeals) {
  const dealList = allDeals.filter(d => d.name === name);
  if (dealList.length === 0) return null;

  const latest = dealList[dealList.length - 1];
  const totalReceived = dealList.reduce((s, d) => s + (d.received || 0), 0);
  const totalAsked = dealList.reduce((s, d) => s + (d.asked || 0), 0);
  // En samlet andel på 0 er et kendt tal, ikke fravær af data. Kun når ingen
  // af aftalerne har en registreret andel, er summen ukendt.
  const knownShares = dealList.filter(d => d.shareSold != null);
  const totalShareSold = knownShares.length ? knownShares.reduce((s, d) => s + d.shareSold, 0) : null;
  const lastValAfter = [...dealList].reverse().find(d => d.valAfter != null)?.valAfter ?? null;
  const investors = [...new Set(dealList.flatMap(d => d.investorList))];
  const seasonSpan = [...new Set(dealList.map(d => 'S' + d.season))].join(' · ');

  // Relaterede virksomheder = deler investorer (ecosystem-loop).
  // Vægt = antal fælles investorer på tværs af deals.
  const relatedCounts = {};
  if (investors.length) {
    allDeals.forEach(d => {
      if (d.name === name) return;
      const overlap = d.investorList.filter(i => investors.includes(i)).length;
      if (overlap) relatedCounts[d.name] = (relatedCounts[d.name] || 0) + overlap;
    });
  }
  const related = Object.entries(relatedCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([n, count]) => ({ name: n, count }));

  // Sæsonkontekst pr. deal: placering blandt sæsonens deals + sæsonmedian
  const seasonContext = dealList.map(d => {
    if (d.received == null) return null;
    const sd = allDeals.filter(x => x.season === d.season && x.received != null).sort((a, b) => b.received - a.received);
    const vals = sd.map(x => x.received).sort((a, b) => a - b);
    const mid = vals.length / 2;
    return {
      rank: sd.indexOf(d) + 1,
      total: sd.length,
      median: vals.length % 2 ? vals[Math.floor(mid)] : (vals[mid - 1] + vals[mid]) / 2,
    };
  });

  // Arkivlaget: efterlivs-events (med kilder) + revisionsdato.
  // Events bor i COMPANY_EVENTS (loadCompanyArchive) — tom liste hvis ikke loadet.
  const slug = typeof COMPANY_SLUGS !== 'undefined' ? COMPANY_SLUGS[name] : null;
  const events = ((typeof COMPANY_EVENTS !== 'undefined' && COMPANY_EVENTS[slug]) || [])
    .map(e => ({ ...e, sources: sourcesFor('company_event', e.id) }));
  const revisionDates = events.map(event => event.updated_at).filter(Boolean).sort();
  const revised = revisionDates.length ? revisionDates[revisionDates.length - 1].slice(0, 10) : null;

  const company = (typeof COMPANIES !== 'undefined' && COMPANIES[name]) || {
    id: null,
    name,
    slug,
    category: latest.category || null,
    status: latest.status || 'ukendt',
    cvr_nummer: null,
  };
  const companySources = company.id ? sourcesFor('company', company.id) : [];
  const dealSources = dealList.flatMap(deal => sourcesFor('deal', deal.id));
  const eventSources = events.flatMap(event => event.sources || []);
  const allSources = [...new Map(
    [...companySources, ...dealSources, ...eventSources].map(source => [source.id, source])
  ).values()];
  const registers = [...new Set(events.flatMap(event => {
    if (event.event_type === 'exit') return ['exits'];
    if (['bankruptcy', 'closed'].includes(event.event_type)) return ['konkurser'];
    if (['cancelled', 'renegotiated'].includes(event.event_type)) return ['kollapsede-deals'];
    return [];
  }))];

  return { name, company, dealList, latest, totalReceived, totalAsked, totalShareSold, lastValAfter, investors, seasonSpan, related, seasonContext, events, companySources, allSources, registers, revised };
}

// Globale nøgletal — beregnes ét sted; bruges af header-stats og forsiden
function getGlobalStats(deals) {
  // Et registreret beløb på 0 ville stadig være en aftale i udsendelsen.
  // Testen skal derfor være på fravær af data, ikke på tallets sandhedsværdi.
  const withDeal = deals.filter(d => d.received != null);
  return {
    pitches: deals.length,
    deals: deals.length,                                      // legacy-alias
    dealsClosed: withDeal.length,                              // aftaler i udsendelsen
    totalReceived: withDeal.reduce((s, d) => s + d.received, 0),
    seasons: new Set(deals.map(d => d.season)).size,
    latestSeason: Math.max(...deals.map(d => d.season)),
    investors: new Set(deals.flatMap(d => d.investorList)).size,
  };
}

function getArchiveStats() {
  const companies = typeof COMPANIES !== 'undefined' ? Object.values(COMPANIES) : [];
  const events = typeof ARCHIVE_EVENTS !== 'undefined' ? ARCHIVE_EVENTS : [];
  const sources = typeof SOURCES !== 'undefined' ? Object.values(SOURCES).flat() : [];
  return {
    companies: companies.length,
    cvr: companies.filter(company => company.cvr_nummer).length,
    events: events.length,
    sources: sources.length,
  };
}

// Render header stats på en side
function renderHeaderStats(deals) {
  const el = document.getElementById('header-stats');
  if (!el) return;

  const s = getGlobalStats(deals);
  el.textContent = `${s.pitches} pitches · ${s.dealsClosed} aftaler`;
}

// Vis synlig fejlbesked når data ikke kan hentes
function showLoadError() {
  const host = document.querySelector('.page-main') || document.body;
  const div = document.createElement('div');
  div.className = 'load-error';
  div.setAttribute('role', 'alert');
  div.innerHTML = `<strong>Data kunne ikke hentes.</strong> Prøv at genindlæse siden — fortsætter problemet, er databasen midlertidigt utilgængelig.`;
  host.prepend(div);
}
