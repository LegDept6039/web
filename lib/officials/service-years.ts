/** Descriptive service years are separate from a person's identity and links. */
export function normalizeOfficialServiceYears(value: unknown): string {
  if (value == null || value === "") return "";
  if (typeof value !== "string")
    throw new Error("Enter years served as 2012 or 2001–2002.");
  const trimmed = value.trim();
  if (!trimmed) return "";
  const match = /^([0-9]{4})(?:\s*[-–]\s*([0-9]{4}))?$/.exec(trimmed);
  if (!match) throw new Error("Enter years served as 2012 or 2001–2002.");
  if (match[2] && Number(match[2]) < Number(match[1]))
    throw new Error("Years served must end in or after the starting year.");
  return match[2] ? `${match[1]}–${match[2]}` : match[1];
}

export function hasOfficialServiceYearSuffix(name: string): boolean {
  return /\([0-9]{4}(?:\s*[-–]\s*[0-9]{4})?\)\s*$/.test(name);
}
