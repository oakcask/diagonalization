import { cloneElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import { MathFormula, proseNodes } from './math';

interface Entry {
  name: string;
  body: string;
}

const ILLION = '英語の短い尺度（$n$ 番目の -illion を $10^(3n+3)$ とする）で';

export const GLOSSARY: Record<string, Entry> = {
  tower: {
    name: '指数の塔',
    body: '$10^10^…^10$ のように 10 を積み重ねた累乗。上から（右から）順に計算する。積んだ 10 の個数を高さ（段数）といい、高さ $h$ の塔を $10↑↑h$ と書く。たとえば $10↑↑3 = 10^10^10$。高さが整数でないときは、$0 < h ≤ 1$ で $10↑↑h = 10^h$ とし、1 段ごとに $x ↦ 10^x$ を重ねて伸ばす。',
  },
  tetration: {
    name: 'テトレーション（↑↑）',
    body: '累乗のくり返し。$a↑↑b = a^a^…^a$（$a$ が $b$ 個、右から計算）で、$10↑↑h$ は高さ $h$ の指数の塔。瓶の増え方の「テトレーション」級は、1 回ごとに $10↑↑↑$ の高さを一定量ずつ伸ばす（1 なら $x ↦ 10↑↑x$）。',
  },
  pentation: {
    name: 'ペンテーション（↑↑↑）',
    body: 'テトレーションのくり返し。$a↑↑↑b = a↑↑(a↑↑(…↑↑a))$（$a$ が $b$ 個）。$10↑↑↑h$ の $h$ を高さという。瓶の増え方の「ペンテーション」級は、1 回ごとに $10↑↑↑↑$ の高さを一定量ずつ伸ばす（1 なら $x ↦ 10↑↑↑x$）。',
  },
  hexation: {
    name: 'ヘキセーション（↑↑↑↑）',
    body: 'ペンテーションのくり返し。$a↑↑↑↑b = a↑↑↑(a↑↑↑(…↑↑↑a))$（$a$ が $b$ 個）。グラハム数の第 1 段 $g₁ = 3↑↑↑↑3$ はこの形。',
  },
  arrows: {
    name: 'クヌースの矢印表記',
    body: '$a↑b = a^b$。矢印 $k$ 本の $a↑^k b$ は、矢印 $k−1$ 本の演算を $b$ 回くり返したもの：$a↑^k b = a↑^(k−1)(a↑^k (b−1))$、$a↑^k 1 = a$。↑↑ はテトレーション、↑↑↑ はペンテーション。このゲームの $10↑^k h$ は、矢印 $k$ 本の演算で 10 を高さ $h$ だけ重ねた値（$h$ は整数でなくてもよい）。「n本矢印」の増え方は、1 回ごとに矢印 $n+1$ 本の高さを一定量ずつ伸ばす（1 なら $x ↦ 10↑^n x$）。',
  },
  nest: {
    name: '矢印の入れ子',
    body: '$A(x) = 10↑^x 10$（矢印が $x$ 本）とおいて、$A$ を重ねた $A(A(…A(x)…))$ の重ねた数。$10↑^(…)10 ×n重$ は $A$ を $n$ 回重ねた値。グラハム数は $g_(n+1) = 3↑^(g_n)3$ なので、1 段進むごとに入れ子が 1 つ深くなる。',
  },
  diagArrow: {
    name: '矢印の対角化',
    body: '瓶の増え方の級。1 回ごとに矢印の入れ子を一定量ずつ深くする。矢印の本数に、それまでに作った数そのものを使うことのくり返しで、急成長階層の $f_ω$ にあたる。',
  },
  diag: {
    name: '対角化',
    body: '関数の列 $f₀, f₁, f₂, …$ から、$n$ 番目の関数に $n$ を入れた $f_n(n)$ を作ること。列のどの関数よりも速く増える関数が得られる。このゲームでは、値から読み取った数（桁数やカウント）を、その値自身の増え方の強さとして使い返すことを指す。',
  },
  fgh: {
    name: '急成長階層',
    body: '$f₀(n) = n + 1$、$f_(α+1)(n) = f_α$ を $n$ 回くり返して $n$ に適用した値、$f_ω(n) = f_n(n)$（対角化）。$f₁(n) = 2n$、$f₂(n) = n·2ⁿ$ で、$f₃$ はおよそ指数の塔、$f_k$ はおよそ矢印 $k−1$ 本、$f_ω$ はおよそ矢印 $n$ 本の速さで増える。$f_(ω+1)(64)$ はグラハム数より大きい。物質のバッジは値の大きさから見た目安で、普通の数 $f₁$、$10^x$ $f₂$、高さ 4.5 未満の塔 $f₂∘f₂$、それより高い塔 $f₃$、$10↑↑↑$ $f₄$、$10↑^k$ $f_(k+1)$、矢印の入れ子 1 重 $f_ω$、2 重以上 $f_(ω+1)$。',
  },
  graham: {
    name: 'グラハム数',
    body: '$g₁ = 3↑↑↑↑3$、$g_(n+1) = 3↑^(g_n)3$（矢印が $g_n$ 本）と定めたときの $g₆₄$。ラムゼー理論の問題の上界として知られる。このゲームでは $g₁ ≈ 10↑↑↑↑2.4$ とし、$g₂$ から先を矢印の入れ子 1 段ずつで近似する。第 7 世代のクリア条件。',
  },
  googol: { name: 'グーゴル', body: '$10¹⁰⁰$。1 の後に 0 が 100 個並ぶ数。' },
  googolplex: {
    name: 'グーゴルプレックス',
    body: '$10^グーゴル = 10^10^100$。十進で書くと 0 がグーゴル個並ぶ。',
  },
  googolplexplex: {
    name: 'グーゴルプレックスプレックス',
    body: '$10^グーゴルプレックス = 10^10^10^100$。',
  },
  centillion: {
    name: 'センティリオン',
    body: `$10³⁰³$。${ILLION} $n = 100$。長い尺度では $10⁶⁰⁰$。`,
  },
  millillion: { name: 'ミリリオン', body: `$10³⁰⁰³$。${ILLION} $n = 1000$。` },
  micrillion: { name: 'マイクリリオン', body: `$10³⁰⁰⁰⁰⁰³$。${ILLION} $n = 10⁶$。` },
  fukasetsu: {
    name: '不可説不可説転',
    body: '華厳経（阿僧祇品）に出てくる数の単位。倶胝（$10⁷$）から始めて、前の単位の 2 乗を次の単位とする操作をくり返した 123 番目の単位で、$10^(7×2¹²²) ≈ 10^(3.7×10³⁷)$。仏典に現れる数としては最大級。',
  },
  mersenne: {
    name: '最大の既知素数',
    body: '$2¹³⁶²⁷⁹⁸⁴¹ − 1$。2024 年 10 月に GIMPS（分散計算プロジェクト）が見つけた 52 番目のメルセンヌ素数で、十進で 41,024,320 桁。$2ⁿ − 1$ の形の数は素数判定が速いので、最大の既知素数はたいていこの形。',
  },
  mm127: {
    name: 'MM₁₂₇',
    body: '二重メルセンヌ数 $2^M₁₂₇ − 1$。$M₁₂₇ = 2¹²⁷ − 1$ はリュカが 1876 年に手計算で素数と示した数。$MM₁₂₇$ が素数かどうかは分かっておらず、大きさは $10^(5.1×10³⁷)$ ほどで不可説不可説転より少し大きい。',
  },
  muryo: { name: '無量大数', body: '$10⁶⁸$。日本の命数法で最大の単位（万進）。' },
  skewes: {
    name: 'スキューズ数',
    body: '素数の個数 $π(x)$ が対数積分 $li(x)$ を初めて上回る $x$ の上界として、リーマン予想のもとでスキューズが示した数。$e^e^e^79 ≈ 10^10^10^34$。',
  },
  skewes2: {
    name: '第二スキューズ数',
    body: 'リーマン予想を仮定せずに、$π(x)$ が $li(x)$ を上回る $x$ の上界としてスキューズが示した数。$≈ 10^10^10^964$。',
  },
  tree3: {
    name: 'TREE(3)',
    body: 'クラスカルの木定理に由来する数。3 色のラベルを付けた木の列で、i 番目の木の頂点が i 個以下、どの木も後の木に（ラベルと枝分かれを保って）埋め込まれない、という列の最大の長さ。グラハム数とは比べものにならないほど大きく、このゲームでは届かない目印。',
  },
  power: {
    name: '累乗',
    body: '$x ↦ x^c$。値の桁数が $c$ 倍になる。瓶の増え方の「累乗」級は、1 回ごとに値を一定の指数で累乗する（桁数の桁数が一定量ずつ伸びる）。',
  },
  exp: {
    name: '指数',
    body: '$x ↦ 10^x$。瓶の増え方の「指数」級は、1 回ごとに指数の塔を一定の段数ずつ高くする（1 段なら $x ↦ 10^x$）。',
  },
  doubleExp: { name: '二重指数', body: '$10^10^x$ の形。指数の上にさらに指数が乗る。' },
  sci: {
    name: '指数表記',
    body: '$1.23e45$ は $1.23 × 10⁴⁵$。e の後ろは 10 の指数（およその桁数）。',
  },
  digits: {
    name: '桁数',
    body: 'このゲームの桁数は $log₁₀ x$（小数を含む）。桁数の桁数は $log₁₀ log₁₀ x$ で、その先も同じように $log₁₀$ を重ねる。',
  },
};

const PATTERNS: [string, string | null][] = [
  ['対角化超越炉', null],
  ['矢印の入れ子', 'nest'],
  ['矢印の対角化', 'diagArrow'],
  ['対角化', 'diag'],
  ['\\d+本矢印', 'arrows'],
  ['矢印', 'arrows'],
  ['↑↑↑↑', 'hexation'],
  ['↑↑↑', 'pentation'],
  ['↑↑', 'tetration'],
  ['↑\\^', 'arrows'],
  ['↑[⁰¹²³⁴⁵⁶⁷⁸⁹]+', 'arrows'],
  ['ヘキセーション', 'hexation'],
  ['ペンテーション', 'pentation'],
  ['テトレーション', 'tetration'],
  ['指数の塔', 'tower'],
  ['塔', 'tower'],
  ['急成長階層', 'fgh'],
  ['グラハム数', 'graham'],
  ['(?<![A-Za-z])g[₀-₉]+', 'graham'],
  ['グーゴルプレックスプレックス', 'googolplexplex'],
  ['グーゴルプレックス', 'googolplex'],
  ['グーゴル', 'googol'],
  ['センティリオン', 'centillion'],
  ['ミリリオン', 'millillion'],
  ['マイクリリオン', 'micrillion'],
  ['不可説不可説転', 'fukasetsu'],
  ['最大の既知素数', 'mersenne'],
  ['MM₁₂₇', 'mm127'],
  ['無量大数', 'muryo'],
  ['第二スキューズ数', 'skewes2'],
  ['スキューズ数', 'skewes'],
  ['TREE\\(3\\)', 'tree3'],
  ['累乗', 'power'],
  ['二重指数', 'doubleExp'],
  ['指数表記', 'sci'],
  ['指数関数', null],
  ['指数', 'exp'],
  ['桁数', 'digits'],
];

const RE = new RegExp(PATTERNS.map(([p]) => `(${p})`).join('|'), 'g');

export function termify(content: ReactNode, except?: string): ReactNode {
  if (Array.isArray(content))
    return content.map((node, i) => {
      const child = termify(node, except);
      return isValidElement(child) ? cloneElement(child, { key: child.key ?? i }) : child;
    });
  if (isValidElement(content) && content.type === MathFormula)
    return except
      ? cloneElement(content as ReactElement<{ except?: string }>, { except })
      : content;
  if (
    isValidElement<{
      children?: ReactNode;
      'data-term'?: string;
      'data-glossary'?: string;
      'data-verbatim'?: string;
    }>(content)
  ) {
    if (content.props['data-term'] || content.props['data-verbatim'] !== undefined) return content;
    return cloneElement(
      content,
      undefined,
      termify(content.props.children, content.props['data-glossary'] ?? except),
    );
  }
  if (typeof content !== 'string') return content;
  const parts: ReactNode[] = [];
  let end = 0;
  for (const match of content.matchAll(RE)) {
    if (match.index > end) parts.push(content.slice(end, match.index));
    const id = PATTERNS[match.slice(1).findIndex((g) => g !== undefined)]?.[1];
    parts.push(
      id && id !== except ? (
        <span key={match.index} className="term" data-term={id}>
          {match[0]}
        </span>
      ) : (
        match[0]
      ),
    );
    end = match.index + match[0].length;
  }
  parts.push(content.slice(end));
  return parts;
}

export function glossaryContent(id: string): ReactNode {
  const e = GLOSSARY[id];
  if (!e) return null;
  return (
    <div style={{ display: 'contents' }} data-glossary={id}>
      <div className="tn">{e.name}</div>
      <div className="td gl">{termify(proseNodes(e.body), id)}</div>
    </div>
  );
}
