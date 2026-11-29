import fs from "node:fs";
import path from "node:path";

const dist = path.resolve("dist");
const failures = [];

function read(rel) {
  const file = path.join(dist, rel);
  if (!fs.existsSync(file)) {
    failures.push(`missing ${rel}`);
    return "";
  }
  return fs.readFileSync(file, "utf8");
}

const home = read("index.html").replaceAll("&amp;", "&").replaceAll("&#38;", "&");
const checks = [
  ["home title", home.includes("Philadelphia Landlord & Apartment Reviews | Check Violations & Ratings")],
  ["home h1", home.includes("Check Your Philly Landlord & Building Before You Sign a Lease")],
  ["placeholder", home.includes("Search by Philly street address, building name, or management company...")],
  ["h2 companies", home.includes("Browse Top &amp; Worst Property Management Companies in Philadelphia") || home.includes("Browse Top & Worst Property Management Companies in Philadelphia")],
  ["h2 neighborhoods", home.includes("Explore Philly Apartment Reviews by Neighborhood")],
  ["h2 violations", home.includes("Look Up Philly L&amp;I Code Violations") || home.includes("Look Up Philly L&I Code Violations")],
  ["disclaimer", home.includes("not affiliated with the City of Philadelphia")],
  ["no aggregate on home", !home.includes("AggregateRating")],
  ["header rate link", home.includes("Rate your building")],
];
for (const [name, ok] of checks) if (!ok) failures.push(name);

const robots = read("robots.txt");
for (const bot of ["GPTBot", "ClaudeBot", "PerplexityBot", "Google-Extended"]) {
  if (!robots.includes(bot)) failures.push(`robots missing ${bot}`);
}
if (!read("llms.txt").includes("Philly Rental Check")) failures.push("llms.txt");
if (!read("sitemap-index.xml").includes("<sitemapindex")) failures.push("sitemap index");
if (!read("search-index.json").startsWith("[")) failures.push("search index");
if (!read("404.html").includes("That page is not in this build")) failures.push("404");

const buildingDir = path.join(dist, "building");
const sample = fs.existsSync(buildingDir) ? fs.readdirSync(buildingDir)[0] : "";
if (!sample) failures.push("no building pages");
else {
  const html = read(path.join("building", sample, "index.html"));
  if (!html.includes("Tenant Reviews, Violations & Landlord Info") && !html.includes("Tenant Reviews, Violations &amp; Landlord Info")) {
    failures.push("building title");
  }
  if (!html.includes("Be the first verified tenant to review this building")) failures.push("empty review cta");
  if (!html.includes("Lived here? Review this building")) failures.push("header review cta");
  if (!html.includes("review-dock")) failures.push("mobile review bar");
  if (!html.includes("address=") || !html.includes("slug=")) failures.push("tally prefill params");
  if (html.includes("AggregateRating")) failures.push("aggregate rating without reviews");
  const configuredForm = String(process.env.REVIEW_FORM_URL || "").trim().replace(/^['"]|['"]$/g, "");
  if (configuredForm) {
    if (!html.includes(configuredForm) || !home.includes(configuredForm)) {
      failures.push("built HTML does not use REVIEW_FORM_URL");
    }
    if (html.includes("tally.so/r/PLACEHOLDER") || home.includes("tally.so/r/PLACEHOLDER")) {
      failures.push("placeholder form URL still in HTML");
    }
  }
}

function dirSize(dir) {
  let bytes = 0;
  let files = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const inner = dirSize(full);
      bytes += inner.bytes;
      files += inner.files;
    } else {
      bytes += fs.statSync(full).size;
      files += 1;
    }
  }
  return { bytes, files };
}

const size = dirSize(dist);
const mb = (size.bytes / 1048576).toFixed(1);
console.log(`dist ${mb} MB, ${size.files} files`);
if (size.bytes > 700 * 1048576) failures.push(`dist too large: ${mb} MB`);

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("dist checks passed");
