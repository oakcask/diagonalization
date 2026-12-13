import type { DetailedHTMLProps, HTMLAttributes, ReactNode } from 'react';
import { type Big, fmtFormula, strengthFormula } from './core/big';
import { type Expr, type Formula, formula, type ProseSegment, prose } from './core/expr';

type MathMLProps = DetailedHTMLProps<HTMLAttributes<MathMLElement>, MathMLElement> & {
  display?: 'block' | 'inline';
  lspace?: string;
  rspace?: string;
  stretchy?: 'true' | 'false';
};

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      math: MathMLProps;
      mrow: MathMLProps;
      msup: MathMLProps;
      msub: MathMLProps;
      mi: MathMLProps;
      mn: MathMLProps;
      mo: MathMLProps;
      mtext: MathMLProps;
    }
  }
}

const TIGHT_OPERATORS = /^(?:↑+|[(){}])$/;

function render(e: Expr, except: string | undefined, key?: number): ReactNode {
  switch (e.t) {
    case 'num':
      return <mn key={key}>{e.v}</mn>;
    case 'id':
      return <mi key={key}>{e.v}</mi>;
    case 'text':
      return <mtext key={key}>{e.v}</mtext>;
    case 'op':
      return TIGHT_OPERATORS.test(e.v) ? (
        <mo key={key} lspace="0" rspace="0" stretchy="false">
          {e.v}
        </mo>
      ) : (
        <mo key={key}>{e.v}</mo>
      );
    case 'pow':
      return (
        <msup key={key}>
          {render(e.base, except)}
          {render(e.exp, except)}
        </msup>
      );
    case 'sub':
      return (
        <msub key={key}>
          {render(e.base, except)}
          {render(e.sub, except)}
        </msub>
      );
    case 'row':
      return <mrow key={key}>{e.items.map((item, i) => render(item, except, i))}</mrow>;
    case 'term':
      return (
        <mrow key={key} {...(e.id === except ? {} : { className: 'term', 'data-term': e.id })}>
          {render(e.body, except)}
        </mrow>
      );
  }
}

export function MathFormula({ formula: f, except }: { formula: Formula; except?: string }) {
  const items = f.root.t === 'row' ? f.root.items : [f.root];
  return <math data-text={f.text}>{items.map((item, i) => render(item, except, i))}</math>;
}

export const math = (text: string): ReactNode => <MathFormula formula={formula(text)} />;

export function proseNodes(text: string): ReactNode[] {
  let offset = 0;
  return prose(text).map((segment: ProseSegment) => {
    const at = offset;
    offset += (typeof segment === 'string' ? segment : segment.text).length + 1;
    return typeof segment === 'string' ? (
      segment
    ) : (
      <MathFormula key={`math@${at}`} formula={segment} />
    );
  });
}

export const fmtMath = (a: Big): ReactNode => <MathFormula formula={fmtFormula(a)} />;
export const strengthMath = (a: Big): ReactNode => <MathFormula formula={strengthFormula(a)} />;
