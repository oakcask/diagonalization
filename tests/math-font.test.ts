import { existsSync, readFileSync } from 'node:fs';
import { Blob, Face } from 'harfbuzzjs';
import { describe, expect, it } from 'vitest';
import { decompress } from 'wawoff2';
import { type Big, fmtFormula, hyper, norm, num, strengthFormula } from '../src/core/big';
import { GRAHAM, NAMED } from '../src/core/defs';
import { type Expr, type Formula, prose } from '../src/core/expr';
import { describeLaw, OMEGA } from '../src/core/law';
import { GLOSSARY } from '../src/glossary';

interface MathFontConfig {
  output: string;
  file: string;
  ranges: [string, string][];
}

const config: MathFontConfig = JSON.parse(
  readFileSync(new URL('../tools/fonts/math-font.json', import.meta.url), 'utf8'),
);
const codePointsInRanges = () =>
  config.ranges.flatMap(([from, to]) => {
    const first = Number.parseInt(from, 16);
    return Array.from({ length: Number.parseInt(to, 16) - first + 1 }, (_, i) => first + i);
  });
const isAssigned = (cp: number) => !/\p{Cn}/u.test(String.fromCodePoint(cp));
const covered = (cp: number) =>
  config.ranges.some(
    ([from, to]) => cp >= Number.parseInt(from, 16) && cp <= Number.parseInt(to, 16),
  );

const PLANCK_H = 0x210e;
function mathAutoItalic(c: string): number {
  const cp = c.codePointAt(0) ?? 0;
  if (c === 'h') return PLANCK_H;
  if (c >= 'a' && c <= 'z') return 0x1d44e + cp - 0x61;
  if (c >= 'A' && c <= 'Z') return 0x1d434 + cp - 0x41;
  if (cp >= 0x3b1 && cp <= 0x3c9) return 0x1d6fc + cp - 0x3b1;
  if (cp >= 0x391 && cp <= 0x3a9) return 0x1d6e2 + cp - 0x391;
  return cp;
}

function glyphs(e: Expr): number[] {
  switch (e.t) {
    case 'pow':
      return [...glyphs(e.base), ...glyphs(e.exp)];
    case 'sub':
      return [...glyphs(e.base), ...glyphs(e.sub)];
    case 'row':
      return e.items.flatMap(glyphs);
    case 'term':
      return glyphs(e.body);
    case 'text':
      return [];
    case 'id':
      return [...e.v].length === 1
        ? [mathAutoItalic(e.v)]
        : [...e.v].map((c) => c.codePointAt(0) ?? 0);
    default:
      return [...e.v].map((c) => c.codePointAt(0) ?? 0);
  }
}

const formulasIn = (text: string) =>
  prose(text).filter((segment): segment is Formula => typeof segment !== 'string');

const SAMPLE_VALUES: Big[] = [
  num(3.14),
  norm(0, 1, 45.2),
  norm(0, 1, 12_345_678),
  norm(0, 2, 3.45),
  norm(0, 2, 9_876_543),
  hyper(3, num(9)),
  hyper(4, num(2.4)),
  hyper(50, num(10)),
  { n: 1, k: 4, h: 2.4 },
  { n: 2, k: 1, h: 100 },
  GRAHAM,
];

describe('math font subset', () => {
  it('covers every glyph that formulas render in the math font', () => {
    const formulas: Formula[] = [
      ...NAMED.flatMap((n) => formulasIn(n.note)),
      ...Object.values(GLOSSARY).flatMap((e) => formulasIn(e.body)),
      ...SAMPLE_VALUES.flatMap((v) => [fmtFormula(v), strengthFormula(v)]),
      ...[1, 2, 3, 5, OMEGA].flatMap((j) => formulasIn(describeLaw({ kind: 'shift', j, d: 1.3 }))),
    ];
    const missing = new Set<string>();
    for (const f of formulas)
      for (const cp of glyphs(f.root))
        if (!covered(cp)) missing.add(`U+${cp.toString(16).toUpperCase()} in ${f.text}`);
    expect([...missing]).toEqual([]);
  });

  const dir = new URL(`../${config.output}/`, import.meta.url);

  it('was generated from the current ranges', async () => {
    const woff2 = readFileSync(new URL(config.file, dir));
    const face = new Face(new Blob(await decompress(woff2)), 0);
    expect([...face.collectUnicodes()].sort((a, b) => a - b)).toEqual(
      codePointsInRanges().filter(isAssigned),
    );
    expect(face.referenceTable('MATH')?.length).toBeGreaterThan(0);
  });

  it('ships the subset with its license', () => {
    expect(existsSync(new URL(config.file, dir))).toBe(true);
    expect(readFileSync(new URL('OFL.txt', dir), 'utf8')).toContain(
      'SIL OPEN FONT LICENSE Version 1.1',
    );
  });
});
