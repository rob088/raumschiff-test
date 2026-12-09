#!/usr/bin/env node
// Prüft ein beliebiges Site-Verzeichnis (öffentliches Paket): Leak (interne Pfade, Drive/Docs, Font-CDNs, API-Keys),
// Preise, Zahlung, Meeting-Links, Sperrnamen (echte Personen, Firmen, fremde Spiele), noindex, Dateigrößen, lokale Links.
// Aufruf: node tests/site-checks.js <site-dir> [--skip name,name]   (skip z. B. _pw,node_modules)
// Exit 0 = keine Fehler (Warnungen erlaubt), 1 = Fehler, 2 = Aufrufproblem.
'use strict';
const fs = require('fs'), path = require('path');
const L = require('./blocked-lists');

const args = process.argv.slice(2);
const site = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--skip');
const skip = new Set(['.git', '.github', 'node_modules', ...(args.includes('--skip') ? args[args.indexOf('--skip') + 1].split(',').filter(Boolean) : [])]);
// --skip-links name,name: nur der Linkcheck lässt diese Ordner/Dateien aus (z. B. vendor: Three.js-Literaturlink im Kopf).
const skipLinks = new Set(args.includes('--skip-links') ? args[args.indexOf('--skip-links') + 1].split(',').filter(Boolean) : []);
const inSkipLinks = (p) => rel(p).split(path.sep).some((part) => skipLinks.has(part));
if (!site || !fs.existsSync(site) || !fs.statSync(site).isDirectory()) { console.error('Aufruf: node tests/site-checks.js <site-dir> [--skip a,b]'); process.exit(2); }

const MB = 1024 * 1024;
const LIMITS = { fileError: 100 * MB, fileWarn: 5 * MB, totalError: 1024 * MB, totalWarn: 200 * MB };
const TEXT_EXT = new Set(['.html', '.htm', '.js', '.mjs', '.css', '.json', '.txt', '.md', '.svg', '.xml', '.webmanifest', '.yml', '.yaml', '.map', '.csv']);

const errors = [], warnings = [];
const E = (check, m) => errors.push({ check, m });
const W = (check, m) => warnings.push({ check, m });
const rel = (p) => path.relative(site, p) || '.';

// Dateien sammeln (folgt keinen Symlinks nach außen: lstat)
const files = [];
(function walk(d) {
  for (const f of fs.readdirSync(d)) {
    if (skip.has(f)) continue;
    const p = path.join(d, f); const st = fs.lstatSync(p);
    if (st.isSymbolicLink()) { W('paket', `Symlink übersprungen: ${rel(p)}`); continue; }
    if (st.isDirectory()) walk(p); else files.push({ p, size: st.size });
  }
})(site);

const lineOf = (txt, idx) => txt.slice(0, idx).split('\n').length;
function scan(txt, patterns, check) {
  const hits = [];
  for (const { name, re } of patterns) {
    const r = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
    let m; while ((m = r.exec(txt))) { hits.push({ name, line: lineOf(txt, m.index), text: m[0].slice(0, 60) }); if (m[0] === '') r.lastIndex++; }
  }
  return hits;
}
const wordRe = (w) => new RegExp('(^|[^\\p{L}\\p{N}])' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?=$|[^\\p{L}\\p{N}])', 'giu');

// ages.json im Paket: für Einwilligungs-Ausnahme und Config-Prüfung
let ages = null, agesPath = null;
for (const cand of ['ages.json', 'config/ages.json']) { const p = path.join(site, cand); if (fs.existsSync(p)) { agesPath = p; break; } }
if (agesPath) { try { ages = JSON.parse(fs.readFileSync(agesPath, 'utf8')); } catch { E('config', `${rel(agesPath)} ist kein gültiges JSON`); } }
const consented = new Set();
if (ages) for (const sp of ages.specialPlanets || []) for (const c of sp.characters || []) if (c.realPersonConsent === true && c.displayName) consented.add(c.displayName.toLowerCase());

// ---------- 1) Größen ----------
let total = 0;
for (const f of files) {
  total += f.size;
  if (f.size >= LIMITS.fileError) E('groesse', `${rel(f.p)}: ${(f.size / MB).toFixed(1)} MB (Fehler ab 100 MB)`);
  else if (f.size >= LIMITS.fileWarn) W('groesse', `${rel(f.p)}: ${(f.size / MB).toFixed(1)} MB (Warnung ab 5 MB)`);
}
if (total >= LIMITS.totalError) E('groesse', `Gesamt ${(total / MB).toFixed(1)} MB (Budget 1 GB überschritten)`);
else if (total >= LIMITS.totalWarn) W('groesse', `Gesamt ${(total / MB).toFixed(1)} MB (Warnung ab 200 MB)`);

// ---------- 2) Inhalt: Leak, Preise, Zahlung, Meeting, Sperrnamen (auch in Dateinamen) ----------
for (const f of files) {
  const name = rel(f.p);
  const isText = TEXT_EXT.has(path.extname(f.p).toLowerCase()) || path.basename(f.p).startsWith('.');
  const txt = isText ? fs.readFileSync(f.p, 'utf8') : '';
  const payTxt = txt.replace(L.paymentAllow, '');
  const report = (check, hits, where = name) => { for (const h of hits) E(check, `${where}${h.line ? ':' + h.line : ''}: ${h.name} „${h.text}“`); };

  for (const h of scan(txt, L.internalPatterns)) {
    if (inSkipLinks(f.p) && /^Google-(Drive|Docs)-Link$/.test(h.name)) { W('leak', `${name}:${h.line}: ${h.name} „${h.text}“ (ausgenommen per --skip-links)`); continue; }
    E('leak', `${name}:${h.line}: ${h.name} „${h.text}“`);
  }
  report('leak', scan(txt, L.secretPatterns));
  report('preis', scan(txt, L.pricePatterns));
  for (const h of scan(payTxt, L.paymentPatterns)) {
    const line = txt.split('\n')[h.line - 1] || '';
    const word = h.text.toLowerCase();
    // JS-Bezeichner wie "const stripe = ..." / "stripe.position" (z. B. Streifen am Mammut) sind kein Zahlungsanbieter → Warnung statt Fehler.
    const ident = new RegExp(`(\\b(const|let|var|function)\\s+${word}\\b|\\b${word}\\s*\\.|\\.${word}\\b)`).test(line) && !/https?:|\.com|api|key|secret/i.test(line);
    if (ident && /stripe|checkout/.test(word)) W('zahlung', `${name}:${h.line}: „${h.text}“ nur als JS-Bezeichner (vermutlich „Streifen“), bitte kurz ansehen`);
    else E('zahlung', `${name}:${h.line}: ${h.name} „${h.text}“`);
  }
  report('meeting', scan(txt, L.meetingHosts.map((h) => ({ name: 'Meeting-Link', re: new RegExp(h.replace(/\./g, '\\.'), 'gi') }))));

  // Sperrnamen im Inhalt und im Dateinamen
  for (const [list, check, label] of [[L.blockedRealNames, 'sperrname', 'echter Name'], [L.blockedBrands, 'sperrname', 'Firmenname'], [L.blockedGames, 'fremdspiel', 'fremder Spiel-/Herstellername']]) {
    for (const w of list) {
      const allowed = check === 'sperrname' && consented.has(w.toLowerCase());
      const hits = scan(txt, [{ name: label, re: wordRe(w) }]);
      if (hits.length && allowed) { for (const h of hits) W(check, `${name}:${h.line}: ${label} „${h.text.trim()}“ (erlaubt: realPersonConsent true)`); }
      else report(check, hits);
      if (wordRe(w).test(name)) { if (!allowed) E(check, `Dateiname ${name}: ${label} „${w}“`); }
    }
  }
}

// ---------- 3) noindex in jeder HTML-Seite ----------
const htmlFiles = files.filter((f) => /\.html?$/i.test(f.p));
if (!htmlFiles.length) E('noindex', 'keine HTML-Seite gefunden');
for (const f of htmlFiles) {
  const txt = fs.readFileSync(f.p, 'utf8');
  const metas = [...txt.matchAll(/<meta\b[^>]*>/gi)].map((m) => m[0]);
  const ok = metas.some((t) => /\bname\s*=\s*["']?robots["']?/i.test(t) && /\bcontent\s*=\s*["'][^"']*noindex/i.test(t));
  if (!ok) E('noindex', `${rel(f.p)}: kein <meta name="robots" content="...noindex...">`);
}

// ---------- 4) Linkcheck: lokale Links in HTML/CSS ----------
const ids = (p) => new Set([...fs.readFileSync(p, 'utf8').matchAll(/\sid\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1]));
function checkTarget(from, u, kind) {
  if (/^(data:|mailto:|tel:|javascript:|blob:|#?$)/i.test(u)) { if (u.startsWith('#') && u.length > 1 && from.endsWith('.html') && !ids(from).has(decodeURIComponent(u.slice(1)))) E('linkcheck', `${rel(from)}: Anker fehlt ${u}`); return; }
  if (/^(https?:)?\/\//i.test(u)) { W('linkcheck', `${rel(from)}: externer ${kind} ${u}`); return; }
  const [filePart, hash] = u.split('#');
  const clean = decodeURIComponent(filePart.split('?')[0]);
  let target = clean.startsWith('/') ? path.join(site, clean) : path.resolve(path.dirname(from), clean);
  if (clean.endsWith('/') || (fs.existsSync(target) && fs.statSync(target).isDirectory())) target = path.join(target, 'index.html');
  if (!fs.existsSync(target)) { E('linkcheck', `${rel(from)}: ${kind} fehlt → ${u}`); return; }
  if (!path.resolve(target).startsWith(path.resolve(site))) W('linkcheck', `${rel(from)}: ${kind} zeigt aus dem Paket heraus → ${u}`);
  if (hash && /\.html?$/i.test(target) && !ids(target).has(decodeURIComponent(hash))) E('linkcheck', `${rel(from)}: Anker fehlt → ${u}`);
}
let linkCount = 0;
for (const f of files) {
  const ext = path.extname(f.p).toLowerCase();
  if (!['.html', '.htm', '.css'].includes(ext)) continue;
  if (inSkipLinks(f.p)) continue;
  const txt = fs.readFileSync(f.p, 'utf8');
  if (ext !== '.css') for (const m of txt.matchAll(/\s(?:href|src|poster)\s*=\s*["']([^"']+)["']/gi)) { linkCount++; checkTarget(f.p, m[1].trim(), 'Link'); }
  for (const m of txt.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/gi)) { linkCount++; checkTarget(f.p, m[1].trim(), 'CSS-url'); }
  // ES-Module: relative Importe in HTML-Inline-Skripten
  for (const m of txt.matchAll(/\bfrom\s*["'](\.{1,2}\/[^"']+)["']/g)) { linkCount++; checkTarget(f.p, m[1], 'Import'); }
}
// Relative ES-Importe in .js (z. B. main.js → vendor/three.module.js über Importmap zählt als Name, nicht Pfad)
for (const f of files.filter((x) => /\.m?js$/i.test(x.p))) {
  if (inSkipLinks(f.p)) continue;
  const txt = fs.readFileSync(f.p, 'utf8');
  for (const m of txt.matchAll(/\b(?:from|import)\s*\(?\s*["'](\.{1,2}\/[^"']+)["']/g)) { linkCount++; checkTarget(f.p, m[1], 'Import'); }
  for (const m of txt.matchAll(/\bfetch\(\s*["'](\.{1,2}\/[^"']+)["']/g)) { linkCount++; checkTarget(f.p, m[1], 'fetch'); }
}
// scene-Pfade aus ages.json (lazy geladene Szenendateien): nur Warnung, solange es keine Szenen gibt
if (ages) for (const e of [...(ages.eras || []), ...(ages.specialPlanets || [])]) if (e.scene) {
  linkCount++;
  if (!fs.existsSync(path.join(path.dirname(agesPath), e.scene))) W('linkcheck', `${rel(agesPath)}: Szene für '${e.id}' fehlt → ${e.scene}`);
}

// ---------- 5) Config ----------
if (agesPath && ages) {
  const { spawnSync } = require('child_process');
  const r = spawnSync(process.execPath, [path.join(__dirname, '..', 'tools', 'validate-config.js'), agesPath], { encoding: 'utf8' });
  const out = (r.stdout || '') + (r.stderr || '');
  for (const line of out.split('\n')) {
    if (/WARNUNG/.test(line)) W('config', line.replace(/^\s*⚠ WARNUNG\s*/, `${rel(agesPath)}: `));
    if (/FEHLER/.test(line)) E('config', line.replace(/^\s*✘ FEHLER\s*/, `${rel(agesPath)}: `));
  }
} else if (!agesPath) W('config', 'keine ages.json im Paket gefunden (Config-Prüfung übersprungen)');

// ---------- Ausgabe ----------
const checks = ['leak', 'preis', 'zahlung', 'meeting', 'sperrname', 'fremdspiel', 'noindex', 'groesse', 'linkcheck', 'config', 'paket'];
const key = (x) => x.check + '|' + x.m;
const dedupe = (arr) => { const seen = new Map(); for (const x of arr) { const k = key(x); if (seen.has(k)) seen.get(k).n++; else seen.set(k, { ...x, n: 1 }); } return [...seen.values()].map((x) => ({ check: x.check, m: x.m + (x.n > 1 ? ` (${x.n}×)` : '') })); };
errors.splice(0, errors.length, ...dedupe(errors)); warnings.splice(0, warnings.length, ...dedupe(warnings));
console.log(`SITE-CHECKS für ${site} (${files.length} Dateien, ${(total / MB).toFixed(2)} MB, ${htmlFiles.length} HTML, ${linkCount} Links/Importe geprüft)`);
for (const c of checks) {
  const e = errors.filter((x) => x.check === c), w = warnings.filter((x) => x.check === c);
  if (!e.length && !w.length) { if (c !== 'paket') console.log(`  ✔ ${c}`); continue; }
  console.log(`  ${e.length ? '✘' : '⚠'} ${c}: ${e.length} Fehler, ${w.length} Warnungen`);
  for (const x of e) console.log(`      ✘ ${x.m}`);
  for (const x of w) console.log(`      ⚠ ${x.m}`);
}
console.log(errors.length ? `ERGEBNIS: ${errors.length} Fehler, ${warnings.length} Warnungen` : `ERGEBNIS: keine Fehler, ${warnings.length} Warnungen`);
process.exit(errors.length ? 1 : 0);
