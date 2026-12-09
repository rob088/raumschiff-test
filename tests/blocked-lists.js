// Sperrlisten für das öffentliche Paket. Diese Datei gehört NICHT ins öffentliche Paket.
'use strict';
const j = (...p) => p.join(''); // zusammengesetzt, damit die Listen sich nicht selbst in Kopien melden

// Echte Personen: nur erlaubt, wenn ein Eintrag in ages.json (characters) mit passendem Namen realPersonConsent: true hat.
const blockedRealNames = ['Levent', 'Erik', 'Christine'];

// Firmen-/Markennamen, die nicht öffentlich erscheinen sollen
const blockedBrands = [j('Brand ', 'Solutions'), j('R.Brandt ', 'Solutions'), j('Universal ', 'Solutions')];

// Fremde Spiele/Hersteller (keine fremden Namen/Assets)
const blockedGames = [j('Age of ', 'Empires'), j('Empire ', 'Earth'), j('Assassin', "'s Creed").replace("'s Creed", ''), 'Ubisoft', j('Ensemble ', 'Studios'), j('Microsoft ', 'Studios')];

// Meeting-Links
const meetingHosts = [j('zoom', '.us'), j('meet.google', '.com'), j('teams.microsoft', '.com')];

// Interne Pfade und private Links
const internalPatterns = [
  { name: 'interner Pfad', re: new RegExp(j('/work', 'space'), 'i') },
  { name: 'interner Pfad', re: new RegExp(j('/home', '/box'), 'i') },
  { name: 'interner Pfad', re: new RegExp(j('/cur', 'sor'), 'i') },
  { name: 'Google-Drive-Link', re: new RegExp(j('drive', '\\.google\\.'), 'i') },
  { name: 'Google-Docs-Link', re: new RegExp(j('docs', '\\.google\\.'), 'i') },
  { name: 'externes Font-CDN', re: new RegExp(j('fonts\\.google', 'apis'), 'i') },
  { name: 'externes Font-CDN', re: new RegExp(j('fonts\\.g', 'static'), 'i') },
];

// Preise und Zahlungsanbieter
const E = '\u20ac';
const pricePatterns = [
  { name: 'Preis (Euro-Betrag)', re: new RegExp(`[0-9]\\s*${E}|${E}\\s*[0-9]`) },
  { name: 'Preis (Währungskürzel)', re: new RegExp(`\\b${j('EU', 'R')}\\b\\s*[0-9]|[0-9]\\s*\\b${j('EU', 'R')}\\b`) },
  // $ zählt nur als Preis, wenn es nicht Teil eines Bezeichners ist (three.js-Bundler erzeugt Namen wie _quaternion$4, _v0$2).
  // $ zählt nur, wenn links kein Bezeichner/Anführungszeichen steht ('$1' = Regex-Rückverweis) und rechts kein '{' (Template ${x}).
  { name: 'Preis ($-Betrag)', re: /(?<![\w$'"\`])\$\s?[0-9]|[0-9]\s?\$(?![\w${])/ },
];
const paymentPatterns = [
  { name: 'Zahlungsanbieter', re: new RegExp(j('\\bstri', 'pe\\b'), 'i') },
  { name: 'Zahlungsanbieter', re: new RegExp(j('\\bpay', 'pal\\b'), 'i') },
  { name: 'Bezahlvorgang', re: new RegExp(j('\\bcheck', 'out\\b'), 'i') },
  { name: 'Zahlungsanbieter', re: new RegExp(j('\\bklar', 'na\\b'), 'i') },
  { name: 'Zahlungsanbieter', re: new RegExp(j('\\bmol', 'lie\\b'), 'i') },
  { name: 'Zahlungsskript', re: new RegExp(j('js\\.stri', 'pe\\.com'), 'i') },
];
// Technischer Begriff, kein Bezahlvorgang: die GitHub-Action "actions/checkout@v4" wird vor der Prüfung ausgeblendet.
const paymentAllow = new RegExp(j('actions/', 'check', 'out@[0-9a-zA-Z./_-]*'), 'g');

// API-Keys und Tokens (typische Präfixe/Zuweisungen)
const secretPatterns = [
  { name: 'API-Key/Token', re: new RegExp(j('\\bsk', '_(live|test)_[0-9a-zA-Z]{8,}')) },
  { name: 'API-Key/Token', re: new RegExp(j('\\bpk', '_(live|test)_[0-9a-zA-Z]{8,}')) },
  { name: 'API-Key/Token', re: /\bAIza[0-9A-Za-z_\-]{20,}/ },
  { name: 'API-Key/Token', re: /\bgh[pousr]_[0-9A-Za-z]{20,}/ },
  { name: 'API-Key/Token', re: /\bxox[abprs]-[0-9A-Za-z-]{10,}/ },
  { name: 'API-Key/Token', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { name: 'API-Key/Token', re: /\b(api[_-]?key|secret|access[_-]?token)\b\s*[:=]\s*["'][0-9A-Za-z_\-]{12,}["']/i },
];

module.exports = { blockedRealNames, blockedBrands, blockedGames, meetingHosts, internalPatterns, pricePatterns, paymentPatterns, paymentAllow, secretPatterns };
