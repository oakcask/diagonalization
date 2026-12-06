export interface Term {
  label: string;
  op: 'base' | 'add' | 'mul' | 'cap';
  value: number;
  pct?: boolean;
  diff?: boolean;
}

export function evalTerms(terms: Term[]): number {
  let x = 0;
  for (const t of terms) {
    if (t.op === 'mul') x *= t.value;
    else if (t.op === 'cap') x = Math.min(x, t.value);
    else x += t.value;
  }
  return x;
}
