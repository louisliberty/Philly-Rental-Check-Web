import { inStudentCorridor } from "./neighborhoods.mjs";

export function interestScore(building) {
  if (building.force) return 1_000_000_000;
  const open = Number(building.openViolations || building.vOpen || 0);
  const total = Number(building.violationTotal || open);
  const units = Number(building.units || 0);
  const reviews = Number(building.reviewCount || 0);
  const missing = building.activeLicense === false ? 1 : 0;
  return open * 10000 + total * 100 + reviews * 5000 + missing * 2000 + units;
}

export function isThinPage(building) {
  return (
    Number(building.reviewCount || 0) === 0 &&
    Number(building.vOpen || 0) === 0 &&
    Number(building.violationTotal || 0) === 0 &&
    building.activeLicense !== false &&
    Number(building.units || 0) < 5
  );
}

export function selectBuildings(buildings, maxPages) {
  const ranked = buildings
    .map((building) => ({ ...building, score: interestScore(building) }))
    .sort((a, b) => b.score - a.score || a.slug.localeCompare(b.slug));
  return ranked.slice(0, maxPages);
}

export function studentFlag(zip) {
  return inStudentCorridor(zip);
}

export const SELECTION_NOTE =
  "Building pages are capped so the GitHub Pages artifact stays well under 1 GB. " +
  "The publisher fills the page cap by a public-record score: open violations, violations in the window, reviews, a missing or expired license, then licensed units. " +
  "Addresses on the manual include list or with an approved review are kept. " +
  "Owner-occupied single-family homes are not published. Pure hotel and assisted-living licenses are not published.";
