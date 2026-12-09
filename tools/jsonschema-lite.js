// Minimaler JSON-Schema-Prüfer (Teilmenge von Draft 2020-12), ohne Abhängigkeiten.
// Unterstützt: type, required, properties, additionalProperties (bool|Schema), items, enum, const,
// minItems, maxItems, minLength, minimum, exclusiveMinimum, pattern, oneOf, anyOf, $ref (#/$defs/...).
'use strict';
function typeOf(v) { if (v === null) return 'null'; if (Array.isArray(v)) return 'array'; if (Number.isInteger(v)) return 'integer'; return typeof v; }
function resolve(root, ref) { return ref.replace(/^#\//, '').split('/').reduce((o, k) => o[k.replace(/~1/g, '/').replace(/~0/g, '~')], root); }
function validate(schema, data, root = schema, p = '$', errs = []) {
  if (schema === true) return errs; if (schema === false) { errs.push(`${p}: nicht erlaubt`); return errs; }
  if (schema.$ref) return validate(resolve(root, schema.$ref), data, root, p, errs);
  const t = typeOf(data);
  if (schema.type) { const ts = [].concat(schema.type); if (!ts.includes(t) && !(t === 'integer' && ts.includes('number'))) errs.push(`${p}: Typ ${t}, erwartet ${ts.join('|')}`); }
  if (schema.enum && !schema.enum.some((e) => JSON.stringify(e) === JSON.stringify(data))) errs.push(`${p}: Wert ${JSON.stringify(data)} nicht in [${schema.enum.map((e) => JSON.stringify(e)).join(', ')}]`);
  if ('const' in schema && JSON.stringify(schema.const) !== JSON.stringify(data)) errs.push(`${p}: muss ${JSON.stringify(schema.const)} sein`);
  if (typeof data === 'string') { if (schema.minLength && data.length < schema.minLength) errs.push(`${p}: zu kurz`); if (schema.pattern && !new RegExp(schema.pattern).test(data)) errs.push(`${p}: passt nicht zu ${schema.pattern}`); }
  if (typeof data === 'number') { if ('minimum' in schema && data < schema.minimum) errs.push(`${p}: < ${schema.minimum}`); if ('exclusiveMinimum' in schema && data <= schema.exclusiveMinimum) errs.push(`${p}: <= ${schema.exclusiveMinimum}`); }
  if (Array.isArray(data)) {
    if ('minItems' in schema && data.length < schema.minItems) errs.push(`${p}: ${data.length} Einträge, mindestens ${schema.minItems}`);
    if ('maxItems' in schema && data.length > schema.maxItems) errs.push(`${p}: ${data.length} Einträge, höchstens ${schema.maxItems}`);
    if (schema.items) data.forEach((d, i) => validate(schema.items, d, root, `${p}[${i}]`, errs));
  }
  if (t === 'object') {
    for (const r of schema.required || []) if (!(r in data)) errs.push(`${p}: Pflichtfeld '${r}' fehlt`);
    for (const [k, v] of Object.entries(data)) {
      if (schema.properties && k in schema.properties) validate(schema.properties[k], v, root, `${p}.${k}`, errs);
      else if (schema.additionalProperties === false) errs.push(`${p}: zusätzliches Feld '${k}' nicht erlaubt`);
      else if (schema.additionalProperties && typeof schema.additionalProperties === 'object') validate(schema.additionalProperties, v, root, `${p}.${k}`, errs);
    }
  }
  if (schema.oneOf) { const n = schema.oneOf.filter((s) => validate(s, data, root, p, []).length === 0).length; if (n !== 1) errs.push(`${p}: passt zu ${n} von oneOf (genau 1 erwartet)`); }
  if (schema.anyOf && !schema.anyOf.some((s) => validate(s, data, root, p, []).length === 0)) errs.push(`${p}: passt zu keiner anyOf-Variante`);
  return errs;
}
module.exports = { validate };
