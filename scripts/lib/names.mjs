import { slugify } from "./address.mjs";
import { groupKey } from "./entities.mjs";

const ORG = /\b(LLC|L\.L\.C|INC|CORP|CORPORATION|LP|L\.P|LLP|LTD|LIMITED|COMPANY|CO|REALTY|PROPERTY|PROPERTIES|MANAGEMENT|GROUP|ASSOCIATES|PARTNERS|PARTNERSHIP|HOUSING|UNIVERSITY|UNIV|TRUST|TRUSTEES|HOLDINGS|INVESTORS|ENTERPRISES|DEVELOPMENT|AUTHORITY|ASSOCIATION|ASSOC|CHURCH|ARMY|FOUNDATION|SOCIETY|BOARD|BANK|HOSPITAL|SCHOOL|COLLEGE|DIOCESE|REDEVELOPMENT|JV)\b/i;

const SMALL = new Set(["of", "the", "and", "for", "to", "at", "in", "on", "by"]);
const ACRONYM = new Set(["LLC", "LP", "LLP", "INC", "PA", "PMC", "OCF", "II", "III", "JV"]);
const REPAIR = {
  propert: "Property",
  universit: "University",
  developmen: "Development",
  associat: "Associates",
  philadelph: "Philadelphia",
};

const PROPERTY_WORD = /\b(park|apartments|apartment|towers|tower|commons|flats|lofts|residences|plaza|court|house|manor|terrace|gardens)\b/i;
const NOT_A_BUILDING_NAME = /\b(owner|owners|holdings|realty|management|associates|partners|investors|group|llc|lp|inc)\b/i;

/** A license trade name that is a property name, such as "Henry on the Park" or "Alden Park Apartments". */
export function propertyTradeName(value) {
  let text = stripAgent(value).replace(/\([^)]*\)/g, " ");
  text = text.replace(/\b(L3C|L\.L\.C|LLC|L\.P|LP|LLP|INC|CORP|CORPORATION)\b/gi, " ").replace(/\s+/g, " ").trim();
  if (!text || text.split(" ").length < 2) return "";
  if (!PROPERTY_WORD.test(text) || NOT_A_BUILDING_NAME.test(text)) return "";
  return formatOrgName(text);
}

export function postHubLabel(legalNames, otherNames = []) {
  const others = (otherNames || []).map((name) => String(name || "").replace(/\s+/g, " ").trim()).filter(Boolean);
  if (others.some((name) => /\bpost brothers\b/i.test(name))) return "Post Brothers";
  const counts = new Map();
  for (const name of legalNames || []) {
    const text = String(name || "").replace(/\s+/g, " ").trim();
    if (!text || !/^POST\b/i.test(text)) continue;
    counts.set(text, (counts.get(text) || 0) + 1);
  }
  let best = "";
  let bestCount = 0;
  for (const [name, count] of counts) {
    if (count > bestCount) {
      best = name;
      bestCount = count;
    }
  }
  if (/\bpost brothers\b/i.test(best)) return "Post Brothers";
  if (!best) return "Licensees named POST";
  return `Licensees named ${formatOrgName(best).replace(/^Post\b/, "POST")}`;
}

export function isOrganization(value) {
  return ORG.test(String(value || ""));
}

export function stripAgent(value) {
  return String(value || "")
    .replace(/\s*\([^)]*\b(?:AGT|AGENT|ATTN|ATTENTION|C\/O)\b[^)]*\)/gi, "")
    .replace(/\s+AGT\s*:?\s*.*$/i, "")
    .replace(/\s*\((?:ATTN|ATTENTION|C\/O|AGENT)[^)]*\)/gi, "")
    .replace(/\s*\([^)]*$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const CUT_BEFORE = /^(ASSOCIATES|PARTNERS|PROPERTIES|PROPERTY|OWNER|CO|REALTY|HOLDINGS|DEVELOPMENT)$/;
const DIRECTION = { NORTH: "N", SOUTH: "S", EAST: "E", WEST: "W" };

function wordLetters(word) {
  return String(word || "").replace(/[^A-Za-z0-9]/g, "");
}

/** A city field cut the name off: a stem such as PROPERT, or a dangling L from LP/LLC. */
export function nameLooksCut(value) {
  const words = stripAgent(value).split(/\s+/).filter(Boolean);
  if (words.some((word) => REPAIR[wordLetters(word).toLowerCase()])) return true;
  if (words.length < 2) return false;
  const last = wordLetters(words.at(-1));
  const prev = wordLetters(words.at(-2)).toUpperCase();
  if (last.toUpperCase() === "LL" && CUT_BEFORE.test(prev)) return true;
  return last.length === 1 && CUT_BEFORE.test(prev);
}

function prepareOrgText(value) {
  return stripAgent(value)
    .replace(/\bL\s+L\s+C\b/gi, "LLC")
    .replace(/\bL\s+L\s+P\b/gi, "LLP")
    .replace(/\bL\s+P\b/gi, "LP")
    .replace(/\bI\s+N\s+C\b/gi, "INC");
}

export function formatOrgName(value) {
  let words = prepareOrgText(value).split(/\s+/).filter(Boolean);
  if (words.length > 1 && wordLetters(words.at(-1)).length === 1 && CUT_BEFORE.test(wordLetters(words.at(-2)).toUpperCase())) {
    words = words.slice(0, -1);
  }
  return words
    .map((word, index) => {
      const letters = word.replace(/[^A-Za-z0-9]/g, "");
      if (!letters) return word;
      if (letters.toUpperCase() === "UNIV") return "Univ.";
      if (letters.toUpperCase() === "LL" && CUT_BEFORE.test(wordLetters(words[index - 1] || "").toUpperCase())) return "LLC";
      if (REPAIR[letters.toLowerCase()]) return REPAIR[letters.toLowerCase()];
      if (ACRONYM.has(letters.toUpperCase())) return letters.toUpperCase();
      if (/[A-Za-z]/.test(letters) && /\d/.test(letters)) return letters.toUpperCase();
      if (SMALL.has(letters.toLowerCase()) && index > 0) return letters.toLowerCase();
      const ordinal = /^(\d+)(st|nd|rd|th)$/i.exec(letters);
      if (ordinal) return `${ordinal[1]}${ordinal[2].toLowerCase()}`;
      const lower = letters.toLowerCase();
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(" ");
}

function comparable(value) {
  return groupKey(stripAgent(value).replace(/^THE\s+/i, ""));
}

/** Comparison key that repairs cut stems and direction words before prefix matching. */
function looseKey(value) {
  const words = prepareOrgText(value)
    .replace(/^THE\s+/i, "")
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => {
      const letters = wordLetters(word);
      const repaired = REPAIR[letters.toLowerCase()];
      if (repaired) return repaired;
      if (letters.toUpperCase() === "LL") return "LLC";
      return DIRECTION[letters.toUpperCase()] || word;
    });
  if (words.length > 1 && wordLetters(words.at(-1)).length === 1) words.pop();
  return groupKey(words.join(" "));
}

/**
 * Prefer a complete city string when a 40-character OPA name is cut off mid-word.
 * A longer string wins only when it is not the truncated one.
 */
export function completeOrgName(candidates) {
  const names = [];
  for (const candidate of candidates) {
    const cleaned = stripAgent(candidate);
    if (cleaned) names.push(cleaned);
  }
  let best = "";
  for (const name of names) {
    if (!best) {
      best = name;
      continue;
    }
    const left = looseKey(best);
    const right = looseKey(name);
    const related = left && right && (left === right || left.startsWith(right) || right.startsWith(left));
    if (!related) continue;
    const cutBest = nameLooksCut(best);
    const cutName = nameLooksCut(name);
    if (cutBest !== cutName) {
      if (cutBest) best = name;
      continue;
    }
    if (name.length > best.length) best = name;
  }
  return best;
}

export function matchAlias(value, aliases) {
  const key = comparable(value);
  if (!key) return null;
  for (const alias of aliases || []) {
    for (const variant of alias.match || []) {
      const other = comparable(variant);
      if (!other) continue;
      const shorter = key.length <= other.length ? key : other;
      const related = key === other || (shorter.length >= 12 && (key.startsWith(other) || other.startsWith(key)));
      if (related) return alias;
    }
  }
  return null;
}

export function presentOrganization(value, aliases = []) {
  const cleaned = stripAgent(value);
  if (!cleaned) return null;
  const alias = matchAlias(cleaned, aliases);
  if (alias) {
    const natural = slugify(comparable(cleaned));
    return { name: alias.name, slug: alias.slug, key: alias.slug, naturalSlug: natural, isOrg: true, aliased: true };
  }
  if (!isOrganization(cleaned)) return null;
  const name = formatOrgName(cleaned);
  const key = comparable(name);
  if (!key) return null;
  const slug = slugify(key);
  return { name, slug, key, naturalSlug: slug, isOrg: true, aliased: false };
}
