export { formatDate, formatNumber, dateOnly } from "../../scripts/lib/dates.mjs";

export function plural(count, singular, pluralLabel = `${singular}s`) {
  return `${Number(count) || 0} ${Number(count) === 1 ? singular : pluralLabel}`;
}

export function rateNumber(value) {
  if (value == null || Number.isNaN(Number(value))) return "n/a";
  const number = Number(value);
  return number >= 0.01 ? number.toFixed(2) : number.toFixed(3);
}

export function perUnitLabel(open, units) {
  if (!units) return "Violations per unit not calculated (units not listed)";
  const rate = open / units;
  const rounded = rate >= 0.01 ? rate.toFixed(2) : rate.toFixed(3);
  return `${rounded} open violations per licensed unit`;
}

/**
 * Tally prefills a hidden field when the query parameter name matches the field name.
 * Unknown parameters are ignored, so this is safe before the hidden fields exist.
 * https://tally.so/help/pre-populate-form-fields
 */
export function reviewFormHref(formUrl, fields = {}) {
  const raw = String(formUrl || "").trim();
  if (!raw) return raw;
  let url;
  try {
    url = new URL(raw);
  } catch {
    return raw;
  }
  for (const [key, value] of Object.entries(fields)) {
    const text = String(value || "").trim();
    if (text) url.searchParams.set(key, text);
  }
  return url.toString();
}

export function truncate(value, max) {
  const text = String(value || "");
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).trim()}…`;
}

export function buildingTitle(building) {
  const place = building.rangeAddress
    ? `${building.leadAddress} (${building.address})`
    : building.address;
  const tail = `${place}, Philadelphia, PA – Violations, License & Tenant Reviews`;
  return building.marketingName ? `${building.marketingName} – ${tail}` : tail;
}

export function buildingDescription(building) {
  return truncate(building.summary || `${building.address}, Philadelphia, PA.`, 155);
}
