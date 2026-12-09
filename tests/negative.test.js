#!/usr/bin/env node
// Negativtests: Jede Fixture muss das erwartete Ergebnis liefern (rot = Exit 1, grün = Exit 0, Warnung = Exit 0 mit ⚠).
'use strict';
const { spawnSync } = require('child_process'), path = require('path');
const root = path.join(__dirname, '..'), F = path.join(__dirname, 'fixtures');
const site = (d) => [path.join(__dirname, 'site-checks.js'), path.join(F, d)];
const cfg = (f) => [path.join(root, 'tools', 'validate-config.js'), path.join(F, 'config', f)];
const cases = [
  // Site-Checks
  { name: 'Basis ohne Verstöße → grün', cmd: site('basis'), exit: 0, want: [] },
  { name: 'Preis (25 €) → rot', cmd: site('preis'), exit: 1, want: ['✘ preis'] },
  { name: 'Stripe-Link → rot', cmd: site('stripe-link'), exit: 1, want: ['✘ zahlung'] },
  { name: 'Meeting-Link (zoom.us) → rot', cmd: site('meeting'), exit: 1, want: ['✘ meeting'] },
  { name: 'echter Name ohne Einwilligung → rot', cmd: site('sperrname'), exit: 1, want: ['✘ sperrname'] },
  { name: 'echter Name mit realPersonConsent true → Warnung, grün', cmd: site('consent-ok'), exit: 0, want: ['erlaubt: realPersonConsent true'] },
  { name: 'fremder Spielname → rot', cmd: site('fremdspiel'), exit: 1, want: ['✘ fremdspiel'] },
  { name: 'Firmenname → rot', cmd: site('firmenname'), exit: 1, want: ['✘ sperrname'] },
  { name: 'HTML ohne noindex → rot', cmd: site('noindex'), exit: 1, want: ['✘ noindex'] },
  { name: 'fehlender lokaler Link → rot', cmd: site('link-fehlt'), exit: 1, want: ['✘ linkcheck'] },
  { name: 'Datei 6 MB → Warnung, grün', cmd: site('groesse-warn'), exit: 0, want: ['Warnung ab 5 MB'] },
  { name: 'actions/checkout (auch außerhalb .github) → grün', cmd: site('zahlung-actions-checkout'), exit: 0, want: [] },
  // Config-Validator
  { name: 'Config: Shivas ages.json → gültig', cmd: cfg('gueltig-shiva.json'), exit: 0, want: [] },
  { name: 'Config: ages.extended.json → gültig', cmd: cfg('gueltig-extended.json'), exit: 0, want: [] },
  { name: 'Config: doppelte id → rot', cmd: cfg('doppelte-id.json'), exit: 1, want: ['doppelt'] },
  { name: 'Config: Lücke in Reihenfolge → rot', cmd: cfg('luecke-reihenfolge.json'), exit: 1, want: ['nicht lückenlos'] },
  { name: 'Config: nur 2 Stationen → rot', cmd: cfg('zwei-stationen.json'), exit: 1, want: ['genau 3 erwartet'] },
  { name: 'Config: Aufstiegsziel fehlt → rot', cmd: cfg('aufstiegsziel-fehlt.json'), exit: 1, want: ['existiert nicht'] },
  { name: 'Config: keine spielbare Fortbewegung → rot', cmd: cfg('keine-spielbare-fortbewegung.json'), exit: 1, want: ['keine spielbare Fortbewegung'] },
  { name: 'Config: Modell mit source ohne license → rot', cmd: cfg('modell-ohne-lizenz.json'), exit: 1, want: ['license fehlt'] },
  { name: 'Config: meetingLink ohne Freigabe → rot', cmd: cfg('meetinglink-ohne-freigabe.json'), exit: 1, want: ['meetingLinkApproved'] },
  { name: 'Config: bezahlte Storyline mit Zusatzfeld → rot', cmd: cfg('bezahl-storyline-extra.json'), exit: 1, want: ['paidStoryline'] },
  { name: 'Config: spielbar außerhalb firstTestScope → Warnung, grün', cmd: cfg('scope-warnung.json'), exit: 0, want: ['WARNUNG', 'firstTestScope'] },
];
let bad = 0;
for (const c of cases) {
  const r = spawnSync(process.execPath, c.cmd, { encoding: 'utf8' });
  const out = (r.stdout || '') + (r.stderr || '');
  const okExit = r.status === c.exit;
  const okWant = c.want.every((w) => out.includes(w));
  const ok = okExit && okWant;
  if (!ok) bad++;
  console.log(`  ${ok ? '✔' : '✘'} ${c.name} (Exit ${r.status}, erwartet ${c.exit})`);
  if (!ok) console.log(out.split('\n').map((l) => '        ' + l).join('\n'));
}
console.log(bad ? `NEGATIVTESTS: ${bad} von ${cases.length} fehlgeschlagen` : `NEGATIVTESTS: alle ${cases.length} wie erwartet`);
process.exit(bad ? 1 : 0);
