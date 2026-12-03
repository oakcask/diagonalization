import { describe, expect, it } from 'vitest';
import { NAMED } from '../src/core/defs';
import { GLOSSARY, glossaryHtml, termify } from '../src/glossary';

const terms = (html: string) =>
  [...html.matchAll(/data-term="(\w+)">([^<]*)</g)].map((m) => m.slice(1));

describe('termify', () => {
  it('wraps big-number terms in text', () => {
    expect(terms(termify('指数の塔 +3段（10↑↑）'))).toEqual([
      ['tower', '指数の塔'],
      ['tetration', '↑↑'],
    ]);
    expect(terms(termify('グーゴルプレックスとグーゴル'))).toEqual([
      ['googolplex', 'グーゴルプレックス'],
      ['googol', 'グーゴル'],
    ]);
    expect(terms(termify('10↑↑↑↑2.40 ・ 10↑^5 2.00 ・ f₂∘f₂'))).toEqual([
      ['hexation', '↑↑↑↑'],
      ['arrows', '↑^'],
      ['fgh', 'f₂∘f₂'],
    ]);
  });

  it('leaves tags, attributes and names alone', () => {
    const html = '<div class="x" data-tip="<b>グーゴル</b> > 10">対角化超越炉</div>';
    expect(termify(html)).toBe(html);
  });

  it('does not mistake subscripts inside words for terms', () => {
    expect(terms(termify('log₁₀(1 + カウント) ・ g₆₄ ・ (f₃)'))).toEqual([
      ['graham', 'g₆₄'],
      ['fgh', 'f₃'],
    ]);
  });

  it('does not wrap twice', () => {
    const once = termify('グラハム数 g₆₄');
    expect(termify(once)).toBe(once);
  });

  it('does not wrap the term in its own explanation', () => {
    for (const id of Object.keys(GLOSSARY)) {
      const html = glossaryHtml(id);
      expect(html).not.toContain(`data-term="${id}"`);
    }
  });

  it('explains every named number that has a term', () => {
    const ids = new Set(Object.keys(GLOSSARY));
    for (const t of terms(termify(NAMED.map((n) => n.name).join('、'))))
      expect(ids.has(t[0])).toBe(true);
    expect(termify('グラハム数 g₆₄')).toContain('data-term="graham"');
  });
});
