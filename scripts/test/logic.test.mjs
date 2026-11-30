import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { categorize, violationState } from "../lib/categorize.mjs";
import {
  formatAddress,
  isOwnerOccupiedSingleFamily,
  isResidentialCategory,
  mergedUnits,
  slugifyAddress,
} from "../lib/address.mjs";
import { detectManager, extractBuildingName, extractParenthetical, groupKey, matchBrand } from "../lib/entities.mjs";
import { loadReviews, validateReview } from "../lib/reviews.mjs";
import { buildingGraph, homeGraph } from "../lib/schema.mjs";
import { selectBuildings } from "../lib/select.mjs";
import { reviewFormHref } from "../../src/lib/format.js";
import { resolveRuntimeConfig } from "../../site.config.mjs";

test("categorizes Philadelphia violation codes by title and number", () => {
  assert.equal(categorize("PM15-602.2", "MECHANICAL & ELECTRICAL- HEATING RESIDENTIAL"), "Heat & Hot Water");
  assert.equal(categorize("PM15-505.4", "PLUMBING SYSTEMS- WATER HEATING"), "Heat & Hot Water");
  assert.equal(categorize("PM15-309.1", "PEST ELIMINATION INFESTATION"), "Pests");
  assert.equal(categorize("PM15-302.5", "EXTERIOR AREA RODENT HARBORAGE"), "Pests");
  assert.equal(categorize("PM-310.3", "BED BUG LANDLORD REQUIREMENTS"), "Pests");
  assert.equal(categorize("F-906.2", "FIRE EXTINGUISHERS"), "Fire Safety");
  assert.equal(categorize("F-1103.8", "SINGLE- & MULTIPLE-STATION SMOKE ALARMS"), "Fire Safety");
  assert.equal(categorize("F-603.4", "PORTABLE UNVENTED HEATERS"), "Fire Safety");
  assert.equal(categorize("PM15-304.1(G)", "EXTERIOR WALLS"), "Structural");
  assert.equal(categorize("PM15-305.3", "INTERIOR SURFACES"), "Structural");
  assert.equal(categorize("PM15-108.1", "UNSAFE STRUCTURE"), "Structural");
  assert.equal(categorize("PM15-302.4", "EXTERIOR AREA WEEDS"), "Sanitation");
  assert.equal(categorize("PM15-308.1", "RUBBISH & GARBAGE"), "Sanitation");
  assert.equal(categorize("PM15-505.1", "PLUMBING SYSTEMS- WATER GENERAL"), "Sanitation");
  assert.equal(categorize("9-3902 (1)", "RENTAL LICENSE- ONE & TWO FAMILY (R3)"), "Other");
  assert.equal(categorize("PM15-604.3", "ELECTRICAL- HAZARD"), "Other");
});

test("case status distinguishes open and closed violations", () => {
  assert.equal(violationState({ casestatus: "IN VIOLATION", violationstatus: "OPEN" }), "open");
  assert.equal(violationState({ casestatus: "UNDER INVESTIGATION", violationstatus: "OPEN" }), "open");
  assert.equal(violationState({ casestatus: "IN VIOLATION", violationstatus: "COMPLIED" }), "closed");
  assert.equal(violationState({ casestatus: "CLOSED", violationstatus: "COMPLIED" }), "closed");
  assert.equal(violationState({ casestatus: "COMPLIED, BALANCE DUE", violationstatus: "SVN ISSUED" }), "other");
});

test("address slugs match the public URL format", () => {
  assert.equal(formatAddress("1234 N BROAD ST"), "1234 N Broad St");
  assert.equal(slugifyAddress("1234 N BROAD ST"), "1234-n-broad-st");
  assert.equal(formatAddress("4701-29 PINE STREET"), "4701-29 Pine St");
  assert.equal(slugifyAddress("30 N 23RD ST"), "30-n-23rd-st");
});

test("units are not double-counted when a building license sits next to unit rows", () => {
  assert.equal(mergedUnits([{ numberofunits: 1 }, { numberofunits: 1 }, { numberofunits: 1 }]), 3);
  assert.equal(mergedUnits([{ numberofunits: 10 }, { numberofunits: 1 }]), 10);
  assert.equal(mergedUnits([{ numberofunits: 2 }, { numberofunits: 2 }]), 2);
});

test("hotel-only and owner-occupied single-family licenses are excluded", () => {
  assert.equal(isResidentialCategory("Hotel"), false);
  assert.equal(isResidentialCategory("Assisted Living"), false);
  assert.equal(isResidentialCategory("Hotel|Residential Dwellings"), true);
  assert.equal(isResidentialCategory("Dormitories"), true);
  assert.equal(isOwnerOccupiedSingleFamily([{ numberofunits: 1, owneroccupied: "Yes" }]), true);
  assert.equal(isOwnerOccupiedSingleFamily([{ numberofunits: 2, owneroccupied: "Yes" }]), false);
  assert.equal(isOwnerOccupiedSingleFamily([{ numberofunits: 1, owneroccupied: "No" }]), false);
});

test("brand matching uses public name fields and skips lookalikes", () => {
  assert.equal(matchBrand(["PMC Property Group"])?.slug, "pmc-property-group");
  assert.equal(matchBrand(["PMC"])?.slug, "pmc-property-group");
  assert.equal(matchBrand(["IMPACT PROPERTY GROUP"]), null);
  assert.equal(matchBrand(["OCF REALTY LLC"])?.slug, "ocf-realty");
  assert.equal(matchBrand(["POST GOLDTEX LP"])?.slug, "post-named-licensees");
  assert.equal(matchBrand(["POSTED NOTICE LLC"]), null);
  assert.equal(matchBrand(["Alterra Property Group"])?.slug, "alterra-property-group");
  assert.equal(matchBrand(["SALTERRA LLC"]), null);
  assert.equal(groupKey("PMC Juniper East Investor LLC"), groupKey("PMC JUNIPER EAST INVESTOR, L.L.C."));
});

test("parenthetical people are not companies; apartment nicknames are kept", () => {
  assert.equal(extractParenthetical("POST GOLDTEX LP (MICHAEL PESTRONK)"), null);
  assert.equal(extractParenthetical("SHAWN THOMAS (OCF REALTY LLC)"), "OCF REALTY LLC");
  assert.equal(extractBuildingName("POST 4701 PINE STREET LP (GARDEN COURT APARTMENTS)"), "Garden Court Apartments");
  assert.equal(extractBuildingName("SPRUCE RUN HOMES LLC (WESLEY HALL-THE LORDS WAY AGT)"), null);
  const manager = detectManager({
    legalname: "30 North 23rd street Associates LLC",
    business_name: "30 North 23rd street Associates LLC (PMC Property Group)",
    opa_owner: "30 NORTH 23RD STREET ASSOCIATES LLC",
    ownercontact1name: "PMC Property Group",
  });
  assert.equal(manager.slug, "pmc-property-group");
  assert.equal(manager.brand, true);
});

test("review files must be verified and complete, and the loader finds none by default", () => {
  const bad = validateReview({ addressSlug: "1234-n-broad-st", verified: false, text: "x".repeat(30), ratings: {} });
  assert.equal(bad.ok, false);
  const good = validateReview({
    addressSlug: "1234-n-broad-st",
    verified: true,
    text: "The heat failed for three weeks in January and emails were not returned.",
    tenancyStart: "2023-08",
    tenancyEnd: "2024-07",
    published: "2026-01-02",
    ratings: {
      maintenance: 2,
      responsiveness: 2,
      pests: 4,
      heatHotWater: 1,
      depositReturn: 3,
      noise: 3,
      value: 3,
    },
  });
  assert.equal(good.ok, true);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "reviews-"));
  assert.deepEqual(loadReviews(dir), []);
  assert.equal(fs.readdirSync(path.join("data/reviews")).some((name) => name.endsWith(".json")), false);
});

test("schema includes AggregateRating only when verified reviews exist", () => {
  const building = { address: "1234 N Broad St", zip: "19121", units: 8 };
  const crumbs = [{ name: "Home", url: "https://example.com/" }];
  const empty = JSON.stringify(buildingGraph({ building, reviews: [], pageUrl: "https://example.com/building/x/", breadcrumbs: crumbs }));
  assert.equal(empty.includes("AggregateRating"), false);
  const review = validateReview({
    addressSlug: "1234-n-broad-st",
    verified: true,
    text: "Maintenance requests sat open for most of the lease.",
    tenancyStart: "2022",
    ratings: {
      maintenance: 2,
      responsiveness: 3,
      pests: 4,
      heatHotWater: 4,
      depositReturn: 5,
      noise: 3,
      value: 3,
    },
  }).review;
  const filled = buildingGraph({ building, reviews: [review], pageUrl: "https://example.com/building/x/", breadcrumbs: crumbs });
  assert.equal(JSON.stringify(filled).includes("AggregateRating"), true);
  const home = homeGraph({
    siteUrl: "https://example.com",
    searchUrl: "https://example.com/search/?q={search_term_string}",
    description: "Lookup",
  });
  assert.equal(home["@graph"].some((node) => node["@type"] === "SearchAction" || node.potentialAction?.["@type"] === "SearchAction"), true);
});

test("repository variables override the placeholder form and the project-site domain", () => {
  const configured = resolveRuntimeConfig({
    REVIEW_FORM_URL: "https://tally.so/r/realform",
    CUSTOM_DOMAIN: "phillyrentalcheck.com",
  });
  assert.equal(configured.reviewFormUrl, "https://tally.so/r/realform");
  assert.equal(configured.customDomain, "phillyrentalcheck.com");
  assert.equal(configured.base, "/");
  assert.equal(configured.siteUrl, "https://phillyrentalcheck.com");
  const blank = resolveRuntimeConfig({ REVIEW_FORM_URL: "  ", CUSTOM_DOMAIN: "" });
  assert.equal(blank.reviewFormUrl, "https://tally.so/r/0VOzg9");
  assert.equal(blank.customDomain, "");
  const quoted = resolveRuntimeConfig({ REVIEW_FORM_URL: '"https://tally.so/r/quoted"' });
  assert.equal(quoted.reviewFormUrl, "https://tally.so/r/quoted");
});

test("building review links prefill Tally hidden fields without dropping the form path", () => {
  const href = reviewFormHref("https://tally.so/r/abc123", {
    address: "30 N 23rd St",
    slug: "30-n-23rd-st",
  });
  const url = new URL(href);
  assert.equal(url.origin + url.pathname, "https://tally.so/r/abc123");
  assert.equal(url.searchParams.get("address"), "30 N 23rd St");
  assert.equal(url.searchParams.get("slug"), "30-n-23rd-st");
  assert.equal(reviewFormHref("https://tally.so/r/abc123?ref=site", { address: "1 Main St" }).includes("ref=site"), true);
  assert.equal(reviewFormHref("not a url", { address: "1 Main St" }), "not a url");
});

test("page cap keeps brand and multi-unit buildings ahead of plain one-unit rentals", () => {
  const buildings = [
    { slug: "one", units: 1, openViolations: 0, brandMatch: false, inStudentCorridor: false, force: false },
    { slug: "apt", units: 12, openViolations: 0, brandMatch: false, inStudentCorridor: false, force: false },
    { slug: "brand", units: 1, openViolations: 0, brandMatch: true, inStudentCorridor: false, force: false },
    { slug: "open", units: 1, openViolations: 3, brandMatch: false, inStudentCorridor: false, force: false },
  ];
  const picked = selectBuildings(buildings, 3).map((building) => building.slug);
  assert.deepEqual(picked, ["open", "apt", "brand"]);
  const quiet = [
    { slug: "active-small", units: 1, openViolations: 0, brandMatch: false, inStudentCorridor: false, force: false, activeLicense: true },
    { slug: "expired", units: 1, openViolations: 0, brandMatch: false, inStudentCorridor: false, force: false, activeLicense: false },
  ];
  assert.deepEqual(selectBuildings(quiet, 1).map((building) => building.slug), ["expired"]);
});
