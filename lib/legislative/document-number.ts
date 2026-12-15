/** Public labels combine separate number/year fields without rewriting data. */
export function documentNumberForDisplay(value: string, year: number): string {
  const number = value.trim();
  return number.endsWith(`-${year}`) ? number : `${number}-${year}`;
}

/** Hide a repeated year in the editor without changing the archive identity. */
export function documentNumberForEditor(value: unknown, year: unknown): string {
  const original = String(value ?? "");
  const numericYear = Number(year);
  if (
    !Number.isInteger(numericYear) ||
    numericYear < 1000 ||
    numericYear > 9999 ||
    /[\u0000-\u001f\u007f]/.test(original)
  )
    return original;
  const number = original.trim();
  const suffix = `-${numericYear}`;
  if (!number.endsWith(suffix)) return number;
  const separate = number.slice(0, -suffix.length);
  // Another terminal year could be part of the official number. Leave it
  // intact rather than stripping a second year when deriving the PDF path.
  return separate && !/-[1-9][0-9]{3}$/.test(separate) ? separate : original;
}

/** An attachment/title edit must not rewrite an unchanged legacy reference. */
export function documentNumberForSave(
  value: unknown,
  year: unknown,
  original: Record<string, unknown>,
): string {
  const number = String(value ?? "").trim();
  return original.number != null &&
    Number(year) === Number(original.year) &&
    number === documentNumberForEditor(original.number, original.year).trim()
    ? String(original.number)
    : number;
}
