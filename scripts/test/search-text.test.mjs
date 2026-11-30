import test from "node:test";
import assert from "node:assert/strict";
import { matchesQuery, normalizeSearch, rankHit } from "../../public/search-normalize.js";
import { sameSideNumbers } from "../lib/address.mjs";
import { completeOrgName, formatOrgName, presentOrganization } from "../lib/names.mjs";
import aliases from "../../data/entity-aliases.json" with { type: "json" };

const queries = [
  "1500 Chestnut St",
  "1500 Chestnut Street",
  "1500 chestnut st.",
  "1500 Chestnut St apt 4",
  "1500 Chestnut St, Philadelphia, PA 19102",
];

test("address typing normalizes to the same search text", () => {
  const norms = queries.map(normalizeSearch);
  assert.deepEqual(norms, Array(queries.length).fill("1500 chestnut st"));
});

test("a house number inside a printed range matches that building first", () => {
  const entry = normalizeSearch("1501-15 Chestnut St");
  const query = normalizeSearch("1507 Chestnut St");
  assert.equal(matchesQuery(entry, query), true);
  assert.equal(rankHit("b", entry, query), 1);
  assert.equal(rankHit("b", normalizeSearch("1500 Chestnut St"), normalizeSearch("1500 Chestnut Street")), 0);
  assert.ok(rankHit("c", normalizeSearch("PMC Property Group"), query) > rankHit("b", entry, query));
});

test("a printed range matches only the same side of the street", () => {
  assert.deepEqual(sameSideNumbers("1500-14 LOCUST ST"), ["1500", "1502", "1504", "1506", "1508", "1510", "1512", "1514"]);
  const entry = normalizeSearch("1500-14 Locust St 1500 1502 1504 1506 1508 1510 1512 1514");
  assert.equal(matchesQuery(entry, normalizeSearch("1506 Locust St")), true);
  assert.equal(matchesQuery(entry, normalizeSearch("1501 Locust St")), false);
  assert.equal(rankHit("b", entry, normalizeSearch("1500 Locust Street")), 1);
});

test("organization names keep acronyms and drop the agent", () => {
  assert.equal(formatOrgName("THE SALVATION ARMY"), "The Salvation Army");
  assert.equal(formatOrgName("PARK BRADFORD APARTMENTS LP AGT: PAUL COHEN"), "Park Bradford Apartments LP");
  assert.equal(formatOrgName("UNIVERSITY OF PENN"), "University of Penn");
  assert.equal(formatOrgName("CAMPUS REALTY PROPERT III LP"), "Campus Realty Property III LP");
  assert.equal(formatOrgName("SALVATION ARMY PHILADELPH"), "Salvation Army Philadelphia");
  assert.equal(formatOrgName("HENRIDGE PROPERTIES L P"), "Henridge Properties LP");
  assert.equal(formatOrgName("SIMON GARDEN REALTY CO L"), "Simon Garden Realty Co");
  assert.equal(
    formatOrgName("TEN PENN CENTER LOWER UNIT ASSOCIATES LL, TEN PENN CENTER UPPER UNIT ASSOCIATES LL"),
    "Ten Penn Center Lower Unit Associates LLC Ten Penn Center Upper Unit Associates LLC",
  );
});

test("truncated city names prefer the longer license name and known aliases share one hub", () => {
  assert.equal(
    completeOrgName(["TERMINAL PROPERTY OWNER L", "Terminal Property Owner LLC"]),
    "Terminal Property Owner LLC",
  );
  assert.equal(
    completeOrgName(["222 WEST RITTENHOUSE SQUARE ASSOCIATES L", "222 W Rittenhouse Square Associates LLC"]),
    "222 W Rittenhouse Square Associates LLC",
  );
  assert.equal(
    completeOrgName(["SALVATION ARMY PHILADELPH", "THE SALVATION ARMY"]),
    "THE SALVATION ARMY",
  );
  const penn = [
    "UNIVERSITY OF PENN HOUSING SERVICES",
    "TRS UNIV OF PENN",
    "Trustees of the University of Pennsylvania",
    "TRUSTEES UNIV OF PENNA",
    "TRUSTEES OF THE UNIVERSIT",
  ].map((name) => presentOrganization(name, aliases)?.slug);
  assert.deepEqual(new Set(penn), new Set(["university-of-pennsylvania"]));
  const temple = ["Temple University", "TEMPLE UNIVERSITY OFFICE OF UNIVERSITY HOUSING"].map((name) => presentOrganization(name, aliases)?.slug);
  assert.deepEqual(new Set(temple), new Set(["temple-university"]));
  const north = ["NORTH EAST APTS LLC", "North East Apt LLC"].map((name) => presentOrganization(name, aliases)?.slug);
  assert.deepEqual(new Set(north), new Set(["north-east-apts-llc"]));
});
