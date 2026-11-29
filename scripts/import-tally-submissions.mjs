/**
 * Fetch completed Tally submissions and open one pull request per new review.
 * Merging the pull request publishes it. Closing the pull request rejects it.
 *
 * Required environment:
 *   TALLY_API_KEY   repository secret
 *   TALLY_FORM_ID   repository variable (defaults to 0VOzg9)
 *   GH_TOKEN        provided by GitHub Actions
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildPullRequestBody, mapTallySubmission, submissionMarker } from "./lib/tally-review.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const reviewsDir = path.join(root, "data/reviews");
const dryRun = process.argv.includes("--dry-run");
const formId = String(process.env.TALLY_FORM_ID || "0VOzg9").trim();
const apiKey = String(process.env.TALLY_API_KEY || "").trim();
const siteUrl = String(process.env.SITE_URL || "https://louisliberty.github.io/Philly-Rental-Check-Web").replace(/\/$/, "");
const repository = process.env.GITHUB_REPOSITORY || "louisliberty/Philly-Rental-Check-Web";
const MAX_PULL_REQUESTS = 25;

function fail(message) {
  console.error(message);
  process.exit(1);
}

async function tallyGet(url) {
  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: "application/json",
      "tally-version": "2025-02-01",
    },
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`Tally API ${response.status} for ${url}: ${text.slice(0, 240)}`);
  }
  return JSON.parse(text);
}

async function listSubmissions() {
  const submissions = [];
  let questions = [];
  let page = 1;
  for (;;) {
    const url = `https://api.tally.so/forms/${encodeURIComponent(formId)}/submissions?page=${page}&limit=50&filter=completed`;
    const data = await tallyGet(url);
    if (page === 1) questions = data.questions || [];
    submissions.push(...(data.submissions || []));
    if (!data.hasMore) break;
    page += 1;
    if (page > 20) break;
  }
  return { questions, submissions };
}

function idsOnDisk() {
  const ids = new Set();
  const texts = new Map();
  if (!fs.existsSync(reviewsDir)) return { ids, texts };
  for (const name of fs.readdirSync(reviewsDir)) {
    if (!name.endsWith(".json")) continue;
    try {
      const json = JSON.parse(fs.readFileSync(path.join(reviewsDir, name), "utf8"));
      if (json.submissionId) ids.add(String(json.submissionId));
      if (json.addressSlug && json.text) texts.set(`${json.addressSlug}\n${json.text}`, true);
    } catch {
      console.warn(`Could not read ${name}`);
    }
  }
  return { ids, texts };
}

function run(command, args, options = {}) {
  return execFileSync(command, args, { encoding: "utf8", ...options });
}

function knownPullRequests(submissionId) {
  if (dryRun || !process.env.GH_TOKEN && !process.env.GITHUB_TOKEN) return [];
  try {
    const output = run("gh", [
      "pr",
      "list",
      "--repo",
      repository,
      "--state",
      "all",
      "--search",
      submissionMarker(submissionId),
      "--json",
      "number,state,headRefName",
      "--limit",
      "20",
    ]);
    return JSON.parse(output || "[]");
  } catch (error) {
    console.warn(`Could not search pull requests for ${submissionId}: ${error.message}`);
    return [];
  }
}

function branchExists(branch) {
  if (dryRun) return false;
  try {
    const output = run("git", ["ls-remote", "--heads", "origin", branch]);
    return output.trim().length > 0;
  } catch {
    return false;
  }
}

async function pageExists(slug) {
  if (!slug) return { exists: false, failed: false };
  try {
    const response = await fetch(`${siteUrl}/building/${slug}/`, { redirect: "follow" });
    const text = await response.text();
    const missing = response.status === 404 || text.includes("That page is not in this build");
    return { exists: response.ok && !missing, failed: false };
  } catch (error) {
    console.warn(`Page check failed for ${slug}: ${error.message}`);
    return { exists: null, failed: true };
  }
}

function commitAndOpen({ mapped, body, includeJson }) {
  const branch = mapped.branch;
  run("git", ["checkout", "-B", branch, "origin/main"]);
  if (includeJson) {
    const file = path.join(reviewsDir, mapped.fileName);
    fs.writeFileSync(file, `${JSON.stringify(mapped.safeJson, null, 2)}\n`);
  } else {
    const inbox = path.join(reviewsDir, "inbox");
    fs.mkdirSync(inbox, { recursive: true });
    const note = [
      `# Submission ${mapped.submissionId}`,
      "",
      "This note is not a published review. The submission could not be turned into a valid review file.",
      "Close the pull request to reject it, or replace this note with a valid `data/reviews/*.json` file.",
      "",
      body,
      "",
    ].join("\n");
    fs.writeFileSync(path.join(inbox, `${mapped.fileName.replace(/\.json$/, "")}.md`), note);
  }
  run("git", ["add", "data/reviews"]);
  run("git", [
    "-c",
    "user.name=github-actions[bot]",
    "-c",
    "user.email=41898282+github-actions[bot]@users.noreply.github.com",
    "commit",
    "-m",
    `Add review submission ${mapped.submissionId}`,
  ]);
  run("git", ["push", "--set-upstream", "origin", branch]);
  const title = includeJson
    ? `Publish review: ${mapped.address || mapped.addressSlug}`
    : `Review needs edits: ${mapped.address || mapped.submissionId}`;
  run("gh", ["pr", "create", "--repo", repository, "--base", "main", "--head", branch, "--title", title, "--body", body]);
  run("git", ["checkout", "main"]);
}

async function main() {
  if (!apiKey) fail("TALLY_API_KEY is not set. Add it as a repository secret.");
  if (!formId) fail("TALLY_FORM_ID is not set.");
  console.log(`Form ${formId}. Dry run: ${dryRun}. Schedule is weekly; this run is one pass.`);
  const { questions, submissions } = await listSubmissions();
  console.log(`Completed submissions: ${submissions.length}. Questions: ${questions.length}.`);
  const disk = idsOnDisk();
  let opened = 0;
  const publishedOn = new Date().toISOString().slice(0, 10);
  for (const submission of submissions) {
    if (submission.isCompleted === false) continue;
    const id = String(submission.id || "");
    if (!id) continue;
    const preview = mapTallySubmission(submission, questions, { publishedOn });
    if (disk.ids.has(id) || knownPullRequests(id).length || branchExists(preview.branch)) {
      console.log(`Skip ${id}: already processed`);
      continue;
    }
    const duplicate = Boolean(preview.safeJson && disk.texts.has(`${preview.addressSlug}\n${preview.safeJson.text}`));
    const page = await pageExists(preview.addressSlug);
    const mapped = mapTallySubmission(submission, questions, {
      publishedOn,
      duplicate,
      pageExists: page.failed ? undefined : page.exists,
      pageCheckFailed: page.failed,
    });
    const body = buildPullRequestBody({ formId, mapped });
    console.log(`${dryRun ? "Would open" : "Opening"} ${mapped.branch}`);
    for (const flag of mapped.flags) console.log(`  ${flag.code}: ${flag.message}`);
    if (dryRun) {
      console.log(JSON.stringify(mapped.safeJson, null, 2));
      continue;
    }
    if (opened >= MAX_PULL_REQUESTS) {
      console.log("Reached the pull request cap for this run.");
      break;
    }
    commitAndOpen({ mapped, body, includeJson: Boolean(mapped.safeJson) });
    opened += 1;
    disk.ids.add(id);
  }
  console.log(`Opened ${opened} pull request(s).`);
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  main().catch((error) => fail(error.stack || error.message));
}
