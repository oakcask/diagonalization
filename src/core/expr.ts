export type Expr =
  | { t: 'num'; v: string }
  | { t: 'id'; v: string }
  | { t: 'op'; v: string }
  | { t: 'text'; v: string }
  | { t: 'pow'; base: Expr; exp: Expr }
  | { t: 'sub'; base: Expr; sub: Expr }
  | { t: 'row'; items: Expr[] }
  | { t: 'term'; id: string; body: Expr };

export interface Formula {
  text: string;
  root: Expr;
}

export type Prose = string;
export type ProseSegment = string | Formula;

const SUPERSCRIPT: Record<string, string> = {
  '⁰': '0',
  '¹': '1',
  '²': '2',
  '³': '3',
  '⁴': '4',
  '⁵': '5',
  '⁶': '6',
  '⁷': '7',
  '⁸': '8',
  '⁹': '9',
  ⁿ: 'n',
  ⁱ: 'i',
  '⁺': '+',
  '⁻': '−',
};
const SUBSCRIPT: Record<string, string> = {
  '₀': '0',
  '₁': '1',
  '₂': '2',
  '₃': '3',
  '₄': '4',
  '₅': '5',
  '₆': '6',
  '₇': '7',
  '₈': '8',
  '₉': '9',
  '₊': '+',
  '₋': '−',
  ₙ: 'n',
};

const ARROW_RUN_TERMS: Record<number, string> = { 2: 'tetration', 3: 'pentation', 4: 'hexation' };
const SUBSCRIPTED_TERMS: [base: string, sub: RegExp, term: string][] = [
  ['f', /./, 'fgh'],
  ['g', /./, 'graham'],
  ['MM', /^127$/, 'mm127'],
];

const OPERATORS = new Set('+−-×·∘=≈↦…<>≤≥,/:!|∞');
const TOKEN =
  /(\s+)|(\d+(?:,\d{3})*(?:\.\d+)?(?:e[+-]?\d+)?)|([A-Za-z]+)|([α-ωΑ-Ω])|(↑+)|([⁰¹²³⁴⁵⁶⁷⁸⁹ⁿⁱ⁺⁻]+)|([₀₁₂₃₄₅₆₇₈₉₊₋ₙ]+)|([\^_(){}])|(.)/gsu;

type Token =
  | { k: 'num' | 'id' | 'arrows' | 'sup' | 'subs' | 'punct'; v: string }
  | { k: 'other'; v: string };

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  for (const m of text.matchAll(TOKEN)) {
    const [, space, num, word, greek, arrows, sup, subs, punct, other] = m;
    if (space) continue;
    if (num) tokens.push({ k: 'num', v: num });
    else if (word || greek) tokens.push({ k: 'id', v: word ?? greek });
    else if (arrows) tokens.push({ k: 'arrows', v: arrows });
    else if (sup) tokens.push({ k: 'sup', v: [...sup].map((c) => SUPERSCRIPT[c]).join('') });
    else if (subs) tokens.push({ k: 'subs', v: [...subs].map((c) => SUBSCRIPT[c]).join('') });
    else if (punct) tokens.push({ k: 'punct', v: punct });
    else if (other) {
      const last = tokens.at(-1);
      if (!OPERATORS.has(other) && last?.k === 'other' && !OPERATORS.has(last.v.at(-1) ?? ''))
        last.v += other;
      else tokens.push({ k: 'other', v: other });
    }
  }
  return tokens;
}

const CLOSER: Record<string, string> = { '(': ')', '{': '}' };

class Parser {
  private i = 0;
  constructor(private readonly tokens: Token[]) {}

  private peek(): Token | undefined {
    return this.tokens[this.i];
  }

  private isPunct(v: string): boolean {
    const t = this.peek();
    return t?.k === 'punct' && t.v === v;
  }

  parseAll(): Expr {
    const items: Expr[] = [];
    while (this.peek()) {
      if (this.isPunct(')') || this.isPunct('}')) {
        items.push({ t: 'op', v: this.tokens[this.i++].v });
        continue;
      }
      items.push(this.item());
    }
    return single(items);
  }

  private rowUntil(closer: string): Expr[] {
    const items: Expr[] = [];
    while (this.peek() && !this.isPunct(closer)) items.push(this.item());
    if (this.isPunct(closer)) this.i++;
    return items;
  }

  private item(): Expr {
    return this.scripts(this.atom());
  }

  private scripts(base: Expr): Expr {
    let e = base;
    for (;;) {
      const t = this.peek();
      if (t?.k === 'sup') {
        this.i++;
        e = pow(e, parse(t.v));
      } else if (t?.k === 'subs') {
        this.i++;
        e = sub(e, parse(t.v));
      } else if (t?.k === 'punct' && t.v === '^') {
        this.i++;
        e = pow(e, this.scripts(this.argument()));
      } else if (t?.k === 'punct' && t.v === '_') {
        this.i++;
        e = sub(e, this.argument());
      } else return e;
    }
  }

  private argument(): Expr {
    const t = this.peek();
    if (t?.k === 'punct' && (t.v === '(' || t.v === '{')) {
      this.i++;
      return single(this.rowUntil(CLOSER[t.v]));
    }
    return t ? this.atom() : { t: 'row', items: [] };
  }

  private atom(): Expr {
    const t = this.tokens[this.i++];
    if (t.k === 'num') return { t: 'num', v: t.v };
    if (t.k === 'id') return { t: 'id', v: t.v };
    if (t.k === 'arrows') return { t: 'op', v: t.v };
    if (t.k === 'sup' || t.k === 'subs') return parse(t.v);
    if (t.k === 'punct' && (t.v === '(' || t.v === '{')) {
      const closer = CLOSER[t.v];
      const inner = this.rowUntil(closer);
      return { t: 'row', items: [{ t: 'op', v: t.v }, ...inner, { t: 'op', v: closer }] };
    }
    if (t.k === 'other' && !OPERATORS.has(t.v)) return { t: 'text', v: t.v };
    return { t: 'op', v: t.v };
  }
}

function single(items: Expr[]): Expr {
  return items.length === 1 ? items[0] : { t: 'row', items };
}

function arrowRun(e: Expr): string | null {
  return e.t === 'op' && e.v.startsWith('↑') ? e.v : null;
}

function pow(base: Expr, exp: Expr): Expr {
  const e: Expr = { t: 'pow', base, exp };
  return arrowRun(base) ? { t: 'term', id: 'arrows', body: e } : e;
}

function sub(base: Expr, s: Expr): Expr {
  const e: Expr = { t: 'sub', base, sub: s };
  if (base.t !== 'id') return e;
  const subText = textOf(s);
  const rule = SUBSCRIPTED_TERMS.find(([b, re]) => b === base.v && re.test(subText));
  return rule ? { t: 'term', id: rule[2], body: e } : e;
}

function textOf(e: Expr): string {
  switch (e.t) {
    case 'pow':
      return textOf(e.base) + textOf(e.exp);
    case 'sub':
      return textOf(e.base) + textOf(e.sub);
    case 'row':
      return e.items.map(textOf).join('');
    case 'term':
      return textOf(e.body);
    default:
      return e.v;
  }
}

function linkArrowRuns(e: Expr): Expr {
  switch (e.t) {
    case 'op': {
      const id = arrowRun(e) && ARROW_RUN_TERMS[e.v.length];
      return id ? { t: 'term', id, body: e } : e;
    }
    case 'pow':
      return {
        ...e,
        base: arrowRun(e.base) ? e.base : linkArrowRuns(e.base),
        exp: linkArrowRuns(e.exp),
      };
    case 'sub':
      return { ...e, base: linkArrowRuns(e.base), sub: linkArrowRuns(e.sub) };
    case 'row':
      return { ...e, items: e.items.map(linkArrowRuns) };
    case 'term':
      return { ...e, body: linkArrowRuns(e.body) };
    default:
      return e;
  }
}

function parse(text: string): Expr {
  return new Parser(tokenize(text)).parseAll();
}

const cache = new Map<string, Formula>();
const CACHE_LIMIT = 512;

export function formula(text: string): Formula {
  const hit = cache.get(text);
  if (hit) return hit;
  const f: Formula = { text, root: linkArrowRuns(parse(text)) };
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value as string);
  cache.set(text, f);
  return f;
}

export function prose(text: Prose): ProseSegment[] {
  return text
    .split('$')
    .map((part, i) => (i % 2 === 1 ? formula(part) : part))
    .filter((part) => part !== '');
}

export function proseText(text: Prose): string {
  return text.replaceAll('$', '');
}

export function terms(e: Expr): string[] {
  switch (e.t) {
    case 'pow':
      return [...terms(e.base), ...terms(e.exp)];
    case 'sub':
      return [...terms(e.base), ...terms(e.sub)];
    case 'row':
      return e.items.flatMap(terms);
    case 'term':
      return [e.id, ...terms(e.body)];
    default:
      return [];
  }
}
