import fs from "node:fs";
import path from "node:path";
import {
  entrySearchText,
  matchSpecificity,
  matchesQuery,
  missingAddressLinks,
  normalizeSearch,
  rankHit,
  selectResults,
  shardFor,
  streetToken,
} from "../public/search-normalize.js";

function firstHit(typed) {
  const query = normalizeSearch(typed);
  const rows = JSON.parse(fs.readFileSync(`public/search/${shardFor(query)}.json`, "utf8"));
  const hits = selectResults(
    rows
      .map((row) => {
        const norm = normalizeSearch(entrySearchText(row));
        return {
          row,
          label: row[2],
          street: streetToken(norm, query),
          rank: rankHit(row[0], norm, query),
          specificity: matchSpecificity(norm, query),
          units: Number(row[4]) || 0,
          matches: matchesQuery(norm, query),
        };
      })
      .filter((item) => item.matches),
    12,
  );
  return hits[0]?.row;
}

const failures = [];
function check(name, ok, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures.push(name);
}

const queries = [
  "1500 Chestnut St",
  "1500 Chestnut Street",
  "1500 chestnut st.",
  "1500 Chestnut St apt 4",
  "1500 Chestnut St, Philadelphia, PA 19102",
];
for (const query of queries) {
  const hit = firstHit(query);
  check(`search “${query}”`, hit?.[1] === "1500-chestnut-st", hit?.[1] || "none");
}

const missing = missingAddressLinks("https://tally.so/r/0VOzg9", "9 Nowhere Alley");
check("missing address copy", missing.message === "We don't have a page for this address yet.");
check("missing address tally", missing.review.includes("address=9%20Nowhere%20Alley"));
check("missing address atlas", missing.atlas.startsWith("https://atlas.phila.gov/"));

const banned = ["lawyer review", "GitHub", "data/reviews", "JSON", "should ask", "licensestatus", "violationcodetitle", "li_violations", "Worst"];
const htmlFiles = [];
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.name.endsWith(".html")) htmlFiles.push(full);
  }
}
walk("dist");
const bannedHits = [];
for (const file of htmlFiles) {
  const text = fs.readFileSync(file, "utf8");
  for (const word of banned) {
    if (text.includes(word)) bannedHits.push(`${file}: ${word}`);
  }
}
check("no internal wording on public pages", bannedHits.length === 0, bannedHits.slice(0, 8).join(" | "));

function page(file) {
  return fs.readFileSync(file, "utf8");
}
const henry = page("dist/building/7901-henry-ave/index.html");
const henryText = henry.replaceAll("&amp;", "&");
check("henry summary", henryText.includes("open L&I violation"));
check("henry no open-and-fixed", !/pill open[^<]*Fixed|Fixed[^<]*pill open/.test(henry) && !henry.includes(">Open</span> <strong> ") || !/COMPLIED/.test(henry));
const openFixed = /<span class="pill open">(?:Open|Not yet fixed)<\/span>\s*<strong>[^<]*<\/strong>[\s\S]{0,400}Fixed/.test(henry);
check("henry badge is not Open next to Fixed", !henry.includes('pill open">Open</span>') || !/status Fixed/.test(henry));
const chestnut = fs.existsSync("dist/building/1500-chestnut-st/index.html") ? page("dist/building/1500-chestnut-st/index.html") : "";
check("chestnut condo label", chestnut.includes("Condo building: units are licensed by individual owners"));
check("chestnut hides a sample resident", !chestnut.includes("Nicholas Stevens") && !chestnut.includes("Matthew Garippa"));

const locustPath = "dist/building/1500-14-locust-st/index.html";
const locust = fs.existsSync(locustPath) ? page(locustPath) : "";
check("locust page exists", Boolean(locust));
check("locust expired-license badge", locust.includes("The City shows no active rental license for this address") && locust.includes("2025"));
check("locust open violations", /10 open L&(?:amp;)?I violations/.test(locust));
check("locust does not call anyone illegal", !/illegal|unlicensed landlord/i.test(locust));
check("locust title leads with 1500", /<title>1500 Locust St/.test(locust));
const henryHtml = henry;
check("henry summary sentence", /As of .+ City of Philadelphia records show \d+ open L&I violations at 7901 Henry Ave/.test(henryText));
check("henry updated time", /<time datetime="\d{4}-\d{2}-\d{2}">Updated /.test(henryHtml));
check("henry has no pill row", !henryHtml.includes("licensed units</span>"));
const henryButtons = henryHtml.match(/Lived here\? Review this building/g) || [];
check("henry review buttons", henryButtons.length === 2, String(henryButtons.length));
check("henry header text link", henryHtml.includes("rate-link plain") || henryHtml.includes('class="rate-link plain"'));
const henryJson = henryHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
let henryLd = null;
try { henryLd = JSON.parse(henryJson[1]); } catch { henryLd = null; }
const henryPlace = henryLd?.["@graph"]?.find((node) => node.numberOfAccommodationUnits || node["@type"] === "ApartmentComplex");
check("henry jsonld parses", Boolean(henryLd));
check("henry units and dateModified", Boolean(henryPlace?.numberOfAccommodationUnits) && Boolean(henryPlace?.dateModified));
const pmc = fs.existsSync("dist/company/pmc-property-group/index.html") ? page("dist/company/pmc-property-group/index.html") : "";
const pmcJson = pmc.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
let pmcLd = null;
try { pmcLd = JSON.parse(pmcJson?.[1] || ""); } catch { pmcLd = null; }
check("pmc organization", pmcLd?.["@graph"]?.some((node) => node["@type"] === "Organization"));
const llms = fs.existsSync("dist/llms.txt") ? fs.readFileSync("dist/llms.txt", "utf8") : "";
check("llms wording", !llms.includes("JSON") && !/repository/i.test(llms) && !llms.includes("/companies/") && llms.includes("/landlords/") && llms.includes("URL patterns"));
check("llms full", fs.existsSync("dist/llms-full.txt") && fs.statSync("dist/llms-full.txt").size > 1000);
for (const query of ["1500 Locust", "1500 Locust Street", "1500 loc", "1500 l", "1504 locust st"]) {
  const hit = firstHit(query);
  check(`search “${query}”`, hit?.[1] === "1500-14-locust-st", hit?.[1] || hit?.[2] || "none");
}
check("search PMC", firstHit("PMC")?.[2] === "PMC Property Group", firstHit("PMC")?.[2] || "none");
check("search penn", firstHit("penn")?.[2] === "University of Pennsylvania", firstHit("penn")?.[2] || "none");
check("search temple", firstHit("temple")?.[2] === "Temple University", firstHit("temple")?.[2] || "none");

const names = new Set();
const pennSlugs = new Set();
const templeSlugs = new Set();
for (const file of fs.readdirSync("public/search")) {
  for (const row of JSON.parse(fs.readFileSync(`public/search/${file}`, "utf8"))) {
    if (row[0] === "b") continue;
    names.add(row[2]);
    if (row[2] === "University of Pennsylvania") pennSlugs.add(row[1]);
    if (row[2] === "Temple University") templeSlugs.add(row[1]);
  }
}
const cut = [...names].filter((name) => /\b(universit|developmen|propert)\b/i.test(name) && !/university|development|property/i.test(name));
check("no mid-word org names in the index", cut.length === 0, cut.slice(0, 6).join(", "));
check("one penn name in index", pennSlugs.size === 1, [...pennSlugs].join(", "));
check("one temple name in index", templeSlugs.size === 1, [...templeSlugs].join(", "));

const sitemap = fs.readFileSync("dist/sitemap-index.xml", "utf8");
const parts = [...sitemap.matchAll(/sitemap-(\d+)\.xml/g)].map((match) => match[1]);
let urls = 0;
for (const part of parts.length ? parts : ["1"]) {
  const xml = fs.readFileSync(`dist/sitemap-${part}.xml`, "utf8");
  urls += (xml.match(/<loc>/g) || []).length;
}
const refreshPages = htmlFiles.filter((file) => fs.readFileSync(file, "utf8").includes('http-equiv="refresh"')).length;
const noindexPages = htmlFiles.filter((file) => fs.readFileSync(file, "utf8").includes('content="noindex,follow"')).length;
const published = htmlFiles.length - 1 - refreshPages - noindexPages;
check("sitemap matches indexable pages", urls === published, `sitemap ${urls}, html ${htmlFiles.length}, redirects ${refreshPages}, noindex ${noindexPages}, expected ${published}`);
console.log(`indexable building pages vs noindex: see noindex ${noindexPages}`);

let missingFiles = 0;
for (const part of parts.length ? parts : ["1"]) {
  const xml = fs.readFileSync(`dist/sitemap-${part}.xml`, "utf8");
  for (const match of xml.matchAll(/<loc>([^<]+)<\/loc>/g)) {
    const url = new URL(match[1]);
    let rel = decodeURIComponent(url.pathname.replace(/^\/Philly-Rental-Check-Web\/?/, ""));
    const file = rel === "" ? "dist/index.html" : path.join("dist", rel, "index.html");
    if (!fs.existsSync(file)) missingFiles += 1;
  }
}
check("sitemap urls exist as pages", missingFiles === 0, String(missingFiles));
const bannedPhrases = ["with an active Philadelphia rental license", "in this build"];
const phraseHits = [];
for (const file of htmlFiles) {
  const text = fs.readFileSync(file, "utf8");
  for (const phrase of bannedPhrases) if (text.includes(phrase)) phraseHits.push(`${file}: ${phrase}`);
  if (text.includes('aria-label="Breadcrumb"') && text.includes(">Managers<")) phraseHits.push(`${file}: Managers crumb`);
}
check("leftover public wording", phraseHits.length === 0, phraseHits.slice(0, 6).join(" | "));

const buildingHtml = htmlFiles.filter((file) => file.includes(`${path.sep}building${path.sep}`));
const noindexBuildings = buildingHtml.filter((file) => fs.readFileSync(file, "utf8").includes('content="noindex,follow"')).length;
const indexableBuildings = buildingHtml.length - noindexBuildings;
console.log(`building pages: ${indexableBuildings} indexable, ${noindexBuildings} noindex`);
check("indexable and noindex add up", indexableBuildings + noindexBuildings === buildingHtml.length);

const linked = new Set();
const linkRe = /\/building\/([a-z0-9-]+)\//g;
function collectLinks(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectLinks(full);
    else if (entry.name.endsWith(".html")) {
      const text = fs.readFileSync(full, "utf8");
      for (const match of text.matchAll(linkRe)) linked.add(match[1]);
    }
  }
}
collectLinks("dist/neighborhood");
collectLinks("dist/student");
const sitemapBuildings = [];
for (const part of parts.length ? parts : ["1"]) {
  const xml = fs.readFileSync(`dist/sitemap-${part}.xml`, "utf8");
  for (const match of xml.matchAll(/\/building\/([a-z0-9-]+)\//g)) sitemapBuildings.push(match[1]);
}
const orphans = [...new Set(sitemapBuildings)].filter((slug) => !linked.has(slug));
check("every sitemap building is linked from a hub", orphans.length === 0, orphans.slice(0, 8).join(", "));
const noindexInSitemap = buildingHtml.filter((file) => {
  if (!fs.readFileSync(file, "utf8").includes('content="noindex,follow"')) return false;
  const slug = file.split(`${path.sep}building${path.sep}`)[1].split(path.sep)[0];
  return sitemapBuildings.includes(slug);
});
check("sitemap excludes noindex buildings", noindexInSitemap.length === 0, String(noindexInSitemap.length));

if (failures.length) {
  console.error(`\n${failures.length} acceptance checks failed`);
  process.exit(1);
}
console.log("\nAll acceptance checks passed");
