/** Base-10 arithmetic. Financial values never pass through Number. */
export type Decimal = { n: bigint; s: number };
export function dec(value: string): Decimal {
  if (typeof value !== "string" || !/^-?\d+(\.\d+)?$/.test(value))
    throw new Error("Use a plain decimal string, without commas or exponents");
  const digits = value.replace(/[-.]/g, "");
  const s = value.split(".")[1]?.length || 0;
  if (digits.length > 38 || s > 18)
    throw new Error("Maximum 38 digits and 18 decimal places");
  return { n: BigInt(value.replace(".", "")), s };
}
const pow = (n: number) => 10n ** BigInt(n);
export function add(a: Decimal, b: Decimal): Decimal {
  const s = Math.max(a.s, b.s);
  return { n: a.n * pow(s - a.s) + b.n * pow(s - b.s), s };
}
export const neg = (a: Decimal): Decimal => ({ n: -a.n, s: a.s });
export const sub = (a: Decimal, b: Decimal) => add(a, neg(b));
export const mul = (a: Decimal, b: Decimal): Decimal => ({
  n: a.n * b.n,
  s: a.s + b.s,
});
export const abs = (a: Decimal): Decimal => ({
  n: a.n < 0n ? -a.n : a.n,
  s: a.s,
});
export const eq = (a: Decimal, b: Decimal) => sub(a, b).n === 0n;
export const zero = (): Decimal => ({ n: 0n, s: 0 });
export function fmt(a: Decimal): string {
  const sign = a.n < 0n ? "-" : "";
  const digits = abs(a)
    .n.toString()
    .padStart(a.s + 1, "0");
  if (!a.s) return sign + digits;
  return sign + digits.slice(0, -a.s) + "." + digits.slice(-a.s);
}
export function round(
  a: Decimal,
  scale: number,
  mode: "HALF_EVEN" | "HALF_UP",
): Decimal {
  if (scale >= a.s) return { n: a.n * pow(scale - a.s), s: scale };
  const divisor = pow(a.s - scale),
    magnitude = abs(a).n;
  let q = magnitude / divisor;
  const r = magnitude % divisor;
  if (
    r * 2n > divisor ||
    (r * 2n === divisor && (mode === "HALF_UP" || q % 2n !== 0n))
  )
    q++;
  return { n: a.n < 0n ? -q : q, s: scale };
}
