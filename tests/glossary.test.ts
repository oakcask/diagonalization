import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { NAMED } from '../src/core/defs';
import { GLOSSARY, glossaryContent, termify } from '../src/glossary';
import { proseNodes } from '../src/math';
import { markup } from './react-markup';

const terms = (node: Parameters<typeof markup>[0]) =>
  [...markup(node).matchAll(/data-term="(\w+)">([^<]*)</g)].map((m) => m.slice(1));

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
    expect(terms(termify('10↑↑↑↑2.40 ・ 10↑^5 2.00'))).toEqual([
      ['hexation', '↑↑↑↑'],
      ['arrows', '↑^'],
    ]);
  });

  it('leaves tags, attributes and names alone', () => {
    const node = createElement(
      'div',
      { className: 'x', 'data-tip': '<b>グーゴル</b> > 10' },
      '対角化超越炉',
    );
    expect(renderToStaticMarkup(termify(node))).toBe(renderToStaticMarkup(node));
  });

  it('does not mistake subscripts inside words for terms', () => {
    expect(terms(termify('log₁₀(1 + カウント) ・ g₆₄'))).toEqual([['graham', 'g₆₄']]);
  });

  it('links terms inside formulas from their structure', () => {
    const html = markup(proseNodes('バッジ $f₂∘f₂$ と $10↑^5 2.00$'));
    expect(html.match(/data-term="\w+"/g)).toEqual([
      'data-term="fgh"',
      'data-term="fgh"',
      'data-term="arrows"',
    ]);
  });

  it('does not wrap twice', () => {
    const once = termify('グラハム数 g₆₄');
    expect(renderToStaticMarkup(termify(once))).toBe(renderToStaticMarkup(once));
  });

  it('does not wrap the term in its own explanation', () => {
    for (const id of Object.keys(GLOSSARY)) {
      const html = markup(glossaryContent(id));
      expect(html).not.toContain(`data-term="${id}"`);
    }
  });

  it('explains every named number that has a term', () => {
    const ids = new Set(Object.keys(GLOSSARY));
    for (const t of terms(termify(NAMED.map((n) => n.name).join('、'))))
      expect(ids.has(t[0])).toBe(true);
    expect(markup(termify('グラハム数 g₆₄'))).toContain('data-term="graham"');
  });
});
