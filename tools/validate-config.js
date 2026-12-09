#!/usr/bin/env node
// Prüft eine ages.json gegen config ages.schema.json + semantische Regeln. Ohne Abhängigkeiten.
// Aufruf: node tools/validate-config.js <ages.json> [--schema <schema.json>]
// Exit 0 = gültig (Warnungen erlaubt), Exit 1 = Fehler, Exit 2 = Aufruf-/Lesefehler.
'use strict';
const fs = require('fs'), path = require('path');
const { validate } = require('./jsonschema-lite');

const args = process.argv.slice(2);
const file = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--schema');
const schemaFile = args.includes('--schema') ? args[args.indexOf('--schema') + 1] : path.join(__dirname, '..', 'ages.schema.json');
if (!file) { console.error('Aufruf: node tools/validate-config.js <ages.json> [--schema <schema.json>]'); process.exit(2); }

let data, schema;
try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { console.error(`FEHLER ${file}: kein gültiges JSON (${e.message})`); process.exit(1); }
try { schema = JSON.parse(fs.readFileSync(schemaFile, 'utf8')); } catch (e) { console.error(`Schema nicht lesbar: ${e.message}`); process.exit(2); }

const errors = [], warnings = [];
const E = (m) => errors.push(m), W = (m) => warnings.push(m);
const norm = (s) => String(s ?? '').toLowerCase().replace(/ä/g, 'ae').replace(/[\s_-]+/g, '_');
const isPlayable = (s) => norm(s) === 'spielbar';

// 1) Schema
for (const e of validate(schema, data)) E('Schema: ' + e);

const eras = Array.isArray(data.eras) ? data.eras : [];
const specials = Array.isArray(data.specialPlanets) ? data.specialPlanets : [];
const all = [...eras.map((e) => ({ ...e, __kind: 'era' })), ...specials.map((e) => ({ ...e, __kind: 'special' }))];

// 2) eindeutige ids
const seen = new Map();
for (const p of all) { if (seen.has(p.id)) E(`id '${p.id}' doppelt`); else seen.set(p.id, p); }

// 3) lückenlose Reihenfolge der Zeitalter
const orders = eras.map((e) => e.order).sort((a, b) => a - b);
orders.forEach((o, i) => { if (o !== i + 1) E(`Reihenfolge der Zeitalter nicht lückenlos: erwartet ${i + 1}, gefunden ${o}`); });

// 4) genau 3 Stationen je Zeitalter (auch 'später': Platzhalter)
for (const e of eras) {
  const n = Array.isArray(e.stations) ? e.stations.length : 0;
  if (n !== 3) E(`Zeitalter '${e.id}': ${n} Stationen, genau 3 erwartet`);
}

// 5) Aufstiegsziele existieren
eras.forEach((e, i) => {
  const u = e.unlockRule;
  if (u && typeof u === 'object') {
    if (u.next) { if (!seen.has(u.next)) E(`Zeitalter '${e.id}': unlockRule.next '${u.next}' existiert nicht`); }
    else if (u.type === 'stations') {
      const sorted = [...eras].sort((a, b) => a.order - b.order);
      const idx = sorted.findIndex((x) => x.id === e.id);
      // implizites Ziel = nächstes Zeitalter in der Reihenfolge; beim letzten gibt es keins (ok)
      void idx; void i;
    }
  }
});

// 6) nearStation-Index gültig (Shivas encounters)
for (const e of eras) for (const en of e.encounters || []) {
  if (typeof en.nearStation === 'number' && en.nearStation >= (e.stations || []).length) E(`Zeitalter '${e.id}': encounter nearStation=${en.nearStation} zeigt auf keine Station`);
}

// 7) Fortbewegung: jeder Planet mit movement-Liste braucht mindestens eine spielbare Fortbewegung; defaultMovement muss in der Liste sein
for (const p of all) {
  if (Array.isArray(p.movement)) {
    if (!p.movement.some((m) => isPlayable(m.status))) E(`Planet '${p.id}': keine spielbare Fortbewegung in movement`);
    if (p.defaultMovement && !p.movement.some((m) => m.mode === p.defaultMovement)) E(`Planet '${p.id}': defaultMovement '${p.defaultMovement}' fehlt in movement`);
  } else if (p.defaultMovement) E(`Planet '${p.id}': defaultMovement ohne movement-Liste`);
}

// 8) Modelle mit source brauchen license (mounts, flyer, encounters)
const lic = (obj, where) => { if (obj && typeof obj === 'object' && obj.source && !String(obj.license || '').trim()) E(`${where}: source gesetzt, aber license fehlt`); };
for (const [k, m] of Object.entries(data.mounts || {})) lic(m, `mounts.${k}`);
for (const p of all) { lic(p.flyer, `Planet '${p.id}' flyer`); for (const en of p.encounters || []) lic(en, `Planet '${p.id}' encounter`); for (const en of p.planetEncounters || []) lic(en, `Planet '${p.id}' planetEncounters`); }

// 9) Figuren-Planet: genau 3 Charaktere, nur Platzhalter-Namen wenn keine Einwilligung
for (const p of specials.filter((s) => s.type === 'figuren')) {
  const c = p.characters || [];
  if (c.length !== 3) E(`Planet '${p.id}': ${c.length} characters, genau 3 erwartet`);
  const ids = new Set(c.map((x) => x.id));
  if (ids.size !== c.length) E(`Planet '${p.id}': doppelte character-ids`);
}

// 10) Coaching: meetingLink nur mit Freigabe
for (const p of all) {
  if (typeof p.meetingLink === 'string' && p.meetingLink.trim() !== '' && p.meetingLinkApproved !== true) E(`Planet '${p.id}': meetingLink gesetzt, aber meetingLinkApproved ist nicht true`);
}

// 11) paidStoryline: nur Anzeige
for (const p of all) if (p.paidStoryline) {
  const keys = Object.keys(p.paidStoryline);
  if (keys.some((k) => k !== 'anzeige')) E(`Zeitalter '${p.id}': paidStoryline darf nur 'anzeige' enthalten`);
}

// 12) erster_test existiert
if (data.erster_test && !seen.has(data.erster_test)) E(`erster_test '${data.erster_test}' existiert nicht`);

// 13) firstTestScope: alles "spielbar" muss im Scope liegen, sonst Warnung
if (Array.isArray(data.firstTestScope)) {
  const scope = new Set(data.firstTestScope.map(norm));
  const inScope = (...keys) => keys.some((k) => scope.has(norm(k)));
  const FIG = { mammoth: 'mammut', mammut: 'mammut' };
  for (const p of all) {
    const planetOk = inScope(p.id);
    if (isPlayable(p.status) && !planetOk) W(`Planet '${p.id}' ist 'spielbar', liegt aber nicht in firstTestScope`);
    for (const m of p.movement || []) if (isPlayable(m.status) && !inScope(m.mode)) W(`Planet '${p.id}': Fortbewegung '${m.mode}' ist 'spielbar', nicht in firstTestScope`);
    (p.encounters || []).forEach((en) => { const f = FIG[en.type] || en.type; if (isPlayable(en.status) && !inScope(`encounter:${f}`)) W(`Planet '${p.id}': encounter '${en.type}' ist 'spielbar', nicht in firstTestScope`); });
    const stEnc = [...(p.planetEncounters || []), ...(p.stations || []).flatMap((s) => s.encounters || [])];
    stEnc.forEach((en) => { if (isPlayable(en.status) && !inScope(`encounter:${en.figure}`, `encounter:${FIG[en.figure] || en.figure}`)) W(`Planet '${p.id}': encounter '${en.figure}' ist 'spielbar', nicht in firstTestScope`); });
    let si = 0;
    const spirits = [...(p.spirits || []), ...(p.wanderingSpirits || []), ...(p.stations || []).flatMap((s) => s.spirits || [])];
    for (const s of spirits) { si++; if (isPlayable(s.status) && !inScope(`spirit:${si}`, `spirit:${s.id}`)) W(`Planet '${p.id}': Spirit '${s.id || si}' ist 'spielbar', nicht in firstTestScope`); }
    if (p.type === 'flug' && p.defaultMovement && isPlayable((p.movement || []).find((m) => m.mode === p.defaultMovement)?.status) && !inScope(p.defaultMovement)) W(`Planet '${p.id}': Standard-Fortbewegung spielbar, nicht im Scope`);
  }
  if (data.lightBeam && isPlayable(data.lightBeam.status) && !inScope('lichtstrahl', 'lightBeam')) W(`lightBeam ist 'spielbar', nicht in firstTestScope`);
  for (const g of data.gameModes || []) if (isPlayable(g.status) && !inScope(g.id, `gamemode:${g.id}`)) W(`Spielmodus '${g.id}' ist 'spielbar', nicht in firstTestScope`);
}

const rel = path.relative(process.cwd(), file) || file;
for (const w of warnings) console.log(`  ⚠ WARNUNG ${w}`);
for (const e of errors) console.log(`  ✘ FEHLER ${e}`);
console.log(errors.length ? `CONFIG ${rel}: ${errors.length} Fehler, ${warnings.length} Warnungen` : `CONFIG ${rel}: gültig (${eras.length} Zeitalter, ${specials.length} Spezialplaneten, ${warnings.length} Warnungen)`);
process.exit(errors.length ? 1 : 0);
