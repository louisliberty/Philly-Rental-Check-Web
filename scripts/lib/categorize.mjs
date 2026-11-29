/** Plain-language groups for Philadelphia property-maintenance and fire codes. */
export const CATEGORIES = [
  "Heat & Hot Water",
  "Pests",
  "Fire Safety",
  "Structural",
  "Sanitation",
  "Other",
];

const OPEN_CASES = new Set(["IN VIOLATION", "IN VIOLATION - COURT", "UNDER INVESTIGATION"]);
const CLOSED_VIOLATION = new Set([
  "COMPLIED",
  "CLOSED",
  "CLOSEDCASE",
  "CMPLY",
  "RESOLVE",
  "COMPEXCP",
]);

/**
 * Map a City violation code + title to one category.
 * Titles come from the `violations` table (`violationcodetitle`).
 * Order matters: pests and heat are matched before the broader sanitation
 * and fire buckets so rodent harborage and water-heating codes are not lost.
 */
export function categorize(code, title) {
  const c = String(code || "").toUpperCase().trim();
  const t = String(title || "").toUpperCase().trim();
  const blob = `${c} ${t}`;

  if (
    /PEST|RODENT|INFEST|BED BUG|BEDBUG|EXTERMIN|VERMIN|ROACH|MOUSE|MICE|\bRATS?\b/.test(blob) ||
    /^PM-?310\b/.test(c) ||
    c.startsWith("PM15-309") ||
    c.startsWith("PM-309") ||
    c.startsWith("PM15-302.5")
  ) {
    return "Pests";
  }

  const heatCode =
    c.startsWith("PM15-602") ||
    c.startsWith("PM-602") ||
    c.startsWith("PM15-505.4") ||
    c.startsWith("PM-505.4");
  const heatTitle = /HOT WATER|WATER HEATING|HEATING RESIDENTIAL|NO HEAT|INADEQUATE HEAT/.test(t);
  if ((heatCode || heatTitle) && !c.startsWith("F-") && !c.startsWith("F ")) {
    return "Heat & Hot Water";
  }

  if (
    c.startsWith("F-") ||
    /^F\s/.test(c) ||
    /SMOKE ALARM|FIRE EXTINGUISH|SPRINKLER|SUPPRESSION|MEANS OF EGRESS|FIRE ESCAPE|FIRE SAFETY|FIRE DOOR|CARBON MONOXIDE/.test(
      t,
    ) ||
    c.startsWith("PM15-70") ||
    c.startsWith("PM15-702") ||
    c.startsWith("PM15-704")
  ) {
    return "Fire Safety";
  }

  if (
    c.startsWith("PM15-304") ||
    c.startsWith("PM15-305") ||
    c.startsWith("PM15-306") ||
    c.startsWith("PM15-108") ||
    c.startsWith("PM15-110") ||
    c.startsWith("PM-304") ||
    c.startsWith("PM-305") ||
    /UNSAFE STRUCTURE|EXTERIOR WALL|ROOF DEFICIENC|INTERIOR SURFACE|STAIRS, DECKS/.test(t)
  ) {
    return "Structural";
  }

  if (
    c.startsWith("PM15-302") ||
    c.startsWith("PM15-307") ||
    c.startsWith("PM15-308") ||
    c.startsWith("PM15-504") ||
    c.startsWith("PM15-505") ||
    c.startsWith("PM15-506") ||
    c.startsWith("PM15-507") ||
    /WEED|RUBBISH|GARBAGE|SANITATION|TRASH|SEWAGE|PLUMBING/.test(t)
  ) {
    return "Sanitation";
  }

  return "Other";
}

/**
 * Open or closed follows the violation status. A complied violation is never open.
 * Case status is used only when the violation status is blank.
 */
export function violationState(row) {
  const vs = String(row.violationstatus || row.violationStatus || "").toUpperCase().trim();
  const cs = String(row.casestatus || row.caseStatus || "").toUpperCase().trim();
  if (CLOSED_VIOLATION.has(vs) || vs === "CLOSED" || vs === "COMPLIED") return "closed";
  if (vs === "OPEN") return "open";
  if (!vs && (OPEN_CASES.has(cs) || cs === "OPEN")) return "open";
  if (!vs && cs === "CLOSED") return "closed";
  return "other";
}

export function includeViolation(row, lookbackIso) {
  if (violationState(row) === "open") return true;
  const dates = [
    row.violationdate,
    row.casecreateddate,
    row.mostrecentinvestigation,
    row.violationresolutiondate,
    row.casecompleteddate,
  ];
  return dates.some((d) => typeof d === "string" && d.slice(0, 10) >= lookbackIso);
}

export function trimViolations(list, max) {
  const open = [];
  const rest = [];
  for (const item of list) (item.state === "open" ? open : rest).push(item);
  const byDate = (a, b) => String(b.date || "").localeCompare(String(a.date || ""));
  open.sort(byDate);
  rest.sort(byDate);
  return open.concat(rest).slice(0, max);
}
