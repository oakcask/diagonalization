// 値の内訳。上から順に足す・掛ける・頭打ちにすると値になる。値の計算と表示の両方がこれを使う。
export interface Term {
  label: string;
  op: 'base' | 'add' | 'mul' | 'cap';
  value: number;
  pct?: boolean; // 割合で見せる
  diff?: boolean; // 倍率を、増減した量と割合で見せる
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
