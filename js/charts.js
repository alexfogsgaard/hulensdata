/* Fase 3 · deskriptive analyser. Tabeller er den tilgængelige grundvisning;
   Chart.js er en sekundær visualisering, som må fejle uden at skjule data. */

const EVENT_LABELS = {
  renegotiated: 'Genforhandlet aftale',
  cancelled: 'Samarbejde ophørt',
  follow_on_investment: 'Opfølgende investering',
  exit: 'Exit',
  bankruptcy: 'Konkurs',
  closed: 'Lukning',
  comeback: 'Comeback',
  rebrand: 'Rebranding',
  funding_round: 'Fundingrunde',
  milestone: 'Milepæl',
  other: 'Anden hændelse',
};

const token = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const chartColors = {
  primary: token('--gold'),
  secondary: token('--green'),
  light: token('--surface2'),
  grid: token('--border'),
  text: token('--muted'),
  strong: token('--text'),
  surface: token('--surface2'),
  border: token('--border'),
};
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const percent = (known, total) => total ? Math.round(known / total * 100) : 0;
const coverage = (known, total) => `${known} af ${total} · ${percent(known, total)} %`;
const millions = value => (value / 1000000).toLocaleString('da-DK', { maximumFractionDigits: 1 });
const sum = (rows, field) => rows.reduce((total, row) => total + (row[field] ?? 0), 0);
const bySeason = (deals, season) => deals.filter(deal => deal.season === season);

// Sæson 1-4 mangler flere afviste pitches. Det hæver aftaleandelen og gør
// sæsonerne uegnede som sammenligningsgrundlag. Forbeholdet stod hidtil kun
// i prosaen, mens figuren tegnede en ubrudt linje hen over alle elleve.
const INCOMPLETE_SEASONS = [1, 2, 3, 4];
const isIncompleteSeason = season => INCOMPLETE_SEASONS.includes(season);
const seasonFlag = season =>
  `Sæson ${season}${isIncompleteSeason(season) ? '<span class="row-flag">ufuldstændig pitchdækning</span>' : ''}`;

function chartOptions({ yTitle, percentAxis = false, legend = false } = {}) {
  return {
    responsive: true,
    maintainAspectRatio: false,
    animation: reducedMotion ? false : { duration: 450 },
    plugins: {
      legend: { display: legend, labels: { usePointStyle: true, color: chartColors.text, font: { family: 'Archivo' } } },
      tooltip: {
        backgroundColor: chartColors.surface,
        titleColor: chartColors.strong,
        bodyColor: chartColors.text,
        borderColor: chartColors.border,
        borderWidth: 1,
      },
    },
    scales: {
      x: { ticks: { color: chartColors.text, font: { family: 'Archivo' } }, grid: { color: chartColors.grid } },
      y: {
        beginAtZero: true,
        title: { display: Boolean(yTitle), text: yTitle, color: chartColors.text },
        ticks: { color: chartColors.text, callback: percentAxis ? value => `${value} %` : undefined, font: { family: 'Archivo' } },
        grid: { color: chartColors.grid },
      },
    },
  };
}

function renderChart(id, config) {
  const canvas = document.getElementById(id);
  if (typeof Chart !== 'function') {
    canvas.hidden = true;
    document.getElementById(`${id}-status`).hidden = false;
    return;
  }
  new Chart(canvas, config);
}

function tableRows(id, rows) {
  document.getElementById(id).innerHTML = rows.join('');
}

function meta(id, text) {
  document.getElementById(id).textContent = text;
}

// Forklaring af en markering. Står som synlig tekst under figuren — aldrig
// som tooltip, der kræver hover og derfor forsvinder på mobil.
function legendNote(id, html) {
  const target = document.getElementById(id);
  if (target) target.innerHTML = html;
}

function seasonMetrics(deals, season) {
  const rows = bySeason(deals, season);
  const closed = rows.filter(deal => deal.aftale);
  const slugs = [...new Set(rows.map(deal => deal.slug))];
  const events = ARCHIVE_EVENTS.filter(event => slugs.includes(event.company.slug));
  const cvr = slugs.filter(slug => {
    const name = COMPANY_NAMES[slug];
    return name && COMPANIES[name]?.cvr_nummer;
  }).length;
  return {
    pitches: rows.length,
    closed: closed.length,
    rate: percent(closed.length, rows.length),
    tvAmount: sum(closed, 'received'),
    knownEpisode: rows.filter(deal => deal.episode != null).length,
    knownAsked: rows.filter(deal => deal.asked != null).length,
    knownReceived: closed.filter(deal => deal.received != null).length,
    knownShare: closed.filter(deal => deal.shareSold != null).length,
    companies: slugs.length,
    cvr,
    events: events.length,
  };
}

function renderComparison(deals, seasons, pushState = false) {
  const a = Number(document.getElementById('compare-a').value);
  const b = Number(document.getElementById('compare-b').value);
  const first = seasonMetrics(deals, a);
  const second = seasonMetrics(deals, b);
  document.getElementById('compare-a-heading').textContent = `Sæson ${a}`;
  document.getElementById('compare-b-heading').textContent = `Sæson ${b}`;
  document.getElementById('comparison-caption').textContent = `Sæson ${a} sammenlignet med sæson ${b}`;
  tableRows('comparison-body', [
    ['Registrerede pitches', first.pitches, second.pitches],
    ['Registrerede TV-aftaler', first.closed, second.closed],
    ['Aftaleandel', `${first.rate} %`, `${second.rate} %`],
    ['Registreret TV-beløb', fmt(first.tvAmount), fmt(second.tvAmount)],
    ['Kendt afsnit', coverage(first.knownEpisode, first.pitches), coverage(second.knownEpisode, second.pitches)],
    ['Kendt søgt beløb', coverage(first.knownAsked, first.pitches), coverage(second.knownAsked, second.pitches)],
    ['Kendt TV-beløb', coverage(first.knownReceived, first.closed), coverage(second.knownReceived, second.closed)],
    ['Kendt ejerandel', coverage(first.knownShare, first.closed), coverage(second.knownShare, second.closed)],
    ['Efterlivshændelser for sæsonens virksomheder', first.events, second.events],
    ['Virksomheder med CVR', coverage(first.cvr, first.companies), coverage(second.cvr, second.companies)],
  ].map(([label, valueA, valueB]) => `<tr><th scope="row">${esc(label)}</th><td class="num">${esc(valueA)}</td><td class="num">${esc(valueB)}</td></tr>`));
  document.getElementById('comparison-status').textContent = `Viser sæson ${a} og sæson ${b}.`;

  if (pushState) {
    const url = new URL(window.location.href);
    url.searchParams.set('season_a', a);
    url.searchParams.set('season_b', b);
    history.pushState({ seasonA: a, seasonB: b }, '', url);
  }
}

function initComparison(deals, seasons) {
  const firstSelect = document.getElementById('compare-a');
  const secondSelect = document.getElementById('compare-b');
  const options = seasons.map(season => `<option value="${season}">Sæson ${season} · ${esc(SEASON_YEARS[season] || 'år ukendt')}</option>`).join('');
  firstSelect.innerHTML = options;
  secondSelect.innerHTML = options;
  const params = new URLSearchParams(window.location.search);
  const requestedA = Number(params.get('season_a'));
  const requestedB = Number(params.get('season_b'));
  firstSelect.value = seasons.includes(requestedA) ? requestedA : seasons.at(-2);
  secondSelect.value = seasons.includes(requestedB) ? requestedB : seasons.at(-1);
  firstSelect.addEventListener('change', () => renderComparison(deals, seasons, true));
  secondSelect.addEventListener('change', () => renderComparison(deals, seasons, true));
  window.addEventListener('popstate', () => {
    const stateParams = new URLSearchParams(window.location.search);
    const a = Number(stateParams.get('season_a'));
    const b = Number(stateParams.get('season_b'));
    firstSelect.value = seasons.includes(a) ? a : seasons.at(-2);
    secondSelect.value = seasons.includes(b) ? b : seasons.at(-1);
    renderComparison(deals, seasons);
  });
  renderComparison(deals, seasons);
}

function renderAnalyses(deals) {
  const seasons = [...new Set(deals.map(deal => deal.season))].sort((a, b) => a - b);
  const seasonRows = seasons.map(season => bySeason(deals, season));
  const closedBySeason = seasonRows.map(rows => rows.filter(deal => deal.aftale));
  const labels = seasons.map(season => `S${season}`);

  meta('meta-seasons', `${deals.length} observationer · 0 udeladt · ingen NULL-felter indgår i optællingen`);
  tableRows('table-seasons', seasons.map((season, index) => `<tr><th scope="row">Sæson ${season}</th><td class="num">${seasonRows[index].length}</td><td class="num">${closedBySeason[index].length}</td></tr>`));
  renderChart('chart-seasons', {
    type: 'bar',
    data: { labels, datasets: [
      { label: 'Pitches', data: seasonRows.map(rows => rows.length), backgroundColor: chartColors.light, borderColor: chartColors.strong, borderWidth: 1 },
      { label: 'TV-aftaler', data: closedBySeason.map(rows => rows.length), backgroundColor: chartColors.primary, borderColor: chartColors.strong, borderWidth: 1 },
    ] },
    options: chartOptions({ yTitle: 'Antal', legend: true }),
  });

  const rates = seasonRows.map((rows, index) => percent(closedBySeason[index].length, rows.length));
  meta('meta-rate', `${deals.length} observationer · 0 udeladt · aftaleudfald kendt for alle registrerede pitches · sæson ${INCOMPLETE_SEASONS.join(', ')} er markeret som ufuldstændigt sammenligningsgrundlag`);
  tableRows('table-rate', seasons.map((season, index) => `<tr><th scope="row">${seasonFlag(season)}</th><td class="num">${seasonRows[index].length}</td><td class="num">${closedBySeason[index].length}</td><td class="num">${rates[index]} %</td></tr>`));
  renderChart('chart-dealrate', {
    type: 'line',
    data: { labels, datasets: [{
      label: 'Aftaleandel', data: rates,
      borderColor: chartColors.primary, backgroundColor: chartColors.light, fill: true,
      // Stiplet, hul markør og ingen flade under de sæsoner, hvor grundlaget
      // er ufuldstændigt. Kurven må ikke læses som en udvikling der.
      segment: { borderDash: ctx => (isIncompleteSeason(seasons[ctx.p0DataIndex]) ? [6, 4] : undefined) },
      pointBackgroundColor: seasons.map(season => (isIncompleteSeason(season) ? chartColors.surface : chartColors.strong)),
      pointBorderColor: seasons.map(season => (isIncompleteSeason(season) ? chartColors.text : chartColors.strong)),
      pointRadius: 4,
    }] },
    options: chartOptions({ yTitle: 'Andel af pitches', percentAxis: true }),
  });
  legendNote('legend-rate', `<span class="legend-dash"></span>Stiplet og hul markør: sæson ${INCOMPLETE_SEASONS.join(', ')}, hvor arkivet mangler flere afviste pitches. Andelen ser derfor højere ud, end den var.`);

  const askedKnown = deals.filter(deal => deal.asked != null).length;
  const allClosed = deals.filter(deal => deal.aftale);
  const receivedKnown = allClosed.filter(deal => deal.received != null).length;
  meta('meta-amounts', `Søgt beløb: ${askedKnown} observationer, ${deals.length - askedKnown} NULL · TV-beløb: ${receivedKnown} observationer, ${allClosed.length - receivedKnown} NULL blandt aftaler`);
  // En sæson med lavere beløbsdækning har en systematisk for lav sum. Søjlen
  // står ellers side om side med de øvrige, som om de var sammenlignelige.
  const askCoverage = seasonRows.map(rows => (rows.length ? rows.filter(deal => deal.asked != null).length / rows.length : 1));
  const lowCoverage = askCoverage.map(rate => rate < 1);
  const lowCoverageSeasons = seasons.filter((season, index) => lowCoverage[index]);
  tableRows('table-amounts', seasons.map((season, index) => {
    const rows = seasonRows[index];
    const closed = closedBySeason[index];
    const knownAsk = rows.filter(deal => deal.asked != null).length;
    const knownReceived = closed.filter(deal => deal.received != null).length;
    // En sæson kan bære begge forbehold på én gang. Sæson 1 gør det.
    const flags = [
      isIncompleteSeason(season) ? 'ufuldstændig pitchdækning' : null,
      lowCoverage[index] ? 'delvis beløbsdækning' : null,
    ].filter(Boolean);
    const flag = flags.length ? `<span class="row-flag">${flags.join(' · ')}</span>` : '';
    return `<tr><th scope="row">Sæson ${season}${flag}</th><td class="num">${millions(sum(rows, 'asked'))} mio.</td><td class="num">${coverage(knownAsk, rows.length)}</td><td class="num">${millions(sum(closed, 'received'))} mio.</td><td class="num">${coverage(knownReceived, closed.length)}</td></tr>`;
  }));
  renderChart('chart-amounts', {
    type: 'bar',
    data: { labels, datasets: [
      { label: 'Søgt beløb', data: seasonRows.map(rows => sum(rows, 'asked') / 1000000),
        backgroundColor: chartColors.light,
        // Stiplet kant på de søjler, hvor ikke alle pitches har et kendt beløb.
        borderColor: chartColors.strong, borderWidth: 1,
        borderDash: ctx => (lowCoverage[ctx.dataIndex] ? [4, 3] : []) },
      { label: 'Registreret TV-beløb', data: closedBySeason.map(rows => sum(rows, 'received') / 1000000), backgroundColor: chartColors.primary, borderColor: chartColors.strong, borderWidth: 1 },
    ] },
    options: chartOptions({ yTitle: 'Millioner kroner', legend: true }),
  });
  legendNote('legend-amounts', lowCoverageSeasons.length
    ? `<span class="legend-dash"></span>Stiplet kant: sæson ${lowCoverageSeasons.join(', ')}, hvor ikke alle pitches har et registreret søgt beløb. Søjlen er derfor lavere end sæsonens faktiske sum, og de er ikke sammenlignelige med de øvrige.`
    : 'Alle sæsoner har registreret søgt beløb for hver pitch.');

  const investorBuckets = new Map();
  allClosed.forEach(deal => investorBuckets.set(deal.investorList.length, (investorBuckets.get(deal.investorList.length) || 0) + 1));
  const investorRows = [...investorBuckets.entries()].sort((a, b) => a[0] - b[0]);
  const missingInvestors = investorBuckets.get(0) || 0;
  meta('meta-investors', `${allClosed.length} TV-aftaler · ${missingInvestors} uden investor-relation · relationer er kendt for ${allClosed.length - missingInvestors}`);
  tableRows('table-investor-count', investorRows.map(([count, total]) => `<tr><th scope="row">${count || 'Ingen dokumenteret'}</th><td class="num">${total}</td><td class="num">${percent(total, allClosed.length)} %</td></tr>`));
  renderChart('chart-investor-count', {
    type: 'bar',
    data: { labels: investorRows.map(([count]) => count || 'Ukendt'), datasets: [{ label: 'TV-aftaler', data: investorRows.map(([, total]) => total), backgroundColor: chartColors.primary, borderColor: chartColors.strong, borderWidth: 1 }] },
    options: chartOptions({ yTitle: 'TV-aftaler' }),
  });

  const eventCounts = new Map();
  ARCHIVE_EVENTS.forEach(event => eventCounts.set(event.event_type, (eventCounts.get(event.event_type) || 0) + 1));
  const eventRows = [...eventCounts.entries()].sort((a, b) => b[1] - a[1] || (EVENT_LABELS[a[0]] || a[0]).localeCompare(EVENT_LABELS[b[0]] || b[0], 'da'));
  meta('meta-events', `${ARCHIVE_EVENTS.length} dokumenterede hændelser · 0 udeladt · hændelsestype kendt for alle`);
  tableRows('table-events', eventRows.map(([type, total]) => `<tr><th scope="row">${esc(EVENT_LABELS[type] || 'Anden hændelse')}</th><td class="num">${total}</td><td class="num">${percent(total, ARCHIVE_EVENTS.length)} %</td></tr>`));
  renderChart('chart-events', {
    type: 'bar',
    data: { labels: eventRows.map(([type]) => EVENT_LABELS[type] || 'Anden hændelse'), datasets: [{ label: 'Hændelser', data: eventRows.map(([, total]) => total), backgroundColor: chartColors.primary, borderColor: chartColors.strong, borderWidth: 1 }] },
    options: { ...chartOptions({ yTitle: 'Hændelser' }), indexAxis: 'y' },
  });

  const cvrRows = seasons.map(season => {
    const slugs = [...new Set(bySeason(deals, season).map(deal => deal.slug))];
    const known = slugs.filter(slug => {
      const name = COMPANY_NAMES[slug];
      return name && COMPANIES[name]?.cvr_nummer;
    }).length;
    return { season, total: slugs.length, known, rate: percent(known, slugs.length) };
  });
  const companySeasonObservations = cvrRows.reduce((total, row) => total + row.total, 0);
  const companySeasonKnown = cvrRows.reduce((total, row) => total + row.known, 0);
  meta('meta-cvr', `${companySeasonObservations} virksomhed-sæson-observationer · ${companySeasonObservations - companySeasonKnown} uden dokumenteret CVR`);
  tableRows('table-cvr', cvrRows.map(row => `<tr><th scope="row">Sæson ${row.season}</th><td class="num">${row.total}</td><td class="num">${row.known}</td><td class="num">${row.rate} %</td></tr>`));
  renderChart('chart-cvr', {
    type: 'line',
    data: { labels, datasets: [{ label: 'CVR-dækning', data: cvrRows.map(row => row.rate), borderColor: chartColors.secondary, backgroundColor: chartColors.light, fill: true, pointBackgroundColor: chartColors.strong, pointRadius: 4 }] },
    options: chartOptions({ yTitle: 'Andel med CVR', percentAxis: true }),
  });

  initComparison(deals, seasons);
  renderValuationStory(deals);
}

async function init() {
  const deals = await loadDeals();
  await loadCompanyArchive();
  renderHeaderStats(deals);
  renderAnalyses(deals);
}

init().catch(error => {
  console.error(error);
  showLoadError();
});

/* ── Pilotanalyse: "Hvad koster et ja?" ──────────────────────────────────
   Ingen canvas. Formen er hero-tal, proportionsstribe, spændfigur og
   tabeller, hvor rækkens søjle ER figuren — så figur og tilgængelig
   datavisning er samme objekt, og intet kan fejle bag et lærred.
   Polariteten bæres af position og retning, ikke af farve: paletten er
   bevidst afmættet, og en rød/grøn-kodning ville desuden sige, at et fald
   er dårligt. Det er ikke arkivets ærinde. */

const kr = value => value.toLocaleString('da-DK', { maximumFractionDigits: 0 });
const pct1 = value => `${value > 0 ? '+' : ''}${value.toLocaleString('da-DK', { maximumFractionDigits: 1 })} %`;

// Populationen til prissammenligningen. Udeladelser afgøres af
// valuationExclusionReason() i js/supabase.js, så hver udeladt række har en
// navngiven årsag i stedet for at forsvinde gennem en truthy-test.
function valuationRows(deals) {
  return deals
    .filter(deal => valuationExclusionReason(deal) === null)
    .map(deal => ({
      ...deal,
      change: (deal.valAfter - deal.valBefore) / deal.valBefore * 100,
    }));
}

function priceCell(amount, share) {
  return `${kr(amount)} kr. for ${share.toLocaleString('da-DK', { maximumFractionDigits: 1 })} %`;
}

function renderValuationStory(deals) {
  const rows = valuationRows(deals);
  if (!rows.length) return;
  const fell = rows.filter(row => row.change < -0.1);
  const rose = rows.filter(row => row.change > 0.1);
  const flat = rows.length - fell.length - rose.length;

  const heroNum = document.getElementById('vs-hero-num');
  const heroText = document.getElementById('vs-hero-text');
  if (heroNum) heroNum.textContent = `${fell.length} af ${rows.length}`;
  const heroSecond = document.getElementById('vs-hero-second');
  if (heroSecond) heroSecond.textContent = `${percent(fell.length, rows.length)} %`;
  if (heroText) {
    heroText.textContent = `aftaler endte på en lavere implicit værdiansættelse end den, virksomheden kom med. ${flat} endte på samme, og ${rose.length} endte højere.`;
  }

  const strip = document.getElementById('vs-strip');
  const stripLabel = document.getElementById('vs-strip-label');
  if (strip) {
    const segments = [
      { key: 'fell', label: 'Faldt', count: fell.length },
      { key: 'flat', label: 'Uændret', count: flat },
      { key: 'rose', label: 'Steg', count: rose.length },
    ].filter(segment => segment.count > 0);
    strip.innerHTML = segments.map(segment => `
      <span class="vs-seg vs-seg-${segment.key}" style="flex:${segment.count};--share:${(segment.count / rows.length * 100).toFixed(1)}%">
        <span class="vs-seg-label">${esc(segment.label)}</span>
        <span class="vs-seg-num num">${segment.count}</span>
      </span>`).join('');
  }
  if (stripLabel) {
    stripLabel.textContent = `Faldt ${fell.length} (${percent(fell.length, rows.length)} %) · uændret ${flat} (${percent(flat, rows.length)} %) · steg ${rose.length} (${percent(rose.length, rows.length)} %).`;
  }

  const falls = fell.map(row => row.change).sort((a, b) => a - b);
  const at = fraction => falls[Math.min(falls.length - 1, Math.floor(falls.length * fraction))];
  const q1 = at(0.25);
  const median = at(0.5);
  const q3 = at(0.75);
  const range = document.getElementById('vs-range');
  const rangeText = document.getElementById('vs-range-text');
  if (range) {
    const span = Math.abs(falls[0]);
    const left = (Math.abs(q3) / span) * 100;
    const width = ((Math.abs(q1) - Math.abs(q3)) / span) * 100;
    const mark = (Math.abs(median) / span) * 100;
    range.innerHTML = `
      <span class="vs-range-track"></span>
      <span class="vs-range-box" style="left:${left}%;width:${width}%"></span>
      <span class="vs-range-median" style="left:${mark}%"></span>
      <span class="vs-range-tick vs-range-tick-min">${pct1(falls[0])}</span>
      <span class="vs-range-tick vs-range-tick-max">${pct1(falls[falls.length - 1])}</span>`;
  }
  if (rangeText) {
    const remaining = (100 + median).toLocaleString('da-DK', { maximumFractionDigits: 0 });
    rangeText.textContent = `Blandt de ${fell.length} fald er medianen ${pct1(median)}. Halvdelen af dem ligger mellem ${pct1(q1)} og ${pct1(q3)}. Sagt på en anden måde: den midterste aftale endte på ${remaining} % af den værdi, virksomheden selv kom med. Yderpunkterne er ${pct1(falls[0])} og ${pct1(falls[falls.length - 1])}.`;
  }

  const risers = document.getElementById('vs-risers');
  if (risers) {
    risers.innerHTML = rose.sort((a, b) => b.change - a.change).map(row => `
      <tr>
        <th scope="row"><a href="${companyUrl(row.name)}">${esc(row.name)}</a></th>
        <td class="num">${row.season}</td>
        <td>${priceCell(row.asked, row.shareOffered)}</td>
        <td>${priceCell(row.received, row.shareSold)}</td>
        <td class="num">${pct1(row.change)}</td>
      </tr>`).join('');
  }

  const all = document.getElementById('vs-all');
  const sortSelect = document.getElementById('vs-sort-select');
  const orders = {
    fald: (a, b) => a.change - b.change,
    stigning: (a, b) => b.change - a.change,
    uaendret: (a, b) => Math.abs(a.change) - Math.abs(b.change),
    navn: (a, b) => a.name.localeCompare(b.name, 'da'),
  };
  if (all) {
    const widest = Math.max(...rows.map(row => Math.abs(row.change)));
    const paint = order => {
    all.innerHTML = [...rows].sort(orders[order] || orders.fald).map(row => {
      const size = Math.abs(row.change) / widest * 50;
      const direction = row.change < -0.1 ? 'ned' : row.change > 0.1 ? 'op' : 'flad';
      const bar = direction === 'flad'
        ? '<span class="vs-bar-flat"></span>'
        : `<span class="vs-bar vs-bar-${direction}" style="width:${size}%"></span>`;
      return `
      <tr>
        <th scope="row"><a href="${companyUrl(row.name)}">${esc(row.name)}</a></th>
        <td class="num">${row.season}</td>
        <td>${priceCell(row.asked, row.shareOffered)}</td>
        <td>${priceCell(row.received, row.shareSold)}</td>
        <td class="num">${pct1(row.change)}</td>
        <td class="vs-bar-cell">${bar}</td>
      </tr>`;
    }).join('');
    };
    paint(sortSelect ? sortSelect.value : 'fald');
    if (sortSelect) sortSelect.addEventListener('change', () => paint(sortSelect.value));
  }

  const lions = document.getElementById('vs-lions');
  if (lions) {
    const groups = [
      { label: 'én løve', rows: rows.filter(row => row.investorList.length === 1) },
      { label: 'to løver', rows: rows.filter(row => row.investorList.length === 2) },
      { label: 'tre eller flere', rows: rows.filter(row => row.investorList.length >= 3) },
    ].filter(group => group.rows.length);
    // Ægte median: ved lige antal gennemsnittet af de to midterste, så tallet
    // ikke afviger fra en almindelig medianberegning.
    const medianOf = list => {
      const sorted = list.map(row => row.change).sort((a, b) => a - b);
      const mid = Math.floor(sorted.length / 2);
      return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    };
    const parts = groups.map(group => `${group.label} ${pct1(medianOf(group.rows))} (n=${group.rows.length})`);
    lions.innerHTML = `<strong>Et sidefund:</strong> aftaler med flere løver ender tættere på den pris, virksomheden kom med — median ${parts.join(' · ')}. <strong>Sammenhængen viser ikke en årsag.</strong> Grupperne er ujævnt store, og en sag der tiltrækker flere bud kan også være stærkere fra start. Arkivet kan ikke afgøre hvilket.`;
  }
}
