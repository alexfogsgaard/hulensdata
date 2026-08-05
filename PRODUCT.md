# Product

<!-- impeccable:product-schema 1 -->

> Produktsandhed for hulensdata.dk. Visuelle beslutninger hører ikke til her — de ligger i
> [[design-system]] i vaulten (`Projekter/_Aktive/Hulensdata/`) og i et kommende DESIGN.md.
> Vaulten ejer produkt-, data- og arkitekturbeslutninger; ved reel konflikt skal forskellen
> synliggøres, ikke stiltiende overskrives (jf. `CLAUDE.md` og `AGENTS.md`).

## Platform

web

## Users

Tre bekræftede primære brugergrupper, ligestillede i prioritet:

- **Journalister og researchere** — skal efterprøve en konkret påstand hurtigt: hvem investerede,
  hvor meget, hvornår, og på hvilken kilde. Deres job er citérbarhed. De har brug for confidence,
  attribution, datopræcision og metode/dækning som en synlig del af grænsefladen, ikke som fodnoter
  man skal lede efter.
- **Iværksættere og startup-miljøet** — undersøger hvad der reelt sker efter et håndslag: hvilke
  aftaler blev til noget, hvilke kollapsede, hvordan en bestemt løve opfører sig over tid. Deres job
  er mønstergenkendelse på tværs af virksomheder, investorer og sæsoner.
- **Seere og fans af programmet** — har lige set et afsnit og vil vide "hvordan gik det så?". Deres
  job er ét hurtigt svar. De ankommer typisk med et virksomhedsnavn eller et sæsonnummer og skal
  kunne lande på svaret uden at forstå datamodellen.

**Ikke en målgruppe:** investorer og brancheanalytikere som beslutningsstøtte. Arkivet er
kulturhistorisk og journalistisk, ikke et investeringsværktøj, og skal ikke optimeres mod
porteføljeanalyse eller markedstendenser.

## Product Purpose

hulensdata.dk er et roligt, redaktionelt dataarkiv over dansk iværksætterhistorie på tv: et digitalt
kulturhistorisk opslagsværk over alle pitches, aftaler, investorer og virksomheder fra DR's *Løvens
Hule*.

Arkivet følger historien **efter kameraerne slukker** — konkurser, exits, kollapsede deals, ejerskifter
og succeser uden løver — og holder konsekvent TV-laget adskilt fra efterlivet.

Succes er, at hvert enkelt tal kan efterprøves af en fremmed, og at en ukendt værdi bliver stående som
ukendt i stedet for at blive udfyldt med et kvalificeret gæt.

## Positioning

**Efterlivet plus kildesporet** er den differentiator, fremtidigt arbejde ikke må ofre.

Andre trackere gengiver hvad der skete i studiet, eller beriger virksomhederne med regnskabstal fra
CVR. Hulensdata dokumenterer hvad der skete bagefter, som daterede hændelser med eksplicit
kildekritik: `confidence` (confirmed / likely / uncertain), attribution, datopræcision og revisionsspor
vist direkte i grænsefladen.

CVR- og kategoriberigelse er understøttende infrastruktur, ikke kerneproduktet. Den fodrer registre og
statusser maskinelt, men et regnskabslag må ikke vokse til at fortrænge efterlivet og kildesporet som
produktets omdrejningspunkt.

Sekundære, bekræftede styrker: fuld dækning af sæson 1–11 (inkl. S1–4, som konkurrenten mangler), og en
relationel datamodel — `deal_investors`, `panel_memberships`, `investor_status`-view — der giver mere
præcise investorrelationer end en flad tabel.

## Operating Context

- **Ankomstmønstre:** direkte søgning (⌘K findes på alle sider), et virksomheds- eller løvenavn fra
  et afsnit, en søgemaskine, eller et delt link til en konkret sag.
- **Redaktionel drift:** kuratering foregår i runder efter et fast mønster — find aggregatkilde →
  efterprøv hver påstand mod primærkilde → indsæt events og sources med confidence/attribution →
  opdatér kanoniske nøgletal alle steder → gentryk → bevaringseksport → changelog.
- **Kurateringens form er besluttet som filbaseret** (fase 4A): ændringer beskrives i inboxfiler, der
  valideres read-only og dry-runnes før indsættelse, med coverage-backlog, NDJSON-ledger og
  backupmanifest som spor. Levende arbejdsfiler ligger privat i vaulten, aldrig i repoet. Retningen er
  vedtaget, men afventer merge af PR#5; indtil da sker indsættelse fortsat via Supabase MCP.
- **Publiceringsmodel:** Trykpressen genererer statiske sider ved hvert Netlify-build
  (`Supabase → arkiv.json → HTML → CDN`). Læsestien har ingen normale runtime-DB-kald. Dataændringer
  kræver et GENTRYK for at blive synlige.
- **Bevaring er en del af produktet:** `tools/backup.sh` køres efter hver kurateringssession. Supabase
  free tier har ingen backups.
- **Arbejdsdeling:** arbejde sker på separat branch; ingen agent godkender eller merger eget arbejde.

## Capabilities and Constraints

**Findes i dag**

- Redaktionel forside med søgning, snapshot-tal, registre og senest dokumenterede hændelser.
- Sortérbar og filtrerbar pitchoversigt med kombinerbare filtre og reproducerbar URL-state.
- Investorregister med 18 statiske profiler under `/loever/`; virksomhedsregister med 325 profiler
  under `/virksomheder/`; 11 sæsonsider; offentlig `/metode/`-side med datadækning.
- Arkivforside under `/arkiv/` med tre trykte temaregistre: `/arkiv/konkurser/`, `/arkiv/exits/` og
  `/arkiv/kollapsede-deals/`. Succes- og comeback-genrerne er åbnet redaktionelt, men har endnu ikke
  egne registre — tomme registre trykkes ikke.
- Seks deskriptive analyser med sæsonsammenligning, hvor hver graf forklarer spørgsmål, enhed,
  datagrundlag og begrænsning — med tilgængelige datatabeller som fallback.
- Global ⌘K-søgning over et build-genereret indeks (388 poster: virksomheder, CVR, investorer,
  sæsoner, kategorier, registre, events, metode).
- Exploration-loops mellem investor-, virksomheds- og sæsonprofiler.

**Tekniske rammer (bindende)**

- Vanilla HTML/CSS/JS. Ingen frameworks, ingen build-step ud over Trykpressen.
- Komponenter er DOM-frie HTML-streng-funktioner: de modtager færdige data, returnerer en streng,
  muterer aldrig data. Trykpressen kører de samme komponenter i Node via `node:vm`, og buildet
  håndhæver DOM-friheden. Én sandhed for markup mellem interaktive sider og statisk output.
- Al DB-tekst gennem `esc()`. Events via delegation på `data-*`-attributter; aldrig inline `onclick`.
- Fem lag i streng rækkefølge: DATA → AGGREGATER → KOMPONENTER → LAYOUT → SIDER.
- Anon-nøglen er read-only (RLS, by design). Skrivning sker via Supabase MCP.
- Dansk URL-rum; slug-baserede virksomheds-URL'er; `/arkiv/` er reserveret til temasider.
- Eneste eksterne runtime-afhængigheder: Google Fonts, og Chart.js på analysesiden (versions- og
  SRI-pinnet, med tabel-fallback der bevarer indholdet uden canvas).
- Ingen nye filer eller komponenter uden aftale. Arkitektur tales igennem før der skrives kode.

**Databasefundament og bevaring (bindende)**

- **Der findes ingen productiongodkendt migrationsbaseline.** `supabase/migrations/` indeholder ingen
  baseline-SQL, og migrationshistorikken er ikke afstemt. Et project-only schema-baseline findes
  udelukkende som lokalt replayet **promotion candidate** i `supabase/baseline/` — den er ikke anvendt
  på production og er ikke autoriseret til `db push`, `migration repair` eller remote replay.
- **Schema-replay er ikke recovery-bevis.** Fuld datarestore-rehearsal er ikke gennemført, og RPO/RTO
  er hverken målt eller besluttet. Recovery skal kunne bevise fire uafhængige egenskaber: deterministisk
  schema/sikkerhedsgrænse, komplet dataindlæsning uden relationstab, virkende offentlig læsevej med
  fortsat afviste writes, og et bevis der kan gentages uden først at restore mod production.
- **Supabase free tier har ingen platformbackups.** Bevaringen hviler på `tools/backup.sh` og private
  eksporter i vaulten; backupmanifestet er værnet mod FØR/EFTER-fælden ved samme-dags-kørsler.
- **Sikkerhedsgrænsen er to lag.** RLS og grants er adskilte: SELECT-grant er ikke row visibility, og
  manglende write-grants erstatter ikke RLS. Ændringer i roller, policies eller grants er
  produktbeslutninger, ikke oprydning.
- **Storage er ikke i brug.** Tages det i brug, kræver objekter og metadata en særskilt backup- og
  restore-plan; databasebackup alene gendanner dem ikke.

**Redaktionelle regler (content contract, `redaktion.md`)**

- **Hændelser, ikke narrativer.** En eventbeskrivelse må gengive daterbare handlinger, citater med
  afsender, presseudsagn med attribution, parters egne udsagn markeret som parts-version og
  registerfakta med kilde. Den må ikke forklare årsager udokumenteret, vurdere succes eller fiasko,
  skrive overgange der tillægger årsag eller stemning, eller tage stilling mellem parter i en konflikt.
- **Stemmen fortolker formen, ikke indholdet.** Rækkefølge, rytme, sætningslængde, betoning og
  udeladelse af unødigt stilladssprog er redaktionelle valg og frie. Bundet er derimod hvem, hvad,
  hvornår, beløb, kilde og sikkerhed. Prøven: kan læseren udlede en ny påstand om virkeligheden af
  omskrivningen, er indholdet ændret — så er det ikke en formændring.
- **Præcisions-ærlighed.** `date_precision` er obligatorisk: kendes kun året, er værdien året. Ved
  uenige kilder vises spændet — aldrig et valgt tal.
- **NULL er synlig viden.** Ukendte afsnit, beløb, aftaler og efterliv vises med neutral forklaring,
  aldrig som gæt eller `undefined`.
- **Én redigerbar sandhed pr. domænefaktum.** Investorstatus kommer fra `investor_status`-viewet og
  hardcodes aldrig; valuations beregnes og lagres aldrig.
- Registre genereres kun af dokumenterede events; tomme registre trykkes ikke.

**Eksplicit uafklaret**

- **K12:** sæson 1–4 mangler afviste pitches, hvilket gør deal-raten misvisende for de tidlige
  sæsoner. Eneste åbne datakorrektion. Må ikke præsenteres som en sammenlignelig rate uden forbehold.
- Pulsen (afsnits-rytme) kræver sendedatoer pr. afsnit, som endnu ikke findes i data.
- Sæsonkrønike-prosa er besluttet som format, men kun S1 har kildefast statistik.
- **`deals`-policyen:** `deals` er læsbar for `anon`, mens de øvrige syv tabeller også er læsbare for
  `authenticated`. Asymmetrien er dokumenteret adfærd, men ingen migration eller beslutning viser, om
  den er tilsigtet. Åben produkt- og sikkerhedsbeslutning; adfærden bevares uændret indtil den træffes.

## Brand Commitments

- **Navn:** Hulens Data / hulensdata.dk. Domænet ejes via One.com; hosting Netlify via GitHub
  (`alexfogsgaard/hulensdata`).
- **Uofficiel og uafhængig — bindende og synlig.** Sitet er ikke tilknyttet DR eller programmets
  producenter, og det står i footer, meta-beskrivelser og på `/metode/`. Denne oplysning må ikke
  fjernes, nedtones eller flyttes ud af den umiddelbare synsvidde.
- **Sprog:** dansk, hele vejen igennem — indhold, URL-rum og grænseflade.
- **Stemme:** registerprosa. Kort, dateret, kildehenvist. Arkivet taler for sig selv; dramaet ligger i
  fakta, ikke i adjektiverne. Denne tone gælder også frontend-copy, ikke kun eventbeskrivelser.
- **Arkivkarakteren er redaktionel, ikke bogstavelig.** Den ligger i datapræcision, kronologi,
  nummerering, kildevisning og dansk redaktionel tone. Fysiske metaforer — skuffer, reoler, sagsmapper,
  stempler — er afvist som informationsarkitektur (besluttet 2026-07-15; den tidligere
  Kartoteket-retning er bevaret som historik i `ideer/`).
- **Bevar eksisterende brand og informationsarkitektur.** Brugerens bindende ramme for kommende
  designarbejde: rolig og redaktionel, datatung uden at ligne generisk SaaS, stærkt
  informationshierarki, få og velvalgte cards og badges, enkel typografi, tydelige tal og god
  skanbarhed. Registreret som constraint; den visuelle udmøntning hører til i DESIGN.md.

## Evidence on Hand

**Ægte data (kanonisk pr. 2026-07-20 — verificér mod `PROJEKT-STATUS.md` før brug i copy)**

329 pitches · 199 deals · kr 128.092.217 · 18 løver (8 aktive i S11) · 325 virksomheder · 11 sæsoner ·
22 efterlivs-events · 65 kilder · kategoridækning 84/325 · CVR-dækning 155/325.

- Kurateringsstatus: 15/20 historier (konkurser 5/5 ✓, kollaps 4/5, succeser 3/5, exits 3/5 — største
  hul).
- Krydsvalideret mod LøveTjek.dk: 271/272 deal-enighed for S5–11; alle virksomheder og 14/15 løver
  matcher. Tre fund (K15/K16/K17) løst 2026-07-11.
- Tre uafhængige krydstjek-kilder etableret, senest grundigt.dk (runde 7). Grundigts Exit-Watch er
  **kun** lead-katalog — primærkilde er påkrævet før publicering.
- Kildelaget er polymorft (`sources`) med confidence, attribution, `field_name` og note; korrektioner
  dokumenteres med dato og gammel værdi.

**Findes ikke — må ikke opfindes**

Ingen testimonials, kundeudsagn, brugertal, trafiktal, presseomtale af sitet selv, priser, licensvilkår
eller partnerskaber. Ingen fuldstændig regnskabsdækning (155 af 325 virksomheder har CVR). Ingen
vurdering af om en investering var god eller dårlig. Tal må ikke afrundes opad eller præsenteres som
mere komplette end dækningsgraden viser — dækningen er selv offentlig på `/metode/`.

## Product Principles

1. **Svar før dekoration.** Søgning, navigation, datastatus og kilder skal kunne forstås uden kendskab
   til nogen metafor eller til datamodellen.
2. **Kilden er en del af grænsefladen.** Confidence, attribution, datopræcision og revisionsspor er
   førsteklasses indhold — aldrig sekundær pynt man skal folde ud.
3. **Ukendt slår udfyldt.** Præcisions-ærlighed går forud for et komplet udseende. En synlig NULL med
   neutral forklaring er et bedre produkt end et plausibelt gæt.
4. **Hændelser, ikke narrativer.** Arkivet registrerer daterbare handlinger med kilde og opfinder ikke
   det, der bandt dem sammen. Værnet gælder **indholdet** — hvem, hvad, hvornår, beløb, kilde og
   sikkerhed — i både data og den copy, der omgiver dem. **Formen er derimod redaktionel:** rækkefølge,
   rytme og betoning må gerne gøre en dokumenteret hændelse værd at læse. Stemmen fortolker formen; den
   opfinder ikke indholdet. Reglen er et værn mod opdigtede årsager, motiver og stemninger — ikke mod
   personlighed.
5. **Generisk model frem for specialtilfælde.** Exit, konkurs, lukning, ejerskifte og funding rendres
   af samme model; ingen specialkode eller særlig visuel behandling pr. historie.
6. **Bevaring er en produktegenskab.** Et arkiv, der kan gå tabt, er ikke et arkiv.

## Accessibility & Inclusion

**Bindende krav: WCAG 2.2 AA.**

Oven i 2.1 AA betyder det især synligt fokus (2.4.11/2.4.13), target size (2.5.8), konsistent hjælp
(3.2.6) og redundant entry (3.3.7) — realistisk for et tekst- og tabeltungt arkiv.

Allerede etableret og maskinelt håndhævet af `tools/check-a11y.mjs` som del af `npm run verify`:
combobox/listbox-semantik på ⌘K-søgningen med `aria-autocomplete`, `aria-haspopup`, `aria-controls` og
aktiv descendant; tastaturbetjening med piletaster, Home/End, Enter og Escape; grupperede filtre med
`role="group"` og label; scrollbare regioner som `role="region"` med `tabindex="0"` og label; canvas med
`aria-label` og fallbacktekst; labels på alle formularfelter.

Yderligere grundkrav: `prefers-reduced-motion` respekteres, tomme resultater forklarer deres tilstand,
og fejltilstande er læsbare frem for tavse. Analyser må aldrig kun findes som canvas — datatabellen er
den tilgængelige sandhed.
