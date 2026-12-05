/**
 * Pull City of Philadelphia open data and write the JSON the static site builds from.
 *
 * Tables (Carto SQL API, https://phl.carto.com/api/v2/sql):
 *   business_licenses       licensetype = Rental, active or expired within five years
 *   opa_properties_public   owner, building type, units context, ZIP
 *   violations              code, title, case status, dates (current Eclipse extract)
 *
 * The legacy `li_violations` table is not used: its rows are the older system and
 * the current `violations` table already includes violationcodetitle. Case status and
 * the latest inspection timestamp are columns on `violations`, so the overlapping
 * `case_investigations` table is not fetched separately.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveRuntimeConfig } from "../site.config.mjs";
import { carto, mapPool, quoteId } from "./lib/carto.mjs";
import {
  CATEGORIES,
  categorize,
  includeViolation,
  trimViolations,
  violationState,
} from "./lib/categorize.mjs";
import {
  formatAddress,
  isOwnerOccupiedSingleFamily,
  isResidentialCategory,
  mergedUnits,
  normalizeAddressKey,
  addressLead,
  houseNumber,
  sameSideNumbers,
  slugifyAddress,
  streetFromAddress,
  uniqueSlug,
  zip5,
} from "./lib/address.mjs";
import {
  BRANDS,
  detectLicensee,
  detectManager,
  detectOwner,
  extractBuildingName,
} from "./lib/entities.mjs";
import {
  CORRIDORS,
  NEIGHBORHOODS,
  TEMPLE_ZIPS,
  inDrexelArea,
  neighborhoodForZip,
} from "./lib/neighborhoods.mjs";
import { dateOnly, formatDate, lookbackStart } from "./lib/dates.mjs";
import { loadReviews } from "./lib/reviews.mjs";
import { SELECTION_NOTE, selectBuildings, studentFlag } from "./lib/select.mjs";
import { completeOrgName, isOrganization, postHubLabel, presentOrganization, propertyTradeName } from "./lib/names.mjs";
import { buildingSummary, portfolioSummary } from "./lib/summary.mjs";
import { interestScore, isThinPage } from "./lib/select.mjs";
import { indexShards, normalizeSearch, shardFor } from "../public/search-normalize.js";
import aliases from "../data/entity-aliases.json" with { type: "json" };

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const config = resolveRuntimeConfig();
const cacheDir = path.join(root, "data/cache");
const outDir = path.join(root, "src/data/generated");
const publicDir = path.join(root, "public");
const MIN_PAGE_CAP = 2500;

function capLadder(start) {
  const caps = [];
  let cap = Math.max(1, Math.floor(start));
  while (cap >= MIN_PAGE_CAP) {
    caps.push(cap);
    const next = Math.floor(cap / 2);
    if (next >= cap) break;
    cap = next;
  }
  if (start >= MIN_PAGE_CAP && !caps.includes(MIN_PAGE_CAP)) caps.push(MIN_PAGE_CAP);
  if (!caps.length) caps.push(Math.max(1, Math.floor(start)));
  return caps;
}

function readCache(name) {
  if (process.env.DATA_REFRESH) return null;
  const file = path.join(cacheDir, name);
  if (!fs.existsSync(file)) return null;
  const ageHours = (Date.now() - fs.statSync(file).mtimeMs) / 36e5;
  if (ageHours > 18) return null;
  console.log(`cache hit ${name}`);
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function writeCache(name, data) {
  fs.mkdirSync(cacheDir, { recursive: true });
  fs.writeFileSync(path.join(cacheDir, name), JSON.stringify(data));
}

function mostCommon(values) {
  const counts = new Map();
  for (const value of values) {
    if (!value) continue;
    counts.set(value, (counts.get(value) || 0) + 1);
  }
  let best = "";
  let bestCount = 0;
  for (const [value, count] of counts) {
    if (count > bestCount) {
      best = value;
      bestCount = count;
    }
  }
  return best;
}

function mostCommonObject(items, keyFn) {
  const counts = new Map();
  for (const item of items) counts.set(keyFn(item), (counts.get(keyFn(item)) || 0) + 1);
  let best = items[0];
  let bestCount = 0;
  for (const item of items) {
    const count = counts.get(keyFn(item));
    if (count > bestCount) {
      best = item;
      bestCount = count;
    }
  }
  return best;
}

function loadAllowlist() {
  const file = path.join(root, "data/include-addresses.txt");
  const set = new Set();
  if (!fs.existsSync(file)) return set;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const text = line.trim();
    if (!text || text.startsWith("#")) continue;
    set.add(normalizeAddressKey(text));
  }
  return set;
}

async function fetchLicenses() {
  const cached = readCache("licenses.json");
  if (cached) return cached;
  const rows = [];
  let last = 0;
  for (;;) {
    const page = await carto(`
      SELECT cartodb_id, address, zip, opa_account_num, opa_owner, owneroccupied,
             licensenum, licensestatus, expirationdate, mostrecentissuedate,
             numberofunits, rentalcategory, legalname, legalentitytype, business_name,
             ownercontact1name
      FROM business_licenses
      WHERE licensetype = 'Rental'
        AND licensestatus = 'Active'
        AND cartodb_id > ${last}
      ORDER BY cartodb_id
      LIMIT 4000
    `);
    if (!page.length) break;
    rows.push(...page);
    last = Number(page[page.length - 1].cartodb_id);
    if (!Number.isFinite(last)) throw new Error("business_licenses returned a non-numeric cartodb_id");
    console.log(`licenses ${rows.length}`);
  }
  writeCache("licenses.json", rows);
  return rows;
}

async function fetchInactiveLicenses() {
  const cached = readCache("licenses-inactive-5y.json");
  if (cached) return cached;
  const cutoff = lookbackStart(5);
  const rows = [];
  let last = 0;
  for (;;) {
    const page = await carto(`
      SELECT cartodb_id, address, zip, opa_account_num, opa_owner, owneroccupied,
             licensenum, licensestatus, expirationdate, mostrecentissuedate,
             numberofunits, rentalcategory, legalname, legalentitytype, business_name,
             ownercontact1name
      FROM business_licenses
      WHERE licensetype = 'Rental'
        AND licensestatus <> 'Active'
        AND expirationdate >= '${cutoff}'
        AND cartodb_id > ${last}
      ORDER BY cartodb_id
      LIMIT 4000
    `);
    if (!page.length) break;
    rows.push(...page);
    last = Number(page[page.length - 1].cartodb_id);
    if (!Number.isFinite(last)) throw new Error("business_licenses returned a non-numeric cartodb_id");
    console.log(`inactive licenses ${rows.length}`);
  }
  writeCache("licenses-inactive-5y.json", rows);
  return rows;
}

const APARTMENT_WHERE = `
  category_code_description = 'MULTI FAMILY'
  OR building_code_description ILIKE '%APT%'
  OR building_code_description_new ILIKE '%APT%'
  OR building_code_description ILIKE '%APARTMENT%'
  OR building_code_description_new ILIKE '%APARTMENT%'
`;

async function fetchApartmentParcels() {
  const cached = readCache("opa-apartments.json");
  if (cached) return cached;
  const rows = [];
  let last = "";
  for (;;) {
    const page = await carto(`
      SELECT parcel_number, location, owner_1, owner_2, category_code_description,
             building_code_description, building_code_description_new,
             year_built, zip_code, number_stories, total_livable_area, zoning, market_value
      FROM opa_properties_public
      WHERE parcel_number > '${last.replace(/[^0-9]/g, "")}'
        AND (${APARTMENT_WHERE})
      ORDER BY parcel_number
      LIMIT 2000
    `);
    if (!page.length) break;
    rows.push(...page);
    last = String(page[page.length - 1].parcel_number || "");
    if (!/^\d+$/.test(last)) throw new Error("opa_properties_public returned a non-numeric parcel_number");
    console.log(`apartment parcels ${rows.length}`);
  }
  writeCache("opa-apartments.json", rows);
  return rows;
}

function inferredApartmentUnits(row) {
  const text = `${row?.building_code_description || ""} ${row?.building_code_description_new || ""}`;
  const plus = text.match(/(\d+)\s*\+\s*UNITS/i);
  if (plus) return Number(plus[1]);
  const range = text.match(/(\d+)\s*-\s*(\d+)\s*UNITS/i);
  if (range) return Number(range[1]);
  return 0;
}

async function fetchOpenCounts() {
  const cached = readCache("open-counts.json");
  if (cached) return cached;
  const rows = await carto(`
    SELECT opa_account_num, COUNT(*) AS n
    FROM violations
    WHERE violationstatus = 'OPEN'
       OR casestatus IN ('IN VIOLATION', 'IN VIOLATION - COURT', 'UNDER INVESTIGATION')
    GROUP BY opa_account_num
  `);
  const counts = {};
  for (const row of rows) {
    if (row.opa_account_num) counts[String(row.opa_account_num)] = Number(row.n) || 0;
  }
  writeCache("open-counts.json", counts);
  return counts;
}

function condoFromLicenses(group) {
  const people = group.filter((license) => String(license.legalentitytype || "").toLowerCase() === "individual");
  const names = new Set(people.map((license) => String(license.legalname || "").trim()).filter(Boolean));
  return people.length >= 5 && names.size >= 5 && people.length >= group.length * 0.5;
}

function applyNamePolicy(building) {
  const candidates = [building.opa?.owner_1, building.ownerRaw, ...(building.licenseItems || []).map((license) => license.legalName)];
  const owner = presentOrganization(completeOrgName(candidates), aliases);
  building.owner = owner?.name || "";
  building.ownerRecord = owner;
  building.owner2 = isOrganization(building.owner2) ? presentOrganization(building.owner2, aliases)?.name || "" : "";
  if (building.condoIndividuals) building.licensee = null;
  else if (building.licensee) {
    const licensee = presentOrganization(building.licensee.name || building.licensee, aliases);
    building.licensee = licensee;
  }
  if (building.manager && !building.manager.brand) {
    const manager = presentOrganization(building.manager.name, aliases);
    building.manager = manager ? { ...building.manager, name: manager.name, slug: manager.slug, key: manager.key, naturalSlug: manager.naturalSlug } : null;
  }
  for (const license of building.licenseItems || []) {
    if (!isOrganization(license.legalName)) license.legalName = "";
  }
  const category = [building.opa?.category_code_description, building.opa?.building_code_description_new, building.opa?.building_code_description]
    .filter(Boolean)
    .sort((a, b) => Number(/CONDO|5\+|APARTMENT|MULTI/i.test(b)) - Number(/CONDO|5\+|APARTMENT|MULTI/i.test(a)))[0] || "";
  building.displayCategory = category;
  const stories = Number(building.opa?.number_stories);
  const tall = /5\+|STOR|STY/i.test(category);
  building.showStories = Boolean(stories) && !(stories <= 1 && tall);
}

function groupLicenses(licenses, openCounts, allowlist) {
  const groups = new Map();
  let skippedAddress = 0;
  for (const license of licenses) {
    const addressKey = normalizeAddressKey(license.address);
    if (!addressKey) {
      skippedAddress += 1;
      continue;
    }
    const id = `${addressKey}|${zip5(license.zip)}`;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(license);
  }

  const buildings = [];
  const usedSlugs = new Set();
  let excludedNonResidential = 0;
  let excludedOwnerOccupiedSf = 0;

  for (const [id, group] of groups) {
    if (!group.some((license) => isResidentialCategory(license.rentalcategory))) {
      excludedNonResidential += 1;
      continue;
    }
    if (isOwnerOccupiedSingleFamily(group)) {
      excludedOwnerOccupiedSf += 1;
      continue;
    }
    const [addressKey, zip] = id.split("|");
    const slug = uniqueSlug(slugifyAddress(addressKey), usedSlugs, zip);
    const parcels = [
      ...new Set(
        group
          .map((license) => String(license.opa_account_num || "").trim())
          .filter((parcel) => /^\d{1,20}$/.test(parcel)),
      ),
    ];
    let openViolations = 0;
    for (const parcel of parcels) openViolations += openCounts[parcel] || 0;
    const managers = group.map((license) => detectManager(license)).filter(Boolean);
    const brand = BRANDS.map((item) => managers.find((manager) => manager.brand && manager.slug === item.slug)).find(Boolean);
    const manager = brand || (managers.length ? mostCommonObject(managers, (item) => item.key) : null);
    const licensees = group.map((license) => detectLicensee(license)).filter(Boolean);
    const street = streetFromAddress(addressKey);
    const neighborhood = neighborhoodForZip(zip);
    const sorted = group.slice().sort((a, b) => (Number(b.numberofunits) || 0) - (Number(a.numberofunits) || 0));
    buildings.push({
      slug,
      addressKey,
      address: formatAddress(addressKey),
      zip,
      neighborhood: neighborhood.name,
      neighborhoodSlug: neighborhood.slug,
      units: mergedUnits(group),
      openViolations,
      parcels,
      manager,
      brandMatch: Boolean(manager?.brand),
      licensee: licensees.length ? mostCommonObject(licensees, (item) => item.key) : null,
      buildingName: (() => {
        const nick = group.map((license) => extractBuildingName(license.business_name)).find(Boolean) || "";
        const trade =
          nick ||
          group.map((license) => propertyTradeName(license.business_name) || propertyTradeName(license.legalname)).find(Boolean) ||
          "";
        return trade;
      })(),
      streetKey: street.key,
      streetName: street.name,
      streetSlug: street.slug,
      inStudentCorridor: studentFlag(zip),
      force: allowlist.has(addressKey),
      activeLicense: group.some((license) => String(license.licensestatus || "").toLowerCase() === "active"),
      lastLicenseExpires: group.map((license) => dateOnly(license.expirationdate)).filter(Boolean).sort().at(-1) || "",
      ownerRaw: mostCommon(group.map((license) => String(license.opa_owner || "").trim())),
      ownerOccupied: group.length > 0 && group.every((license) => license.owneroccupied === "Yes"),
      condoIndividuals: condoFromLicenses(group),
      individualOwners: new Set(group.filter((license) => String(license.legalentitytype || "").toLowerCase() === "individual").map((license) => String(license.legalname || "").trim()).filter(Boolean)).size,
      licenseCount: group.length,
      postNameFields: group.map((license) => ({
        legal: String(license.legalname || "").replace(/\s+/g, " ").trim(),
        business: String(license.business_name || "").replace(/\s+/g, " ").trim(),
        contact: String(license.ownercontact1name || "").replace(/\s+/g, " ").trim(),
      })),
      licenseItems: sorted.slice(0, 8).map((license) => ({
        num: String(license.licensenum || ""),
        status: license.licensestatus || "",
        expires: dateOnly(license.expirationdate),
        issued: dateOnly(license.mostrecentissuedate),
        units: Number(license.numberofunits) || 0,
        category: license.rentalcategory || "",
        legalName: String(license.legalname || "").replace(/\s+/g, " ").trim(),
      })),
    });
  }

  return { buildings, excludedNonResidential, excludedOwnerOccupiedSf, skippedAddress, grouped: groups.size, usedSlugs };
}

function addUnlicensedParcels(buildings, parcels, openCounts, usedSlugs) {
  const coveredParcels = new Set();
  const coveredAddresses = new Set();
  for (const building of buildings) {
    coveredAddresses.add(`${building.addressKey}|${building.zip}`);
    for (const id of building.parcels) coveredParcels.add(String(id));
  }
  const byAddress = new Map();
  for (const row of parcels) {
    const id = String(row.parcel_number || "").trim();
    if (!id || coveredParcels.has(id)) continue;
    const addressKey = normalizeAddressKey(row.location);
    if (!addressKey) continue;
    const zip = zip5(row.zip_code);
    const key = `${addressKey}|${zip}`;
    if (coveredAddresses.has(key)) continue;
    if (!byAddress.has(key)) byAddress.set(key, []);
    byAddress.get(key).push(row);
  }
  let added = 0;
  for (const [key, rows] of byAddress) {
    const [addressKey, zip] = key.split("|");
    const slug = uniqueSlug(slugifyAddress(addressKey), usedSlugs, zip);
    const parcelIds = [...new Set(rows.map((row) => String(row.parcel_number || "").trim()).filter(Boolean))];
    let openViolations = 0;
    for (const id of parcelIds) openViolations += openCounts[id] || 0;
    const opa = pickOpa(rows);
    const street = streetFromAddress(addressKey);
    const neighborhood = neighborhoodForZip(zip);
    buildings.push({
      slug,
      addressKey,
      address: formatAddress(addressKey),
      zip,
      neighborhood: neighborhood.name,
      neighborhoodSlug: neighborhood.slug,
      units: inferredApartmentUnits(opa),
      openViolations,
      parcels: parcelIds,
      manager: null,
      brandMatch: false,
      licensee: null,
      buildingName: "",
      streetKey: street.key,
      streetName: street.name,
      streetSlug: street.slug,
      inStudentCorridor: studentFlag(zip),
      force: false,
      activeLicense: false,
      lastLicenseExpires: "",
      ownerRaw: String(opa?.owner_1 || "").trim(),
      ownerOccupied: false,
      condoIndividuals: false,
      individualOwners: 0,
      licenseCount: 0,
      licenseItems: [],
      opa,
    });
    added += 1;
  }
  return added;
}

function quoteLiteral(value) {
  return `'${String(value || "").replace(/'/g, "''")}'`;
}

async function fetchInChunks(ids, cacheName, sqlForInList, chunkSize, seedIds = []) {
  const unique = [...new Set(ids.map((id) => String(id || "").trim()).filter(Boolean))];
  const coverageName = cacheName.replace(/\.json$/, ".coverage.json");
  const cachedRows = readCache(cacheName);
  const cachedCoverage = readCache(coverageName);
  const rows = Array.isArray(cachedRows) ? cachedRows.slice() : [];
  const covered = new Set(Array.isArray(cachedCoverage) ? cachedCoverage.map(String) : []);
  if (!covered.size) {
    for (const row of rows) {
      const id = String(row.parcel_number || row.opa_account_num || "").trim();
      if (id) covered.add(id);
    }
    for (const id of seedIds) {
      const text = String(id || "").trim();
      if (text) covered.add(text);
    }
  }
  const missing = unique.filter((id) => !covered.has(id));
  if (!missing.length) return rows;
  const chunks = [];
  for (let index = 0; index < missing.length; index += chunkSize) chunks.push(missing.slice(index, index + chunkSize));
  let done = 0;
  const parts = await mapPool(chunks, 2, async (chunk) => {
    const list = chunk.map((id) => quoteId(id)).filter(Boolean).join(",");
    if (!list) return [];
    const fetched = await carto(sqlForInList(list));
    done += 1;
    if (done % 15 === 0 || done === chunks.length) console.log(`${cacheName} ${done}/${chunks.length}`);
    return fetched;
  });
  rows.push(...parts.flat());
  for (const id of missing) covered.add(id);
  writeCache(cacheName, rows);
  writeCache(coverageName, [...covered]);
  return rows;
}

function pickOpa(rows) {
  if (!rows.length) return null;
  return (
    rows.find((row) => /APARTMENT|MULTI|MIXED/i.test(row.category_code_description || "")) || rows[0]
  );
}

function cleanYear(value) {
  const year = Number(value);
  if (!year || year < 1700 || year > 2100) return "";
  return String(year);
}

function attachOpa(buildings, rows) {
  const byParcel = new Map();
  for (const row of rows) {
    const id = String(row.parcel_number || "");
    if (!byParcel.has(id)) byParcel.set(id, []);
    byParcel.get(id).push(row);
  }
  let matched = 0;
  for (const building of buildings) {
    const opaRows = building.parcels.flatMap((id) => byParcel.get(id) || []);
    const opa = pickOpa(opaRows);
    building.opa = opa;
    if (opa) matched += 1;
    const ownerNames = [
      ...new Set(opaRows.map((row) => String(row.owner_1 || "").trim()).filter(Boolean)),
    ];
    building.ownerCount = ownerNames.length;
    const ownerSource = opa?.owner_1 || building.ownerRaw;
    building.ownerRecord = detectOwner(ownerSource);
    building.owner = building.ownerRecord?.name || "";
    building.owner2 = opa?.owner_2 ? String(opa.owner_2).replace(/\s+/g, " ").trim() : "";
    if (!building.zip && opa?.zip_code) {
      building.zip = zip5(opa.zip_code);
      const neighborhood = neighborhoodForZip(building.zip);
      building.neighborhood = neighborhood.name;
      building.neighborhoodSlug = neighborhood.slug;
      building.inStudentCorridor = studentFlag(building.zip);
    }
  }
  return matched;
}

function addressKeysFor(raw) {
  const key = normalizeAddressKey(raw);
  if (!key) return [];
  const keys = [key];
  const parts = key.split(" ");
  const street = parts.slice(1).join(" ");
  if (!street) return keys;
  for (const number of sameSideNumbers(key)) keys.push(`${number} ${street}`);
  return keys;
}

function attachViolations(buildings, rows, lookback) {
  const byParcel = new Map();
  const byAddress = new Map();
  for (const row of rows) {
    if (!includeViolation(row, lookback)) continue;
    const id = String(row.opa_account_num || "");
    if (id) {
      if (!byParcel.has(id)) byParcel.set(id, []);
      byParcel.get(id).push(row);
    }
    for (const key of addressKeysFor(row.address)) {
      if (!byAddress.has(key)) byAddress.set(key, []);
      byAddress.get(key).push(row);
    }
  }
  const categoryCounts = Object.fromEntries(CATEGORIES.map((category) => [category, { open: 0, closed: 0, other: 0 }]));
  let violationRows = 0;
  for (const building of buildings) {
    const seen = new Set();
    const all = [];
    const matched = [];
    for (const parcel of building.parcels) matched.push(...(byParcel.get(parcel) || []));
    for (const key of addressKeysFor(building.addressKey || building.address)) matched.push(...(byAddress.get(key) || []));
    for (const row of matched) {
        const key = row.violationnumber || `${row.casenumber}|${row.violationcode}|${row.violationdate}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const state = violationState(row);
        all.push({
          id: row.violationnumber || "",
          code: row.violationcode || "",
          title: row.violationcodetitle || "Title not listed on the City record",
          category: categorize(row.violationcode, row.violationcodetitle),
          state,
          caseStatus: row.casestatus || "",
          violationStatus: row.violationstatus || "",
          date: dateOnly(row.violationdate),
          resolved: dateOnly(row.violationresolutiondate),
          caseOpened: dateOnly(row.casecreateddate),
          caseClosed: dateOnly(row.casecompleteddate),
          inspected: dateOnly(row.mostrecentinvestigation),
          caseNumber: row.casenumber || "",
          priority: row.caseprioritydesc || "",
          appeal: String(row.underappeal || "").toUpperCase() === "Y",
        });
    }
    violationRows += all.length;
    const totals = { open: 0, closed: 0, other: 0 };
    const byCat = Object.fromEntries(CATEGORIES.map((category) => [category, { open: 0, closed: 0, other: 0 }]));
    for (const item of all) {
      totals[item.state] += 1;
      byCat[item.category][item.state] += 1;
      categoryCounts[item.category][item.state] += 1;
    }
    building.vOpen = totals.open;
    building.vClosed = totals.closed;
    building.vOther = totals.other;
    building.vByCat = byCat;
    building.violationTotal = all.length;
    building.latestViolation = all.map((item) => item.date).filter(Boolean).sort().at(-1) || "";
    building.violations = trimViolations(all, config.maxViolationsPerBuilding);
  }
  return { violationRows, categoryCounts };
}

function cardOf(building) {
  return {
    slug: building.slug,
    address: building.address,
    zip: building.zip,
    neighborhood: building.neighborhood,
    neighborhoodSlug: building.neighborhoodSlug,
    units: building.units,
    open: building.vOpen,
    owner: building.owner || "",
    manager: building.manager?.name || "",
  };
}

function accumulate(map, key, seed, card, building) {
  if (!map.has(key)) {
    map.set(key, { ...seed, linkKey: key, units: 0, open: 0, cards: [], seen: new Set() });
  }
  const entity = map.get(key);
  if (entity.seen.has(building.slug)) return;
  entity.seen.add(building.slug);
  entity.units += building.units;
  entity.open += building.vOpen;
  entity.cards.push(card);
}

function finalizeEntities(map, kind) {
  const list = [];
  for (const entity of map.values()) {
    const keep =
      (entity.role === "brand" && entity.cards.length > 0) ||
      entity.cards.length >= config.minPortfolioBuildings ||
      entity.units >= config.minPortfolioUnits;
    if (!keep) continue;
    delete entity.seen;
    entity.kind = kind;
    entity.buildings = entity.cards.length;
    entity.openViolations = entity.open;
    entity.violationsPerUnit = entity.units > 0 ? entity.open / entity.units : null;
    entity.cards.sort((a, b) => b.open - a.open || b.units - a.units || a.address.localeCompare(b.address));
    list.push(entity);
  }
  const reserved = new Set(aliases.map((alias) => alias.slug));
  const used = new Set(kind === "company" ? BRANDS.map((brand) => brand.slug) : []);
  for (const slug of reserved) used.add(slug);
  for (const entity of list) {
    if (entity.role === "brand" || reserved.has(entity.slug)) {
      used.add(entity.slug);
      continue;
    }
    entity.slug = uniqueSlug(entity.slug, used);
  }
  list.sort((a, b) => b.units - a.units || a.name.localeCompare(b.name));
  return list;
}

function summary(entity) {
  return {
    slug: entity.slug,
    name: entity.name,
    kind: entity.kind,
    role: entity.role,
    buildings: entity.buildings,
    units: entity.units,
    openViolations: entity.openViolations,
    violationsPerUnit: entity.violationsPerUnit,
    source: entity.source,
  };
}

function streetCopy(corridor, name, count) {
  if (corridor === "university-city") {
    const h1 = `${name} University City Apartments`;
    return {
      h1,
      title: `${h1} | Licenses & Violations`,
      description: `${h1}: ${count} published licensed rentals on this street in ZIP 19104, with owners and L&I violations from City of Philadelphia records.`,
    };
  }
  if (corridor === "drexel") {
    const h1 = `${name} Drexel Off-Campus Apartments`;
    return {
      h1,
      title: `${h1} | Licenses & Violations`,
      description: `${h1}: ${count} published licensed rentals on this University City street near Drexel, with owners and L&I violations.`,
    };
  }
  const h1 = `${name} Apartments Near Temple`;
  return {
    h1,
    title: `${h1} | Licenses & Violations`,
    description: `${h1}: ${count} published licensed rentals, with owners and L&I violations from City records.`,
  };
}

function xmlEscape(value) {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function writeSitemaps(paths, lastmod) {
  const chunkSize = 40000;
  const chunks = [];
  for (let index = 0; index < paths.length; index += chunkSize) chunks.push(paths.slice(index, index + chunkSize));
  const files = [];
  chunks.forEach((chunk, index) => {
    const name = `sitemap-${index + 1}.xml`;
    const body = [
      `<?xml version="1.0" encoding="UTF-8"?>`,
      `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`,
      ...chunk.map(
        (route) =>
          `  <url><loc>${xmlEscape(`${config.siteUrl}/${route}`)}</loc><lastmod>${lastmod}</lastmod></url>`,
      ),
      `</urlset>`,
      ``,
    ].join("\n");
    fs.writeFileSync(path.join(publicDir, name), body);
    files.push(name);
  });
  const index = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`,
    ...files.map(
      (name) =>
        `  <sitemap><loc>${xmlEscape(`${config.siteUrl}/${name}`)}</loc><lastmod>${lastmod}</lastmod></sitemap>`,
    ),
    `</sitemapindex>`,
    ``,
  ].join("\n");
  fs.writeFileSync(path.join(publicDir, "sitemap-index.xml"), index);
}

function writeRobotsAndLlms(meta, published = []) {
  const origin = config.siteUrl;
  fs.writeFileSync(
    path.join(publicDir, "robots.txt"),
    [
      "User-agent: *",
      "Allow: /",
      "",
      "User-agent: GPTBot",
      "Allow: /",
      "",
      "User-agent: ClaudeBot",
      "Allow: /",
      "",
      "User-agent: PerplexityBot",
      "Allow: /",
      "",
      "User-agent: Google-Extended",
      "Allow: /",
      "",
      `Sitemap: ${origin}/sitemap-index.xml`,
      "",
    ].join("\n"),
  );
  fs.writeFileSync(
    path.join(publicDir, "llms.txt"),
    [
      `# ${config.name}`,
      "",
      "> Public-record lookup for Philadelphia rental buildings, landlords, and property managers.",
      "",
      "Philly Rental Check publishes City of Philadelphia rental licenses, property ownership, and L&I violations.",
      "It does not invent ratings or scores. Reviews are published only after staff check proof of tenancy.",
      "The site is not affiliated with the City of Philadelphia.",
      "",
      `Data as of ${formatDate(meta.fetchedAt)}.`,
      `Indexable building pages: ${meta.indexableBuildings}. Pages kept for visitors but not indexed: ${meta.noindexBuildings}. Cap ${meta.maxBuildingPages}.`,
      "",
      "## Start here",
      `- [Home](${origin}/)`,
      `- [About the data](${origin}/about/)`,
      `- [Sitemap](${origin}/sitemap/)`,
      `- [How reviews are verified](${origin}/how-we-verify/)`,
      `- [Rental licenses and L&I violations](${origin}/violations/)`,
      `- [Landlords and companies](${origin}/landlords/)`,
      `- [Neighborhoods](${origin}/neighborhood/)`,
      `- [Student housing corridors](${origin}/student/)`,
      "",
      "## URL patterns",
      "- /building/<address-slug>/ — example: 1500 Locust St → /building/1500-14-locust-st/",
      "- /company/<slug>/",
      "- /owner/<slug>/",
      "- /neighborhood/<slug>/",
      "",
      "## Example buildings",
      ...published
        .filter((building) => !building.noindex)
        .slice()
        .sort((a, b) => (b.score || 0) - (a.score || 0))
        .slice(0, 5)
        .map((building) => `- [${building.leadAddress || building.address}](${origin}/building/${building.slug}/)`),
      "",
      "## Sources",
      "- City of Philadelphia open data",
      "- rental licenses, including licenses that expired in the last five years, plus apartment buildings on the assessment record",
      "- property ownership and building attributes",
      "- violation records, including code, title, status, and dates",
      "",
      "## Do not treat as",
      "- A City website, an inspection, or legal advice",
      "- A complete list of every Philadelphia rental (pages are capped)",
      "- A rating of any landlord unless the page shows verified tenant reviews",
      "",
    ].join("\n"),
  );
  const full = published
    .filter((building) => !building.noindex)
    .map((building) => `${building.leadAddress || building.address} | ${building.summary} | ${origin}/building/${building.slug}/`)
    .join("\n");
  fs.writeFileSync(path.join(publicDir, "llms-full.txt"), `${full}\n`);
  if (config.customDomain) {
    fs.writeFileSync(path.join(publicDir, "CNAME"), `${config.customDomain}\n`);
  }
}

function pagedRoutes(base, count) {
  const pages = Math.max(1, Math.ceil(count / config.listPageSize));
  const routes = [base];
  for (let page = 2; page <= pages; page += 1) routes.push(`${base}${page}/`);
  return routes;
}

async function main() {
  console.log(`cap ${config.maxBuildingPages}, lookback ${config.violationLookbackYears} years, site ${config.siteUrl}`);
  const lookback = lookbackStart(config.violationLookbackYears);
  const [activeLicenses, inactiveLicenses, openCounts, apartmentParcels] = await Promise.all([
    fetchLicenses(),
    fetchInactiveLicenses(),
    fetchOpenCounts(),
    fetchApartmentParcels(),
  ]);
  const allowlist = loadAllowlist();
  const grouped = groupLicenses([...activeLicenses, ...inactiveLicenses], openCounts, allowlist);
  const unlicensedParcels = addUnlicensedParcels(grouped.buildings, apartmentParcels, openCounts, grouped.usedSlugs);
  console.log(`inactive licenses ${inactiveLicenses.length}, unlicensed apartment addresses ${unlicensedParcels}`);
  let loadedReviews = [];
  try {
    loadedReviews = loadReviews(path.join(root, "data/reviews"));
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
  const reviewSlugs = new Set(loadedReviews.map((review) => review.addressSlug));
  const reviewCounts = new Map();
  for (const review of loadedReviews) {
    reviewCounts.set(review.addressSlug, (reviewCounts.get(review.addressSlug) || 0) + 1);
  }
  for (const building of grouped.buildings) {
    building.reviewCount = reviewCounts.get(building.slug) || 0;
    if (building.reviewCount || reviewSlugs.has(building.slug)) building.force = true;
  }
  const missingReviews = [...reviewSlugs].filter((slug) => !grouped.buildings.some((building) => building.slug === slug));
  for (const slug of missingReviews) {
    console.warn(`review address slug not found among licensed buildings: ${slug}`);
  }

  const caps = capLadder(config.maxBuildingPages);
  let selected;
  let opaMatched;
  let violationRows;
  let categoryCounts;
  let pageCapUsed = config.maxBuildingPages;
  for (let index = 0; index < caps.length; index += 1) {
    const cap = caps[index];
    try {
      selected = selectBuildings(grouped.buildings, cap);
      const parcelIds = [...new Set(selected.flatMap((building) => building.parcels))];
      console.log(`selected ${selected.length} buildings, ${parcelIds.length} parcels, cap ${cap}`);
      const tag = `${cap}-y${config.violationLookbackYears}`;
      const previousParcels = (readCache(`opa-${tag}.json`) || []).map((row) => row.parcel_number);
      const alreadyDescribed = selected.flatMap((building) => (building.opa ? building.parcels : []));
      const opaRows = await fetchInChunks(
        parcelIds,
        `opa-${tag}.json`,
        (list) => `
          SELECT parcel_number, location, owner_1, owner_2, category_code_description,
                 building_code_description, building_code_description_new,
                 year_built, zip_code, number_stories, total_livable_area, zoning, market_value
          FROM opa_properties_public
          WHERE parcel_number IN (${list})
        `,
        80,
        [...previousParcels, ...alreadyDescribed],
      );
      const preloadedOpa = selected.flatMap((building) => (building.opa ? [building.opa] : []));
      opaMatched = attachOpa(selected, [...preloadedOpa, ...opaRows]);
      const addressByParcel = new Map();
      for (const building of selected) {
        for (const id of building.parcels) {
          if (!addressByParcel.has(id)) addressByParcel.set(id, new Set());
          for (const key of addressKeysFor(building.addressKey || building.address)) addressByParcel.get(id).add(key);
        }
      }
      const violationRowsRaw = await fetchInChunks(
        parcelIds,
        `violations-${tag}.json`,
        (list) => {
          const ids = list.split(",").map((part) => part.replace(/'/g, ""));
          const addresses = new Set();
          for (const id of ids) {
            for (const key of addressByParcel.get(id) || []) addresses.add(key);
          }
          const addressList = [...addresses].map((address) => quoteLiteral(address)).join(",");
          return `
          SELECT opa_account_num, address, violationnumber, violationcode, violationcodetitle,
                 violationstatus, casestatus, violationdate, violationresolutiondate,
                 casecreateddate, casecompleteddate, mostrecentinvestigation,
                 casenumber, caseprioritydesc, underappeal
          FROM violations
          WHERE (
              opa_account_num IN (${list})
              ${addressList ? `OR upper(address) IN (${addressList})` : ""}
            )
            AND (
              violationdate >= '${lookback}'
              OR casecreateddate >= '${lookback}'
              OR mostrecentinvestigation >= '${lookback}'
              OR violationstatus = 'OPEN'
              OR casestatus IN ('IN VIOLATION', 'IN VIOLATION - COURT', 'UNDER INVESTIGATION')
            )
        `;
        },
        30,
        previousParcels,
      );
      ({ violationRows, categoryCounts } = attachViolations(selected, violationRowsRaw, lookback));
      pageCapUsed = cap;
      break;
    } catch (error) {
      console.warn(`City parcel query failed at page cap ${cap}: ${error.message}`);
      if (index === caps.length - 1) throw error;
      console.warn(`Falling back to a smaller page cap (${caps[index + 1]}).`);
    }
  }

  for (const building of selected) applyNamePolicy(building);

  const companiesIn = new Map();
  const ownersIn = new Map();
  const redirects = [];
  function noteRedirect(kind, record) {
    if (record?.naturalSlug && record.naturalSlug !== record.slug) {
      redirects.push({ kind, slug: record.naturalSlug, target: record.slug });
    }
  }
  for (const building of selected) {
    const card = cardOf(building);
    if (building.manager && (building.manager.brand || building.manager.key !== building.ownerRecord?.key)) {
      const key = building.manager.brand ? building.manager.slug : building.manager.key;
      accumulate(companiesIn, key, {
        slug: building.manager.slug,
        name: building.manager.name,
        role: building.manager.brand ? "brand" : "manager",
        source: building.manager.source,
        note: building.manager.note || "",
      }, card, building);
    }
    const licenseeAliased = Boolean(building.licensee?.aliased);
    if (
      building.licensee &&
      building.licensee.key !== building.ownerRecord?.key &&
      building.licensee.key !== building.manager?.key
    ) {
      accumulate(companiesIn, licenseeAliased ? building.licensee.key : `lic:${building.licensee.key}`, {
        slug: building.licensee.slug,
        name: building.licensee.name,
        role: "licensee",
        source: "Grouped from the rental license legal name on records where the licensee is a company.",
        note: "The license legal name is often an LLC that owns the building. It is not automatically a third-party manager.",
      }, card, building);
    }
    noteRedirect("company", building.manager);
    noteRedirect("company", building.licensee);
    const ownerAliased = Boolean(building.ownerRecord?.aliased);
    if (ownerAliased) {
      noteRedirect("company", building.ownerRecord);
      accumulate(companiesIn, building.ownerRecord.key, {
        slug: building.ownerRecord.slug,
        name: building.ownerRecord.name,
        role: "owner",
        source: "Grouped from city owner and license records that name this organization.",
        note: "Variant spellings and truncated city names for this organization are listed together.",
      }, card, building);
    } else if (building.ownerRecord) {
      noteRedirect("owner", building.ownerRecord);
      accumulate(ownersIn, building.ownerRecord.key, {
        slug: building.ownerRecord.slug,
        name: building.ownerRecord.name,
        role: "owner",
        source: "Grouped from the OPA owner name when a parcel matched, otherwise from the owner name on the rental license.",
        note: "Owner names are copied from City records. A brand that is not written on those records is not added.",
      }, card, building);
    }
  }

  const companies = finalizeEntities(companiesIn, "company");
  const owners = finalizeEntities(ownersIn, "owner");
  const postHub = companies.find((company) => company.slug === "post-named-licensees");
  if (postHub) {
    const legalNames = [];
    const otherNames = [];
    for (const building of selected) {
      if (building.manager?.slug !== "post-named-licensees") continue;
      for (const field of building.postNameFields || []) {
        if (field.legal) legalNames.push(field.legal);
        if (field.business) otherNames.push(field.business);
        if (field.contact) otherNames.push(field.contact);
      }
    }
    postHub.name = postHubLabel(legalNames, otherNames);
    for (const building of selected) {
      if (building.manager?.slug === "post-named-licensees") building.manager.name = postHub.name;
    }
  }
  const companyByKey = new Map(companies.map((entity) => [entity.linkKey, entity]));
  const ownerByKey = new Map(owners.map((entity) => [entity.linkKey, entity]));

  const neighborhoodCounts = new Map();
  for (const building of selected) {
    neighborhoodCounts.set(building.neighborhoodSlug, (neighborhoodCounts.get(building.neighborhoodSlug) || 0) + 1);
  }

  const published = selected.map((building) => {
    const neighborhoodOk = (neighborhoodCounts.get(building.neighborhoodSlug) || 0) >= config.minBuildingsForNeighborhood;
    const managerEntity = building.manager
      ? companyByKey.get(building.manager.brand ? building.manager.slug : building.manager.key)
      : null;
    const licenseeAliased = Boolean(building.licensee?.aliased);
    const licenseeEntity = building.licensee
      ? companyByKey.get(licenseeAliased ? building.licensee.key : `lic:${building.licensee.key}`)
      : null;
    const ownerEntity = building.ownerRecord
      ? ownerByKey.get(building.ownerRecord.key) || companyByKey.get(building.ownerRecord.key)
      : null;
    const ownerSection = building.ownerRecord && companyByKey.has(building.ownerRecord.key) && !ownerByKey.has(building.ownerRecord.key) ? "company" : "owner";
    const opa = building.opa;
    const lead = addressLead(building.address);
    const record = {
      slug: building.slug,
      address: building.address,
      leadAddress: lead.lead,
      rangeAddress: lead.range,
      zip: building.zip,
      neighborhood: building.neighborhood,
      neighborhoodSlug: neighborhoodOk || building.neighborhoodSlug === "other" ? building.neighborhoodSlug : "",
      owner: building.owner,
      owner2: building.owner2,
      ownerCount: building.ownerCount || (building.owner ? 1 : 0),
      ownerSlug: ownerEntity?.slug || "",
      ownerSection,
      manager: building.manager?.name || "",
      managerSlug: managerEntity?.slug || "",
      managerSource: building.manager?.source || "",
      licensee: building.condoIndividuals ? "" : building.licensee?.name || "",
      licenseeSlug: licenseeEntity?.slug || "",
      buildingName: building.buildingName,
      marketingName: building.buildingName,
      reviewCount: building.reviewCount || 0,
      houseNumber: houseNumber(building.address),
      units: building.units,
      condoIndividuals: Boolean(building.condoIndividuals),
      individualOwners: building.individualOwners || 0,
      opaCategory: building.displayCategory || opa?.category_code_description || "",
      buildingType: "",
      yearBuilt: cleanYear(opa?.year_built),
      stories: building.showStories ? opa?.number_stories ?? "" : "",
      showStories: Boolean(building.showStories),
      latestViolation: building.latestViolation || "",
      zoning: opa?.zoning || "",
      livableArea: opa?.total_livable_area ?? "",
      marketValue: opa?.market_value ?? "",
      activeLicense: building.activeLicense !== false,
      lastLicenseExpires: building.lastLicenseExpires || "",
      opaAccount: building.parcels[0] || "",
      parcelCount: building.parcels.length,
      ownerOccupied: building.ownerOccupied,
      licenses: building.licenseItems,
      licenseCount: building.licenseCount,
      violations: building.violations,
      vOpen: building.vOpen,
      vClosed: building.vClosed,
      vOther: building.vOther,
      vByCat: building.vByCat,
      violationTotal: building.violationTotal,
      streetSlug: building.streetSlug,
      streetName: building.streetName,
      nearby: [],
      nearbyTitle: "Nearby on this street",
      noindex: false,
      summary: "",
      score: interestScore({
        openViolations: building.vOpen,
        violationTotal: building.violationTotal,
        units: building.units,
        reviewCount: building.reviewCount,
        activeLicense: building.activeLicense,
      }),
    };
    record.noindex = isThinPage(record);
    return record;
  });

  const byStreet = new Map();
  for (const building of published) {
    const key = `${building.zip}|${building.streetSlug}`;
    if (!byStreet.has(key)) byStreet.set(key, []);
    byStreet.get(key).push(building);
  }
  for (const building of published) {
    const peers = (byStreet.get(`${building.zip}|${building.streetSlug}`) || [])
      .filter((peer) => peer.slug !== building.slug && peer.houseNumber != null && building.houseNumber != null)
      .map((peer) => ({ peer, distance: Math.abs(peer.houseNumber - building.houseNumber) }))
      .sort((a, b) => a.distance - b.distance || a.peer.address.localeCompare(b.peer.address));
    const close = peers.filter((item) => item.distance <= 200 && item.distance > 0);
    const chosen = close.length >= 2 ? close : peers.filter((item) => item.distance > 0);
    building.nearbyTitle = close.length >= 2 ? "Nearby on this street" : `Other buildings on ${building.streetName}`;
    building.nearby = chosen.slice(0, 6).map(({ peer }) => ({
      slug: peer.slug,
      address: peer.address,
      zip: peer.zip,
      neighborhood: peer.neighborhood,
      units: peer.units,
      open: peer.vOpen,
    }));
  }

  const publishedBySlug = new Map(published.map((building) => [building.slug, building]));
  function cardsFor(buildings) {
    return buildings.map((building) => {
      const page = publishedBySlug.get(building.slug);
      return {
        slug: page.slug,
        address: page.address,
        zip: page.zip,
        neighborhood: page.neighborhood,
        neighborhoodSlug: page.neighborhoodSlug,
        units: page.units,
        open: page.vOpen,
        owner: page.owner,
        manager: page.manager,
      };
    });
  }

  const neighborhoods = NEIGHBORHOODS.map((neighborhood) => {
    const members = published.filter((building) => building.neighborhoodSlug === neighborhood.slug);
    const units = members.reduce((sum, building) => sum + building.units, 0);
    const open = members.reduce((sum, building) => sum + building.vOpen, 0);
    return {
      ...neighborhood,
      buildings: members.length,
      units,
      open,
      cards: cardsFor(members).sort((a, b) => b.open - a.open || b.units - a.units || a.address.localeCompare(b.address)),
    };
  }).filter((neighborhood) => neighborhood.buildings >= (neighborhood.slug === "other" ? 1 : config.minBuildingsForNeighborhood));

  function membersForCorridor(slug) {
    if (slug === "university-city") return selected.filter((building) => building.zip === "19104");
    if (slug === "drexel") return selected.filter((building) => inDrexelArea(building.zip, building.streetKey));
    if (slug === "temple") return selected.filter((building) => TEMPLE_ZIPS.has(building.zip));
    return [];
  }

  const streets = [];
  const corridors = CORRIDORS.map((corridor) => {
    const members = membersForCorridor(corridor.slug);
    const streetMap = new Map();
    for (const building of members) {
      if (!building.streetSlug || ["list", "page", "p"].includes(building.streetSlug)) continue;
      // Drexel-area streets get a street page under /student/drexel/ only, so the same street is not published twice.
      if (corridor.slug === "university-city" && inDrexelArea(building.zip, building.streetKey)) continue;
      if (!streetMap.has(building.streetSlug)) {
        streetMap.set(building.streetSlug, { slug: building.streetSlug, name: building.streetName, members: [] });
      }
      streetMap.get(building.streetSlug).members.push(building);
    }
    const streetList = [...streetMap.values()]
      .filter((street) => street.members.length >= config.minBuildingsForStreet)
      .sort((a, b) => b.members.length - a.members.length || a.name.localeCompare(b.name))
      .slice(0, config.maxStreetsPerCorridor)
      .map((street) => {
        const copy = streetCopy(corridor.slug, street.name, street.members.length);
        return {
          corridor: corridor.slug,
          slug: street.slug,
          name: street.name,
          buildings: street.members.length,
          ...copy,
          cards: cardsFor(street.members).sort((a, b) => a.address.localeCompare(b.address)),
        };
      });
    streets.push(...streetList);
    return {
      ...corridor,
      buildings: members.length,
      units: members.reduce((sum, building) => sum + building.units, 0),
      open: members.reduce((sum, building) => sum + (building.vOpen || 0), 0),
      streets: streetList.map(({ cards, ...street }) => street),
      cards: cardsFor(members).sort((a, b) => b.open - a.open || b.units - a.units || a.address.localeCompare(b.address)),
    };
  });

  const rankable = companies.filter(
    (entity) => entity.buildings >= config.minRankBuildings && entity.units >= config.minRankUnits && entity.violationsPerUnit != null,
  );
  const rankings = {
    largestCompanies: companies.slice(0, 15).map(summary),
    highestOpenPerUnit: rankable
      .slice()
      .sort((a, b) => b.violationsPerUnit - a.violationsPerUnit || b.openViolations - a.openViolations || a.name.localeCompare(b.name))
      .slice(0, 15)
      .map(summary),
    largestOwners: owners.slice(0, 15).map(summary),
  };

  const brands = BRANDS.map((brand) => {
    const found = companies.find((company) => company.slug === brand.slug && company.role === "brand");
    return {
      slug: brand.slug,
      name: found?.name || brand.name,
      matched: Boolean(found),
      buildings: found?.buildings || 0,
      units: found?.units || 0,
      openViolations: found?.openViolations || 0,
      violationsPerUnit: found?.violationsPerUnit ?? null,
      source: brand.source,
      note: brand.note,
      sample: (found?.cards || []).slice(0, 8).map((card) => card.address),
    };
  });

  const fetchedAt = new Date().toISOString();
  const namesPath = path.join(root, "data/building-names.json");
  const manualNames = fs.existsSync(namesPath) ? JSON.parse(fs.readFileSync(namesPath, "utf8")) : {};
  for (const building of published) {
    const manual = manualNames[building.slug];
    if (manual?.source === "manual" && manual.name) building.marketingName = manual.name;
    building.summary = buildingSummary(building, fetchedAt);
  }
  for (const company of companies) company.summary = portfolioSummary(company.name, company, fetchedAt);
  for (const owner of owners) owner.summary = portfolioSummary(owner.name, owner, fetchedAt);
  for (const neighborhood of neighborhoods) neighborhood.summary = portfolioSummary(neighborhood.name, neighborhood, fetchedAt);
  for (const corridor of corridors) corridor.summary = portfolioSummary(corridor.name, corridor, fetchedAt);
  const indexableBuildings = published.filter((building) => !building.noindex).length;
  const meta = {
    fetchedAt,
    lookbackStart: lookback,
    siteUrl: config.siteUrl,
    base: config.base,
    maxBuildingPages: pageCapUsed,
    requestedPageCap: config.maxBuildingPages,
    capReduced: pageCapUsed !== config.maxBuildingPages,
    licensesRead: activeLicenses.length,
    inactiveLicensesRead: inactiveLicenses.length,
    unlicensedParcels,
    addressGroups: grouped.grouped,
    excludedNonResidential: grouped.excludedNonResidential,
    excludedOwnerOccupiedSf: grouped.excludedOwnerOccupiedSf,
    skippedAddress: grouped.skippedAddress,
    residentialBuildings: grouped.buildings.length,
    buildingPages: published.length,
    indexableBuildings,
    noindexBuildings: published.length - indexableBuildings,
    opaMatchedBuildings: opaMatched,
    violationRows,
    companyPages: companies.length,
    ownerPages: owners.length,
    neighborhoodPages: neighborhoods.length,
    corridorPages: corridors.filter((corridor) => corridor.buildings > 0).length,
    streetPages: streets.length,
    categoryCounts,
    brands,
    rankings,
    selectionNote: pageCapUsed === config.maxBuildingPages
      ? SELECTION_NOTE
      : `${SELECTION_NOTE} This build used a page cap of ${pageCapUsed} because City queries failed at the configured cap of ${config.maxBuildingPages}.`,
    neighborhoods: neighborhoods.map(({ cards, ...item }) => item),
    corridors: corridors.map(({ cards, ...item }) => item),
    listPageSize: config.listPageSize,
    tables: [
      {
        name: "business_licenses",
        use: "Rental rows: active licenses, plus licenses whose expiration date is within the last five years. Address, license number, status, dates, units, legal name, business name, OPA owner, license contact. Joined to OPA on opa_account_num.",
      },
      {
        name: "opa_properties_public",
        use: "Joined on parcel_number = opa_account_num. Also supplies multi-family and apartment parcels that have no rental license.",
      },
      {
        name: "violations",
        use: "violationcode, violationcodetitle, violationstatus, casestatus, violation and case dates, mostrecentinvestigation. Open cases are kept regardless of age. Other violations are kept from the lookback date forward.",
      },
    ],
  };

  const shards = {};
  function addSearch(type, slug, display, extra = "", units = 0) {
    const norm = normalizeSearch(extra ? `${display} ${extra}` : display);
    if (!norm || !slug) return;
    const row = [type, slug, display];
    if (extra || units) row.push(extra || "");
    if (units) row.push(units);
    const keys = new Set(indexShards(norm));
    keys.add(shardFor(type === "b" ? normalizeSearch(display) : norm));
    for (const key of keys) {
      if (!shards[key]) shards[key] = [];
      shards[key].push(row);
    }
  }
  for (const building of published) {
    addSearch(
      "b",
      building.slug,
      building.address,
      [building.leadAddress, building.marketingName, sameSideNumbers(building.address).join(" ")].filter(Boolean).join(" "),
    );
  }
  for (const company of companies) {
    if (isOrganization(company.name) || company.role === "brand") addSearch("c", company.slug, company.name, "", company.units);
  }
  for (const owner of owners) if (isOrganization(owner.name)) addSearch("o", owner.slug, owner.name, "", owner.units);
  const searchDir = path.join(publicDir, "search");
  fs.rmSync(searchDir, { recursive: true, force: true });
  fs.mkdirSync(searchDir, { recursive: true });
  for (const [key, rows] of Object.entries(shards)) {
    fs.writeFileSync(path.join(searchDir, `${key}.json`), JSON.stringify(rows));
  }
  fs.rmSync(path.join(publicDir, "search-index.json"), { force: true });
  const liveSlugs = new Set([...companies, ...owners].map((entity) => `${entity.kind}:${entity.slug}`));
  const redirectPages = [];
  const seenRedirect = new Set();
  for (const redirect of redirects) {
    const id = `${redirect.kind}:${redirect.slug}`;
    if (seenRedirect.has(id) || liveSlugs.has(id) || redirect.slug === redirect.target) continue;
    seenRedirect.add(id);
    redirectPages.push(redirect);
  }

  const routes = [
    "",
    "search/",
    "about/",
    "sitemap/",
    "how-we-verify/",
    "content-policy/",
    "privacy/",
    "terms/",
    "violations/",
    "landlords/",
    "companies/",
    "owners/",
    "neighborhood/",
    "student/",
  ];
  const companyIndexPages = Math.max(1, Math.ceil(companies.length / config.listPageSize));
  for (let page = 2; page <= companyIndexPages; page += 1) routes.push(`companies/page/${page}/`);
  const ownerIndexPages = Math.max(1, Math.ceil(owners.length / config.listPageSize));
  for (let page = 2; page <= ownerIndexPages; page += 1) routes.push(`owners/page/${page}/`);
  for (const building of published) {
    if (!building.noindex) routes.push(`building/${building.slug}/`);
  }
  for (const company of companies) routes.push(...pagedRoutes(`company/${company.slug}/`, company.cards.length));
  for (const owner of owners) routes.push(...pagedRoutes(`owner/${owner.slug}/`, owner.cards.length));
  for (const neighborhood of neighborhoods) routes.push(...pagedRoutes(`neighborhood/${neighborhood.slug}/`, neighborhood.cards.length));
  for (const corridor of corridors) {
    routes.push(`student/${corridor.slug}/`);
    const pages = Math.max(1, Math.ceil(corridor.cards.length / config.listPageSize));
    for (let page = 2; page <= pages; page += 1) routes.push(`student/${corridor.slug}/list/${page}/`);
  }
  for (const street of streets) routes.push(`student/${street.corridor}/streets/${street.slug}/`);

  fs.mkdirSync(outDir, { recursive: true });
  fs.mkdirSync(publicDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "buildings.json"), JSON.stringify(published));
  fs.writeFileSync(path.join(outDir, "catalog.json"), JSON.stringify({ companies, owners, neighborhoods, corridors, streets, redirects: redirectPages }));
  fs.writeFileSync(path.join(outDir, "meta.json"), JSON.stringify(meta));
  writeSitemaps(routes, fetchedAt.slice(0, 10));
  writeRobotsAndLlms(meta, published);
  const names = {};
  for (const [slug, entry] of Object.entries(manualNames)) {
    if (entry && entry.source === "manual" && entry.name) names[slug] = entry;
  }
  for (const building of published) {
    if (!building.marketingName || names[building.slug]) continue;
    names[building.slug] = {
      name: building.marketingName,
      source: building.buildingName ? "City license name" : "",
    };
  }
  fs.mkdirSync(path.join(root, "data"), { recursive: true });
  fs.writeFileSync(path.join(root, "data/building-names.json"), `${JSON.stringify(names, null, 2)}\n`);

  const report = {
    licensesRead: meta.licensesRead,
    residentialBuildings: meta.residentialBuildings,
    buildingPages: meta.buildingPages,
    companyPages: meta.companyPages,
    ownerPages: meta.ownerPages,
    neighborhoodPages: meta.neighborhoodPages,
    corridorPages: meta.corridorPages,
    streetPages: meta.streetPages,
    routes: routes.length,
    opaMatchedBuildings: meta.opaMatchedBuildings,
    violationRows: meta.violationRows,
    brands: meta.brands.map((brand) => ({
      name: brand.name,
      matched: brand.matched,
      buildings: brand.buildings,
      units: brand.units,
      openViolations: brand.openViolations,
    })),
    corridors: meta.corridors.map((corridor) => ({
      slug: corridor.slug,
      buildings: corridor.buildings,
      streets: corridor.streets.length,
    })),
    neighborhoods: meta.neighborhoods.length,
    categoryCounts: meta.categoryCounts,
  };
  console.log(JSON.stringify(report, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
