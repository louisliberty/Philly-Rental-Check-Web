import { inStudentCorridor } from "./neighborhoods.mjs";

export function tierFor(building) {
  if (building.force) return -1;
  if (building.brandMatch) return 0;
  if (building.units >= 3) return 1;
  if (building.openViolations > 0) return 2;
  if (building.activeLicense === false) return 3;
  if (building.inStudentCorridor && building.units >= 2) return 4;
  if (building.units >= 2) return 5;
  return 6;
}

export function selectBuildings(buildings, maxPages) {
  const ranked = buildings
    .map((building) => ({ ...building, tier: tierFor(building) }))
    .sort((a, b) => {
      if (a.tier !== b.tier) return a.tier - b.tier;
      if (b.openViolations !== a.openViolations) return b.openViolations - a.openViolations;
      if (b.units !== a.units) return b.units - a.units;
      return a.slug.localeCompare(b.slug);
    });
  return ranked.slice(0, maxPages);
}

export function studentFlag(zip) {
  return inStudentCorridor(zip);
}

export const SELECTION_NOTE =
  "Building pages are capped so the GitHub Pages artifact stays well under 1 GB. " +
  "The publisher keeps, in order: addresses on the manual include list or with an approved review, " +
  "licenses that name PMC, OCF, a POST-prefixed licensee, or Alterra, buildings with 3 or more units, " +
  "any building with an open L&I case, buildings whose rental license expired in the last five years or whose assessment record is a multi-family or apartment building with no active license, " +
  "2-unit buildings in the Penn, Drexel, or Temple ZIP corridors, " +
  "then remaining 2-unit buildings, then other licensed rentals if the cap still has room. " +
  "Owner-occupied single-family homes are not published. Pure hotel and assisted-living licenses are not published.";
