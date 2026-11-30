const DIRECTIONS = new Set(["N", "S", "E", "W", "NE", "NW", "SE", "SW"]);

const SUFFIX_LABEL = {
  ST: "St",
  STREET: "St",
  AVE: "Ave",
  AVENUE: "Ave",
  BLVD: "Blvd",
  BOULEVARD: "Blvd",
  RD: "Rd",
  ROAD: "Rd",
  DR: "Dr",
  DRIVE: "Dr",
  LN: "Ln",
  LANE: "Ln",
  PL: "Pl",
  PLACE: "Pl",
  CT: "Ct",
  COURT: "Ct",
  TER: "Ter",
  TERR: "Ter",
  TERRACE: "Ter",
  WAY: "Way",
  PKWY: "Pkwy",
  PARKWAY: "Pkwy",
  HWY: "Hwy",
  SQ: "Sq",
  PLZ: "Plz",
  ROW: "Row",
  WALK: "Walk",
  ALY: "Aly",
};

const SUFFIX_ABBR = {
  STREET: "ST",
  AVENUE: "AVE",
  BOULEVARD: "BLVD",
  ROAD: "RD",
  DRIVE: "DR",
  LANE: "LN",
  PLACE: "PL",
  COURT: "CT",
  TERRACE: "TER",
  TERR: "TER",
  PARKWAY: "PKWY",
};

export function addressTokens(raw) {
  return String(raw || "")
    .toUpperCase()
    .replace(/[.,#]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
}

/** Stable grouping key: uppercase, suffixes abbreviated, punctuation removed. */
export function normalizeAddressKey(raw) {
  const parts = addressTokens(raw);
  if (!parts.length) return "";
  const last = parts[parts.length - 1];
  if (SUFFIX_ABBR[last]) parts[parts.length - 1] = SUFFIX_ABBR[last];
  return parts.join(" ");
}

export function formatToken(p) {
  if (DIRECTIONS.has(p)) return p;
  if (SUFFIX_LABEL[p]) return SUFFIX_LABEL[p];
  const ordinal = /^(\d+)(ST|ND|RD|TH)$/.exec(p);
  if (ordinal) return `${ordinal[1]}${ordinal[2].toLowerCase()}`;
  if (/^\d/.test(p)) return p;
  return p.charAt(0) + p.slice(1).toLowerCase();
}

export function formatAddress(raw) {
  const key = normalizeAddressKey(raw);
  if (!key) return "";
  return key.split(" ").map(formatToken).join(" ");
}

export function slugify(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

/** First house number plus the street, for a range such as 1500-14 Locust St → 1500 Locust St. */
export function addressLead(address) {
  const parts = String(address || "").split(" ").filter(Boolean);
  const range = /^(\d+)-\d+$/.exec(parts[0] || "");
  if (!range) return { lead: String(address || ""), range: "" };
  return { lead: [range[1], ...parts.slice(1)].join(" "), range: String(address || "") };
}

export function houseNumber(address) {
  const match = String(address || "").match(/^(\d+)/);
  return match ? Number(match[1]) : null;
}

export function slugifyAddress(raw) {
  return slugify(normalizeAddressKey(raw));
}

/**
 * House numbers on the same side of the street for a printed range.
 * 1500-14 Locust St → 1500, 1502, … 1514. A short end (14) is expanded to 1514.
 */
export function sameSideNumbers(raw) {
  const parts = normalizeAddressKey(raw).split(" ").filter(Boolean);
  const match = /^(\d+)-(\d+)$/.exec(parts[0] || "");
  if (!match) return [];
  const startText = match[1];
  let endText = match[2];
  if (endText.length < startText.length) endText = startText.slice(0, startText.length - endText.length) + endText;
  const start = Number(startText);
  const end = Number(endText);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start || end - start > 400) return [];
  const step = start % 2 === end % 2 ? 2 : 1;
  const numbers = [];
  for (let number = start; number <= end; number += step) numbers.push(String(number));
  return numbers;
}

export function streetFromAddress(raw) {
  const parts = normalizeAddressKey(raw).split(" ").filter(Boolean);
  let index = 0;
  if (parts[0] && /^\d/.test(parts[0])) index = 1;
  const rest = parts.slice(index);
  if (!rest.length) return { key: "", name: "", slug: "" };
  const key = rest.join(" ");
  return { key, name: key.split(" ").map(formatToken).join(" "), slug: slugify(key) };
}

export function zip5(value) {
  const match = String(value || "").match(/\d{5}/);
  return match ? match[0] : "";
}

export function uniqueSlug(base, used, extra = "") {
  let slug = base || "building";
  if (extra && used.has(slug)) slug = `${base}-${extra}`;
  if (!used.has(slug)) {
    used.add(slug);
    return slug;
  }
  let i = 2;
  while (used.has(`${slug}-${i}`)) i += 1;
  const next = `${slug}-${i}`;
  used.add(next);
  return next;
}

/**
 * Unit-level licenses (every record is 1 unit) are summed.
 * A building license plus stray unit rows uses the max so units are not double-counted.
 */
export function mergedUnits(licenses) {
  const nums = licenses.map((license) => Number(license.numberofunits) || 0);
  if (!nums.length) return 0;
  if (nums.every((n) => n <= 1)) return nums.reduce((sum, n) => sum + n, 0);
  return Math.max(...nums);
}

const RESIDENTIAL = new Set([
  "Residential Dwellings",
  "Rooming House / Boarding House",
  "Dormitories",
  "Other",
]);

/** Pure Hotel or Assisted Living licenses are not rental-housing pages. */
export function isResidentialCategory(category) {
  const text = String(category || "").trim();
  if (!text) return true;
  const parts = text.split("|").map((part) => part.trim()).filter(Boolean);
  if (!parts.length) return true;
  return parts.some((part) => RESIDENTIAL.has(part));
}

export function isOwnerOccupiedSingleFamily(licenses) {
  if (!licenses.length) return false;
  const units = mergedUnits(licenses);
  return units <= 1 && licenses.every((license) => license.owneroccupied === "Yes");
}
