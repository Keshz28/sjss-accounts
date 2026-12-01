/** Accounting arithmetic uses BigInt minor units. Decimal input is never parsed as a float. */
export const MAX_MINOR = 999_999_999_999n;
export function minor(value: string, precision = 2, signed = false): bigint {
  if (!Number.isInteger(precision) || precision < 0 || precision > 4)
    throw new Error('Unsupported currency precision.');
  const pattern = signed ? /^-?\d+(?:\.\d+)?$/ : /^\d+(?:\.\d+)?$/;
  if (!pattern.test(value.trim()))
    throw new Error('Enter an amount using digits and a decimal point.');
  const negative = value.trim().startsWith('-');
  const [whole, fraction = ''] = value.trim().replace('-', '').split('.');
  if (fraction.length > precision) throw new Error(`Use at most ${precision} decimal places.`);
  const result =
    (BigInt(whole) * 10n ** BigInt(precision) + BigInt(fraction.padEnd(precision, '0') || '0')) *
    (negative ? -1n : 1n);
  if (result > MAX_MINOR || result < -MAX_MINOR)
    throw new Error('Amount exceeds the supported limit.');
  return result;
}
export function decimal(value: bigint | string, precision = 2) {
  const n = BigInt(value);
  const abs = n < 0n ? -n : n;
  const digits = abs.toString().padStart(precision + 1, '0');
  return `${n < 0n ? '-' : ''}${precision ? `${digits.slice(0, -precision)}.${digits.slice(-precision)}` : digits}`;
}
export function money(value: bigint | string, currency = 'MYR', precision = 2) {
  const [whole, fraction] = decimal(value, precision).split('.');
  return `${currency} ${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${fraction !== undefined ? '.' + fraction : ''}`;
}
export function sum(values: (string | bigint)[]) {
  return values.reduce<bigint>((a, b) => a + BigInt(b), 0n);
}
export function roundRatio(value: bigint, numerator: bigint, denominator: bigint) {
  if (value < 0n || numerator < 0n || denominator <= 0n)
    throw new Error('Invalid rounding inputs.');
  return (value * numerator + denominator / 2n) / denominator;
}
