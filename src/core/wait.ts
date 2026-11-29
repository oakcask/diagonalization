// 待ち時間の表記。年で数えきれなくなったら、自然界の長い時間を単位にする
import { type Big, cmp, fmt, gte, isPlain, log10, mulNum, norm, num, pow10 } from './big';

const YEAR = 365.25 * 86400;

// 単位（年、短い順）。半減期と寿命は概数。出典は docs/wait-time-units.md
const UNITS: { name: string; years: Big }[] = [
  { name: '¹⁴Cの半減期', years: num(5730) },
  { name: '²³⁹Puの半減期', years: num(24110) },
  { name: '銀河年', years: num(2.25e8) }, // 太陽系が銀河を1周する時間
  { name: '²³⁸Uの半減期', years: num(4.468e9) },
  { name: '太陽寿命', years: num(1e10) },
  { name: '赤色矮星寿命', years: num(1e13) },
  { name: '²⁰⁹Biの半減期', years: num(2.01e19) },
  { name: '¹²⁸Teの半減期', years: num(2.2e24) },
  { name: '陽子寿命', years: num(2.4e34) }, // 実験による下限
  { name: '宇宙寿命', years: num(1e100) }, // 熱的死
];

// ここから先は割り算しても値がほとんど変わらないので、倍率を付けない
const RECURRENCE = pow10(pow10(num(120)));

export interface Wait {
  text: string;
  years?: string; // 年以外の単位で表したときの年数
}

const count = (x: number) => String(Number(Math.max(1, x).toFixed(2)));

export function fmtWait(sec: Big): Wait {
  if (isPlain(sec)) {
    // 丸めると次の単位に届く値（60 分など）は、次の単位で表す
    const s = Math.max(1, Math.ceil(sec.h));
    if (s < 60) return { text: `約 ${s} 秒` };
    const m = Math.max(1, Math.round(sec.h / 60));
    if (m < 60) return { text: `約 ${m} 分` };
    const h = count(sec.h / 3600);
    if (Number(h) < 24) return { text: `約 ${h} 時間` };
    const d = Math.max(1, Math.round(sec.h / 86400));
    if (d < 365) return { text: `約 ${d} 日` };
  }
  let y = mulNum(sec, 1 / YEAR);
  if (cmp(y, num(1)) < 0) y = num(1);
  const years = `約 ${fmt(y)} 年`;
  if (gte(y, RECURRENCE)) return { text: 'ポアンカレ回帰時間より長い', years };
  let unit: (typeof UNITS)[number] | undefined;
  for (const u of UNITS) if (gte(y, u.years)) unit = u;
  if (!unit) return { text: years };
  const ly = log10(y);
  const ratio = isPlain(ly) ? norm(0, 1, ly.h - log10(unit.years).h) : y;
  return { text: `${unit.name} ×${fmt(ratio)}`, years };
}
