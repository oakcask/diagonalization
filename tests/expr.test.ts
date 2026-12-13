import { describe, expect, it } from 'vitest';
import { type Expr, formula, prose, proseText, terms } from '../src/core/expr';

function shape(e: Expr): string {
  switch (e.t) {
    case 'pow':
      return `(${shape(e.base)})^(${shape(e.exp)})`;
    case 'sub':
      return `(${shape(e.base)})_(${shape(e.sub)})`;
    case 'row':
      return e.items.map(shape).join(' ');
    case 'term':
      return `[${e.id}: ${shape(e.body)}]`;
    case 'num':
      return e.v;
    case 'id':
      return `$${e.v}`;
    case 'text':
      return `"${e.v}"`;
    case 'op':
      return e.v;
  }
}

const parsed = (text: string) => shape(formula(text).root);

describe('formula', () => {
  it('keeps the source text as its plain form', () => {
    for (const text of ['10^10^100', '10↑^(1.23e45)10', 'f_{ω+1}', '10¹⁰⁰', '1.00e13'])
      expect(formula(text).text).toBe(text);
  });

  it('reads numbers with digit grouping and e-notation as single numbers', () => {
    expect(parsed('1.23e45')).toBe('1.23e45');
    expect(parsed('10^12,345,678')).toBe('(10)^(12,345,678)');
  });

  it('stacks carets from the right like a power tower', () => {
    expect(parsed('10^10^3.45')).toBe('(10)^((10)^(3.45))');
  });

  it('drops grouping parentheses after a caret or underscore', () => {
    expect(parsed('10^(7×2¹²²)')).toBe('(10)^(7 × (2)^(122))');
    expect(parsed('g_(n+1)')).toBe('[graham: ($g)_($n + 1)]');
    expect(parsed('f_{ω+1}')).toBe('[fgh: ($f)_($ω + 1)]');
  });

  it('keeps ordinary parentheses visible', () => {
    expect(parsed('f_ω(n)')).toBe('[fgh: ($f)_($ω)] ( $n )');
  });

  it('reads Unicode super- and subscripts as scripts', () => {
    expect(parsed('2^M₁₂₇ − 1')).toBe('(2)^(($M)_(127)) − 1');
    expect(parsed('n·2ⁿ')).toBe('$n · (2)^($n)');
    expect(parsed('log₁₀ x')).toBe('($log)_(10) $x');
  });

  it('links arrow runs and arrows with a count to their glossary terms', () => {
    expect(parsed('10↑↑3.45')).toBe('10 [tetration: ↑↑] 3.45');
    expect(parsed('10↑↑↑↑2.40')).toBe('10 [hexation: ↑↑↑↑] 2.40');
    expect(parsed('10↑^5 3.45')).toBe('10 [arrows: (↑)^(5)] 3.45');
    expect(parsed('10↑⁵⁰10')).toBe('10 [arrows: (↑)^(50)] 10');
    expect(parsed('a↑b')).toBe('$a ↑ $b');
  });

  it('nests arrow counts that are themselves arrow expressions', () => {
    expect(parsed('10↑^(10↑↑3.00)10')).toBe('10 [arrows: (↑)^(10 [tetration: ↑↑] 3.00)] 10');
  });

  it('links subscripted fast-growing functions, Graham steps and MM₁₂₇', () => {
    expect(terms(formula('f₂∘f₂').root)).toEqual(['fgh', 'fgh']);
    expect(terms(formula('g₆₄').root)).toEqual(['graham']);
    expect(terms(formula('MM₁₂₇').root)).toEqual(['mm127']);
    expect(terms(formula('log₁₀ x').root)).toEqual([]);
  });

  it('keeps words that are not math as text', () => {
    expect(parsed('10↑^(…)10 ×12重')).toBe('10 [arrows: (↑)^(…)] 10 × 12 "重"');
  });
});

describe('prose', () => {
  it('splits dollar-delimited formulas out of prose', () => {
    const [before, f, after] = prose('大きさは $10^(7×2¹²²)$ ほど');
    expect(before).toBe('大きさは ');
    expect(typeof f === 'string' ? f : f.text).toBe('10^(7×2¹²²)');
    expect(after).toBe(' ほど');
  });

  it('reads as plain text without the delimiters', () => {
    expect(proseText('A(x) = $10↑^x 10$')).toBe('A(x) = 10↑^x 10');
  });
});
