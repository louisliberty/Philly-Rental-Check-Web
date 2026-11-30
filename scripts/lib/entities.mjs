import { slugify } from "./address.mjs";

/**
 * Known managers are hubs only when a public field actually matches.
 * The matcher never adds buildings that lack the name in City records.
 */
export const BRANDS = [
  {
    slug: "pmc-property-group",
    name: "PMC Property Group",
    source:
      "Matched because the rental license legal name, business name, OPA owner, or license contact contains “PMC” or “PMC Property Group.”",
    note: "Buildings PMC manages under a different legal name, with no PMC string on the City license or OPA owner record, are not included. This is not a complete private client list.",
    match(field) {
      const value = String(field || "").toUpperCase();
      return value.includes("PMC PROPERTY GROUP") || /\bPMC\b/.test(value) || /\bP M C\b/.test(value);
    },
  },
  {
    slug: "ocf-realty",
    name: "OCF Realty",
    source:
      "Matched because the rental license legal name, business name, OPA owner, or license contact contains “OCF.”",
    note: "Many buildings managed by a brokerage never name the brokerage on the license. Only records that contain OCF are listed.",
    match(field) {
      return /\bOCF\b/.test(String(field || "").toUpperCase());
    },
  },
  {
    slug: "post-named-licensees",
    name: "POST-named licensees",
    source:
      "Matched because the license legal name, business name, or OPA owner starts with “POST ” (for example POST GOLDTEX LP). The exact words “Post Brothers” do not appear on these active rental licenses.",
    note: "This page is the set of active rental licenses whose public name starts with POST. It is not a verified corporate family tree, and it omits any Post-branded building filed under a different name.",
    match(field) {
      const value = String(field || "")
        .toUpperCase()
        .trim()
        .replace(/^[^A-Z0-9]+/, "");
      return /^POST\s+[A-Z0-9]/.test(value);
    },
  },
  {
    slug: "alterra-property-group",
    name: "Alterra Property Group",
    source:
      "Matched because the rental license legal name, business name, OPA owner, or license contact contains “Alterra.” On the current extract this string is in the license contact field.",
    note: "Only records that name Alterra are listed. Other buildings associated with the company in marketing, but not in these City fields, are not added.",
    match(field) {
      return /\bALTERRA\b/.test(String(field || "").toUpperCase());
    },
  },
];

const ORG_WORD =
  /\b(LLC|L\.L\.C|INC|CORP|CORPORATION|LP|L\.P|LLP|LTD|COMPANY|REALTY|PROPERTY|PROPERTIES|MANAGEMENT|GROUP|ASSOCIATES|PARTNERS|HOUSING|UNIVERSITY|TRUSTEES|HOLDINGS|INVESTORS|ENTERPRISES|DEVELOPMENT)\b/i;

const SUFFIX_WORDS =
  /\b(L L C|LLC|L P|LP|L L P|LLP|INC|INCORPORATED|CORPORATION|CORP|LTD|LIMITED|COMPANY|CO)\b/g;

export function looksLikeOrg(name) {
  const text = String(name || "").trim();
  if (text.length < 3 || text.length > 90) return false;
  return ORG_WORD.test(text);
}

export function groupKey(name) {
  let value = String(name || "").toUpperCase();
  value = value.replace(/&/g, " AND ");
  value = value.replace(/[^A-Z0-9\s]/g, " ");
  value = value.replace(SUFFIX_WORDS, " ");
  value = value.replace(/\s+/g, " ").trim();
  return value;
}

const SMALL_WORDS = new Set(["OF", "THE", "AND", "FOR", "TO", "AT", "IN", "ON", "BY"]);

export function smartCase(raw) {
  const words = String(raw || "").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  return words
    .map((word, index) => {
      const letters = word.replace(/[^A-Za-z0-9]/g, "");
      if (!letters) return word;
      if (SMALL_WORDS.has(letters) && index > 0) return letters.toLowerCase();
      const ordinal = /^(\d+)(ST|ND|RD|TH)$/i.exec(letters);
      if (ordinal && letters === word) return `${ordinal[1]}${ordinal[2].toLowerCase()}`;
      if (word === word.toUpperCase() && letters.length <= 4 && /^[A-Z0-9&.]+$/.test(word.replace(/[.,]$/, ""))) {
        return word.replace(/[.,]$/, "");
      }
      const lower = word.toLowerCase();
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(" ");
}

export function matchBrand(fields) {
  for (const brand of BRANDS) {
    for (const field of fields) {
      if (field && brand.match(field)) return brand;
    }
  }
  return null;
}

export function extractParenthetical(businessName) {
  const match = String(businessName || "").match(/\(([^)]+)\)\s*$/);
  if (!match) return null;
  let inner = match[1].trim();
  inner = inner.replace(/^(C\/O|ATTN)\s+/i, "").trim();
  const beforeColon = inner.split(":")[0].trim();
  if (looksLikeOrg(beforeColon)) return beforeColon.replace(/\s+(AGENT|AGT)$/i, "").trim();
  return null;
}

export function extractContactOrg(contact) {
  const text = String(contact || "").replace(/\s+/g, " ").trim();
  if (!text || text.length > 90) return null;
  if (!looksLikeOrg(text)) return null;
  return text;
}

/** Building nicknames in parentheses, such as "(GARDEN COURT APARTMENTS)". People are ignored. */
export function extractBuildingName(businessName) {
  const match = String(businessName || "").match(/\(([^)]+)\)\s*$/);
  if (!match) return null;
  if (/\b(AGT|AGENT|ATTN|ATTENTION)\b/i.test(match[1])) return null;
  const inner = match[1].trim();
  if (inner.length < 4 || inner.length > 70) return null;
  if (looksLikeOrg(inner)) return null;
  if (/\b(APARTMENT|APARTMENTS|TOWER|TOWERS|HOUSE|COURT|COMMONS|FLATS|LOFTS|RESIDENCES|HALL|PLAZA)\b/i.test(inner)) {
    return smartCase(inner);
  }
  return null;
}

/**
 * Manager shown on a building. Brand match wins. Otherwise a company-like
 * license contact or parenthetical agent. Plain person names are not managers.
 */
export function detectManager(license) {
  const fields = [license.legalname, license.business_name, license.opa_owner, license.ownercontact1name];
  const brand = matchBrand(fields);
  if (brand) {
    return { brand: true, slug: brand.slug, name: brand.name, key: brand.slug, source: brand.source, note: brand.note };
  }
  const contact = extractContactOrg(license.ownercontact1name);
  if (contact) {
    const key = groupKey(contact);
    if (key.length >= 3) {
      return {
        brand: false,
        slug: slugify(key),
        name: smartCase(contact),
        key,
        source: "Named in the license contact field as a company.",
        note: "",
      };
    }
  }
  const agent = extractParenthetical(license.business_name);
  if (agent) {
    const key = groupKey(agent);
    if (key.length >= 3) {
      return {
        brand: false,
        slug: slugify(key),
        name: smartCase(agent),
        key,
        source: "Named in parentheses on the license business name as an agent or company.",
        note: "",
      };
    }
  }
  return null;
}

export function detectLicensee(license) {
  if (String(license.legalentitytype || "").toLowerCase() !== "company") return null;
  const raw = String(license.legalname || "").trim();
  const key = groupKey(raw);
  if (key.length < 3) return null;
  return { key, name: smartCase(raw), slug: slugify(key) };
}

export function detectOwner(raw) {
  const text = String(raw || "").trim();
  const key = groupKey(text);
  if (key.length < 3) return null;
  return { key, name: smartCase(text), slug: slugify(key) };
}
