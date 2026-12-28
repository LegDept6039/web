const months = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

function validDate(value: string): boolean {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !value.startsWith("0000") &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  );
}

/** Accept named months and unambiguous ISO pastes; never guess a slash-date order. */
export function parseDateInput(text: string): string {
  const value = text.trim();
  if (validDate(value)) return value;
  const match = /^([a-z]+)\s+(\d{1,2}),?\s+(\d{4})$/i.exec(value);
  if (!match) return "";
  const month = months.findIndex(
    (name) =>
      name.toLowerCase() === match[1].toLowerCase() ||
      name.slice(0, 3).toLowerCase() === match[1].toLowerCase(),
  );
  if (month === -1) return "";
  const iso = `${match[3]}-${String(month + 1).padStart(2, "0")}-${match[2].padStart(2, "0")}`;
  return validDate(iso) ? iso : "";
}

/** Date-only formatting without timezone conversion or browser locale defaults. */
export function formatDateInput(value: string): string {
  if (!validDate(value)) return "";
  const [year, month, day] = value.split("-");
  return `${months[Number(month) - 1]} ${Number(day)}, ${year}`;
}

export function dateInputError(
  text: string,
  min?: string,
  max?: string,
): string {
  if (!text) return "";
  const value = parseDateInput(text);
  if (!value)
    return "Enter a real date using Month day, year (for example December 28, 2026).";
  if (min && value < min) return `Enter ${formatDateInput(min)} or later.`;
  if (max && value > max) return `Enter ${formatDateInput(max)} or earlier.`;
  return "";
}
