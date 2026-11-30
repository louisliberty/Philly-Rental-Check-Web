import { formatDate, formatNumber } from "./dates.mjs";

const PHRASE = {
  "Fire Safety": "fire-safety",
  Structural: "structural",
  Pests: "pest",
  "Heat & Hot Water": "heat and hot water",
  Sanitation: "sanitation",
  Other: "other",
};

function includingClause(building) {
  const cats = Object.entries(building.vByCat || {})
    .filter(([, counts]) => counts.open > 0)
    .sort((a, b) => b[1].open - a[1].open)
    .slice(0, 2);
  if (!cats.length) return "";
  const parts = cats.map(([name, counts]) => `${formatNumber(counts.open)} ${PHRASE[name] || name.toLowerCase()}`);
  return `, including ${parts.join(" and ")} violation${cats.reduce((sum, [, counts]) => sum + counts.open, 0) === 1 ? "" : "s"}`;
}

function activeExpiry(building) {
  const dates = (building.licenses || [])
    .filter((license) => String(license.status || "").toLowerCase() === "active" && license.expires)
    .map((license) => license.expires)
    .sort();
  return dates.at(-1) || "";
}

export function buildingSummary(building, asOf) {
  const when = formatDate(asOf);
  const place = building.leadAddress || building.address;
  const open = Number(building.vOpen || 0);
  const first =
    open === 0
      ? `As of ${when}, City of Philadelphia records show no open L&I violations at ${place}.`
      : `As of ${when}, City of Philadelphia records show ${formatNumber(open)} open L&I violation${open === 1 ? "" : "s"} at ${place}${includingClause(building)}.`;
  let second;
  if (building.condoIndividuals) {
    const count = building.individualOwners || building.licenseCount || 0;
    second = `The building is a condo. ${formatNumber(count)} units are licensed by individual owners.`;
  } else if (building.activeLicense === false) {
    second = building.lastLicenseExpires
      ? `The City shows no active rental license for ${formatNumber(building.units)} units; the last one expired ${formatDate(building.lastLicenseExpires)}.`
      : `The City shows no active rental license. City records list ${formatNumber(building.units)} units.`;
  } else {
    const expires = activeExpiry(building);
    second = `The building has an active rental license for ${formatNumber(building.units)} units${expires ? `, expiring ${formatDate(expires)}` : ""}.`;
  }
  return `${first} ${second}`;
}

export function portfolioSummary(name, stats, asOf) {
  const when = formatDate(asOf);
  const buildings = Number(stats.buildings || 0);
  const units = Number(stats.units || 0);
  const open = Number(stats.openViolations ?? stats.open ?? 0);
  const buildingWord = buildings === 1 ? "building" : "buildings";
  const unitWord = units === 1 ? "unit" : "units";
  const violationWord = open === 1 ? "violation" : "violations";
  return `As of ${when}, City records list ${formatNumber(buildings)} ${buildingWord} and ${formatNumber(units)} licensed ${unitWord} matched to ${name}, with ${formatNumber(open)} open L&I ${violationWord}.`;
}
