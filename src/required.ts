// 型アサーションではなく、必須の値が存在することを実行時にも確認する。
export function requireValue<T>(value: T | null | undefined): T {
  if (value == null) throw new Error('Required value is missing');
  return value;
}
