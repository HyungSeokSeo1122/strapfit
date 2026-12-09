// Generates ios/StrapFit/Resources/Localizable.xcstrings from src/strings/{ko,en}.ts.
// Usage (repo root): node --experimental-strip-types ios/scripts/gen-strings.mjs
import { writeFileSync } from 'node:fs';
import { ko } from '../../src/strings/ko.ts';
import { en } from '../../src/strings/en.ts';

// Parameters that are numbers use %lld, everything else %@.
const NUMERIC = new Set(['n', 'total', 'mb', 'max', 'g', 's']);

function paramNames(fn) {
  const m = /^\(?([^)=]*)\)?\s*=>/.exec(fn.toString().trim());
  return m ? m[1].split(',').map((x) => x.split(':')[0].trim()).filter(Boolean) : [];
}

function flatten(obj, prefix, out) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'function') {
      const names = paramNames(v);
      const args = names.map((n, i) => {
        const spec = NUMERIC.has(n) ? 'lld' : '@';
        const token = names.length > 1 ? `%${i + 1}$${spec}` : `%${spec}`;
        return { toString: () => token, valueOf: () => token };
      });
      out[key] = v(...args);
    } else if (v && typeof v === 'object') flatten(v, key, out);
    else out[key] = v;
  }
}

const k = {}, e = {};
flatten(ko, '', k);
flatten(en, '', e);
const strings = {};
for (const key of Object.keys(k).sort()) {
  if (!(key in e)) throw new Error(`missing en: ${key}`);
  strings[key] = {
    extractionState: 'manual',
    localizations: {
      ko: { stringUnit: { state: 'translated', value: String(k[key]) } },
      en: { stringUnit: { state: 'translated', value: String(e[key]) } },
    },
  };
}
for (const key of Object.keys(e)) if (!(key in k)) throw new Error(`missing ko: ${key}`);
const out = { sourceLanguage: 'ko', strings, version: '1.0' };
writeFileSync(new URL('../StrapFit/Resources/Localizable.xcstrings', import.meta.url), JSON.stringify(out, null, 2) + '\n');
console.log(Object.keys(strings).length, 'keys');
