#!/usr/bin/env node
// Erzeugt ages.extended.json = Shivas ages.json (unveränderte Felder und Werte) + optionale Zusatzfelder + specialPlanets.
// Aufruf: node tools/build-extended.js [pfad/zu/shivas/ages.json]
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const src = process.argv[2] || path.join(root, '.shiva-ages.base.json');
const base = JSON.parse(fs.readFileSync(src, 'utf8'));

const AUSBAU = 'im Ausbau'; // Shivas Schreibweise
const movement = (adlerDefault) => [
  { mode: 'laufen', status: adlerDefault ? AUSBAU : 'spielbar' },
  { mode: 'pferd', status: AUSBAU },
  { mode: 'adler', status: AUSBAU },
];
const heroes = () => Array.from({ length: 7 }, (_, i) => ({ id: 'held_' + (i + 1), style: 'stilisiert' }));

const out = {
  version: base.version,
  erster_test: 'steinzeit',
  firstTestScope: ['laufen', 'returnLight', 'steinzeit', 'encounter:mammut', 'spirit:1'],
  returnLight: { visible: 'immer', desktop: 'leuchtet bei hover', mobile: 'unten am Rand', label: 'Zurück zum Schiff', target: 'schiff' },
  mounts: {
    pferd: { model: 'pferd', source: 'eigenes Low-Poly oder CC0', license: 'offen' },
    weisser_adler: { model: 'weisser_adler', source: 'eigenes Low-Poly oder CC0', license: 'offen' },
  },
  lightBeam: { playable: true, color: '#f5c542', radius_staerkung: 6, status: AUSBAU },
  gameModes: [
    { id: 'storyline', status: AUSBAU },
    { id: 'lichtstrahl', status: AUSBAU },
    { id: 'freies_erkunden', status: AUSBAU },
  ],
  eras: base.eras.map((e) => {
    const x = JSON.parse(JSON.stringify(e));
    x.type = 'laufen';
    if (x.id === 'indigene') { x.labelOpen = true; x.labelNote = 'Robin entscheidet: Indianer / Indigene Kulturen'; }
    x.stations = x.stations.map((s, i) => ({ ...s, id: `${x.id}_station_${i + 1}`, title: `Platzhalter: Station ${i + 1}` }));
    if (x.id === 'steinzeit') {
      x.encounters = x.encounters.map((en) => (en.type === 'mammoth' ? { ...en, status: 'spielbar' } : en));
      x.spirits = x.spirits.map((s, i) => (i === 0 ? { name: 'Spirit 1 (Platzhalter)', trigger: 'tap', status: 'spielbar', ...s } : s));
    }
    x.heroes = heroes();
    x.crowd = { aktiv: false, anzahl: 0, verhalten: 'umherlaufen', label_offen: true };
    x.movement = movement(false);
    x.defaultMovement = 'laufen';
    x.wanderingSpirits = [];
    x.planetEncounters = [];
    x.scene = `szenen/${x.id}.json`;
    x.paidStoryline = { anzeige: 'bald verfügbar' };
    return x;
  }),
  specialPlanets: [
    {
      id: 'adler', name: 'Adler-Planet', type: 'flug', status: AUSBAU,
      flyer: { model: 'weisser_adler', source: 'eigenes Low-Poly oder CC0', license: 'offen' },
      unlockRule: 'immer', stations: [],
      movement: [{ mode: 'adler', status: AUSBAU }, { mode: 'laufen', status: 'spielbar' }],
      defaultMovement: 'adler',
    },
    {
      id: 'figuren', name: 'Figuren-Planet', type: 'figuren', status: AUSBAU,
      characters: [
        { id: 'figur_1', role: 'heiler', displayName: 'Figur 1', realPersonConsent: false, style: 'stilisiert' },
        { id: 'figur_2', role: 'reisefeld', roleOpen: true, displayName: 'Figur 2', realPersonConsent: false, style: 'stilisiert' },
        { id: 'figur_3', role: 'forschung', displayName: 'Figur 3', realPersonConsent: false, style: 'stilisiert' },
      ],
    },
    {
      id: 'spirit', name: 'Spirit-Planet', type: 'spirit', status: AUSBAU, landable: false, preview: true,
      visual: { color: '#ffffff', glow: true, pulse: true, visibleFromShip: true },
      spirits: [], spiritsElsewhereOpen: true,
    },
    {
      id: 'tools', name: 'Tools-Planet', type: 'tools', status: AUSBAU, landable: false, preview: true,
      visual: { color: '#ff4fa3', glow: true },
      toolSlots: [], conceptOwner: 'Ara',
    },
    {
      id: 'coaching', name: 'Coaching-Planet', type: 'coaching', status: AUSBAU, landable: false,
      visual: { color: '#d4af37', glow: true },
      meetingLink: '', meetingLinkApproved: false, sessionTimes: [],
    },
  ],
};
fs.writeFileSync(path.join(root, 'ages.extended.json'), JSON.stringify(out, null, 2) + '\n');
console.log('ages.extended.json geschrieben aus', src);
