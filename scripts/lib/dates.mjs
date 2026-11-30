const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function dateOnly(value) {
  if (!value) return "";
  const day = String(value).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : "";
}

export function formatDate(value) {
  const day = dateOnly(value);
  if (!day) return "Not listed";
  const [, year, month, date] = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  return `${MONTHS[Number(month) - 1]} ${Number(date)}, ${year}`;
}

export function lookbackStart(years, now = new Date()) {
  const copy = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  copy.setUTCFullYear(copy.getUTCFullYear() - years);
  return copy.toISOString().slice(0, 10);
}

export function formatNumber(value) {
  return new Intl.NumberFormat("en-US").format(Number(value) || 0);
}
