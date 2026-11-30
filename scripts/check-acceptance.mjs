import fs from "node:fs";
import path from "node:path";
import { entrySearchText, matchesQuery, missingAddressLinks, normalizeSearch, rankHit, shardFor } from "../public/search-normalize.js";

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
  const norm = normalizeSearch(query);
  const rows = JSON.parse(fs.readFileSync(`public/search/${shardFor(norm)}.json`, "utf8"));
  const hits = rows
    .map((row) => ({ row, norm: normalizeSearch(entrySearchText(row)) }))
    .filter((item) => matchesQuery(item.norm, norm))
    .map((item) => ({ ...item, rank: rankHit(item.row[0], item.norm, norm) }))
    .sort((a, b) => a.rank - b.rank || a.row[2].localeCompare(b.row[2]));
  check(`search “${query}”`, hits[0]?.row[1] === "1500-chestnut-st", hits[0]?.row[1] || "none");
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
check("henry summary", henry.includes("open violation"));
check("henry no open-and-fixed", !/pill open[^<]*Fixed|Fixed[^<]*pill open/.test(henry) && !henry.includes(">Open</span> <strong> ") || !/COMPLIED/.test(henry));
const openFixed = /<span class="pill open">(?:Open|Not yet fixed)<\/span>\s*<strong>[^<]*<\/strong>[\s\S]{0,400}Fixed/.test(henry);
check("henry badge is not Open next to Fixed", !henry.includes('pill open">Open</span>') || !/status Fixed/.test(henry));
const chestnut = page("dist/building/1500-chestnut-st/index.html");
check("chestnut condo label", chestnut.includes("Condo building: units are licensed by individual owners"));
check("chestnut hides a sample resident", !chestnut.includes("Nicholas Stevens") && !chestnut.includes("Matthew Garippa"));

const locustPath = "dist/building/1500-14-locust-st/index.html";
const locust = fs.existsSync(locustPath) ? page(locustPath) : "";
check("locust page exists", Boolean(locust));
check("locust expired-license badge", locust.includes("The City shows no active rental license for this address") && locust.includes("2025"));
check("locust open violations", /10 open violation/.test(locust));
check("locust does not call anyone illegal", !/illegal|unlicensed landlord/i.test(locust));
for (const query of ["1500 Locust", "1500 Locust Street"]) {
  const norm = normalizeSearch(query);
  const rows = JSON.parse(fs.readFileSync(`public/search/${shardFor(norm)}.json`, "utf8"));
  const hits = rows
    .map((row) => ({ row, norm: normalizeSearch(entrySearchText(row)) }))
    .filter((item) => matchesQuery(item.norm, norm))
    .map((item) => ({ ...item, rank: rankHit(item.row[0], item.norm, norm) }))
    .sort((a, b) => a.rank - b.rank || a.row[2].localeCompare(b.row[2]));
  check(`search “${query}”`, hits[0]?.row[1] === "1500-14-locust-st", hits[0]?.row[1] || "none");
}

const names = [];
for (const file of fs.readdirSync("public/search")) {
  for (const row of JSON.parse(fs.readFileSync(`public/search/${file}`, "utf8"))) {
    if (row[0] !== "b") names.push(row[2]);
  }
}
const cut = names.filter((name) => /\b(universit|developmen|propert)\b/i.test(name) && !/university|development|property/i.test(name));
check("no mid-word org names in the index", cut.length === 0, cut.slice(0, 6).join(", "));
check("one penn name in index", names.filter((name) => name === "University of Pennsylvania").length <= 1);
check("one temple name in index", names.filter((name) => name === "Temple University").length === 1);

const sitemap = fs.readFileSync("dist/sitemap-index.xml", "utf8");
const parts = [...sitemap.matchAll(/sitemap-(\d+)\.xml/g)].map((match) => match[1]);
let urls = 0;
for (const part of parts.length ? parts : ["1"]) {
  const xml = fs.readFileSync(`dist/sitemap-${part}.xml`, "utf8");
  urls += (xml.match(/<loc>/g) || []).length;
}
const refreshPages = htmlFiles.filter((file) => fs.readFileSync(file, "utf8").includes('http-equiv="refresh"')).length;
const published = htmlFiles.length - 1 - refreshPages;
check("sitemap matches published pages", urls === published, `sitemap ${urls}, html ${htmlFiles.length}, redirects ${refreshPages}, expected ${published}`);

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

if (failures.length) {
  console.error(`\n${failures.length} acceptance checks failed`);
  process.exit(1);
}
console.log("\nAll acceptance checks passed");
