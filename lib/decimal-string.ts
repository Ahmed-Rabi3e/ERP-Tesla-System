/**
 * Exact decimal handling on strings, for money that must never pass through
 * a JavaScript number. Client-safe (no server imports).
 */

/** Pads a validated plain decimal ("12.5") to a fixed scale ("12.50"). Never rounds. */
export function padDecimal(value: string, scale: number): string {
  const negative = value.startsWith("-");
  const unsigned = negative ? value.slice(1) : value;
  const [integer, fraction = ""] = unsigned.split(".");
  if (fraction.length > scale) {
    throw new Error(`Cannot pad ${value} to ${scale} places without rounding.`);
  }
  const normalizedInteger = integer.replace(/^0+(?=\d)/, "");
  const body = scale > 0 ? `${normalizedInteger}.${fraction.padEnd(scale, "0")}` : normalizedInteger;
  return negative && /[1-9]/.test(body) ? `-${body}` : body;
}

/** "1234567.5" -> "1,234,567.50"; keeps the sign. String-only, no rounding. */
export function formatDecimal(value: string, scale: number): string {
  const padded = padDecimal(value, scale);
  const negative = padded.startsWith("-");
  const [integer, fraction] = (negative ? padded.slice(1) : padded).split(".");
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${negative ? "-" : ""}${grouped}${fraction !== undefined ? `.${fraction}` : ""}`;
}

/** Sign of a plain decimal string: -1, 0 or 1. */
export function decimalSign(value: string): -1 | 0 | 1 {
  if (!/[1-9]/.test(value)) return 0;
  return value.trim().startsWith("-") ? -1 : 1;
}
