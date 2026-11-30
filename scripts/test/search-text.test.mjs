import test from "node:test";
import assert from "node:assert/strict";
import {
  emptyOutcome,
  matchesQuery,
  normalizeSearch,
  numberOnlyQuery,
  rankHit,
  selectResults,
  shardFor,
} from "../../public/search-normalize.js";
import { addressQuery } from "../../public/search-normalize.js";
import { sameSideNumbers } from "../lib/address.mjs";
import { completeOrgName, formatOrgName, postHubLabel, presentOrganization, propertyTradeName } from "../lib/names.mjs";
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

test("partial street names match by prefix and a bare house number asks for the street", () => {
  const locust = normalizeSearch("1500-14 Locust St 1500 1502 1504 1506 1508 1510 1512 1514");
  const owner = normalizeSearch("1500 Locust Owner LLC");
  const walnut = normalizeSearch("200 Walnut St");
  for (const typed of ["1500 loc", "1500 locust", "1504 locust st", "1500 l"]) {
    const query = normalizeSearch(typed);
    assert.equal(matchesQuery(locust, query), true, typed);
    assert.ok(rankHit("b", locust, query) < rankHit("o", owner, query), typed);
  }
  assert.equal(matchesQuery(walnut, normalizeSearch("wal")), true);
  assert.equal(matchesQuery(locust, normalizeSearch("15 locust")), false);
  assert.equal(rankHit("b", locust, normalizeSearch("1500 locust")), 1);
  assert.equal(rankHit("b", locust, normalizeSearch("1504 locust st")), 1);
  assert.equal(rankHit("b", locust, normalizeSearch("1500 loc")), 1);
  assert.equal(numberOnlyQuery(normalizeSearch("1500")), true);
  assert.equal(numberOnlyQuery(normalizeSearch("1500 loc")), false);
  assert.equal(shardFor(normalizeSearch("1500")), "0");
  assert.equal(shardFor(normalizeSearch("1500 loc")), "l");
  assert.equal(shardFor(normalizeSearch("wal")), "w");
  assert.equal(emptyOutcome(normalizeSearch("1500"), 0), "keep-typing");
  assert.equal(emptyOutcome(normalizeSearch("1500"), 7), "results");
  assert.equal(emptyOutcome(normalizeSearch("1500 zzz"), 0), "missing");
  assert.equal(addressQuery(normalizeSearch("1500 loc")), true);
  assert.equal(addressQuery(normalizeSearch("PMC")), false);
  const hubs = selectResults(
    [
      { label: "PMC Property Group", street: "pmc", rank: rankHit("c", normalizeSearch("PMC Property Group"), "pmc"), units: 1200, specificity: 10 },
      { label: "Another PMC LLC", street: "pmc", rank: rankHit("c", normalizeSearch("Another PMC LLC"), "pmc"), units: 40, specificity: 8 },
      { label: "100 Pmc St", street: "pmc", rank: rankHit("b", normalizeSearch("100 Pmc St"), "pmc"), units: 4, specificity: 6 },
    ],
    3,
  ).map((item) => item.label);
  assert.equal(hubs[0], "PMC Property Group");
  const picked = selectResults(
    [
      { label: "10 Wallace St", street: "wallace", rank: 2, specificity: 7 },
      { label: "11 Wallace St", street: "wallace", rank: 2, specificity: 7 },
      { label: "12 Walnut St", street: "walnut", rank: 2, specificity: 6 },
    ],
    2,
  ).map((item) => item.label);
  assert.deepEqual(picked, ["10 Wallace St", "12 Walnut St"]);
});

test("organization names keep acronyms and drop the agent", () => {
  assert.equal(formatOrgName("THE SALVATION ARMY"), "The Salvation Army");
  assert.equal(formatOrgName("PARK BRADFORD APARTMENTS LP AGT: PAUL COHEN"), "Park Bradford Apartments LP");
  assert.equal(formatOrgName("UNIVERSITY OF PENN"), "University of Penn");
  assert.equal(formatOrgName("L3C ALDEN PARK APARTMENTS LLC"), "L3C Alden Park Apartments LLC");
  assert.equal(propertyTradeName("HENRY ON THE PARK LLC"), "Henry on the Park");
  assert.equal(propertyTradeName("CARLYLE PHILADELPHIA APARTMENTS LLC (JEFF DAVIDSON AGT)"), "Carlyle Philadelphia Apartments");
  assert.equal(propertyTradeName("1500 LOCUST OWNER LLC"), "");
  assert.equal(postHubLabel(["POST GOLDTEX LP", "POST GOLDTEX LP", "Post Brothers"]), "Licensees named POST Goldtex LP");
  assert.equal(postHubLabel(["Post Brothers", "Post Brothers"]), "Post Brothers");
  assert.equal(
    postHubLabel(["KRE MREG CITY AVE OWNER LLC", "POST PRESIDENTIAL PROPERTY OWNER LLC"]),
    "Licensees named POST Presidential Property Owner LLC",
  );
  assert.equal(postHubLabel(["POST GOLDTEX LP"], ["Post Brothers"]), "Post Brothers");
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
