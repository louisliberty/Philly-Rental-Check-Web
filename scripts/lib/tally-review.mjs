import { slugifyAddress } from "./address.mjs";
import { validateReview } from "./reviews.mjs";

const RATING_MATCHERS = [
  ["maintenance", /\bmaintenance\b/],
  ["responsiveness", /\bresponsiv/],
  ["pests", /\bpest/],
  ["heatHotWater", /\b(heat|hot water)\b/],
  ["depositReturn", /\bdeposit\b/],
  ["noise", /\bnoise\b/],
  ["value", /\bvalue\b/],
];

/** Words that should make a human read the text before publishing. Not a block. */
export const SENSITIVE_WORDS = [
  "fuck",
  "shit",
  "bitch",
  "asshole",
  "bastard",
  "scam",
  "fraud",
  "criminal",
  "steal",
  "stole",
  "thief",
  "slumlord",
  "lawsuit",
  "racist",
];

const PUBLIC_KEYS = [
  "addressSlug",
  "address",
  "ratings",
  "text",
  "tenancyStart",
  "tenancyEnd",
  "verified",
  "published",
  "submissionId",
  "submittedAt",
];

export function normalizeLabel(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function answerText(answer) {
  if (answer == null || answer === false) return "";
  if (typeof answer === "string" || typeof answer === "number") return String(answer).trim();
  if (Array.isArray(answer)) return answer.map(answerText).filter(Boolean).join(" ").trim();
  if (typeof answer === "object") {
    if ("value" in answer && answer.value != null && typeof answer.value !== "object") return answerText(answer.value);
    if ("text" in answer && answer.text != null) return answerText(answer.text);
    if ("name" in answer && !("url" in answer)) return answerText(answer.name);
    return "";
  }
  return "";
}

function filesFromAnswer(answer) {
  const items = Array.isArray(answer) ? answer : answer && typeof answer === "object" ? [answer] : [];
  return items
    .filter((item) => item && typeof item === "object")
    .map((item) => ({
      name: String(item.name || item.filename || "").trim(),
      size: Number.isFinite(Number(item.size)) ? Number(item.size) : null,
      hasFile: Boolean(item.url || item.name || item.filename || item.id),
    }))
    .filter((item) => item.hasFile || item.name);
}

export function proofStatus(answer) {
  const files = filesFromAnswer(answer);
  if (!files.length) return { present: false, empty: true, tiny: false };
  const nonempty = files.filter((file) => file.size == null || file.size > 0);
  if (!nonempty.length) return { present: false, empty: true, tiny: false };
  const tiny = nonempty.every((file) => file.size != null && file.size < 2048);
  return { present: true, empty: false, tiny };
}

export function classifyQuestion(question) {
  const title = normalizeLabel(question?.title);
  const type = String(question?.type || "");
  if (type === "INPUT_EMAIL" || /\bemail\b/.test(title)) return "email";
  if (type === "FILE_UPLOAD" || /\b(proof|lease|upload|tenancy)\b/.test(title)) return "proof";
  if (type === "HIDDEN_FIELDS") return "hidden";
  if (title === "slug" || title.includes("address slug") || title.includes("page slug")) return "slug";
  if (/\bunit\b|\bapt\b|apartment number/.test(title)) return "unit";
  if (/\bname\b/.test(title) && !title.includes("building")) return "name";
  if (/move in|moved in|start of tenancy|tenancy start/.test(title)) return "moveIn";
  if (/move out|moved out|end of tenancy|tenancy end/.test(title)) return "moveOut";
  if (/honest|confirm|certif/.test(title)) return "honesty";
  for (const [key, pattern] of RATING_MATCHERS) {
    if (pattern.test(title)) return `rating:${key}`;
  }
  if (title === "address" || (title.includes("address") && !title.includes("email"))) return "address";
  if (type === "TEXTAREA" || /\b(review|comment|experience|tell us)\b/.test(title)) return "text";
  return "ignore";
}

function hiddenPairs(question, answer) {
  const fields = Array.isArray(question?.fields) ? question.fields : [];
  const pairs = [];
  if (Array.isArray(answer)) {
    answer.forEach((item, index) => {
      const field = fields[index] || {};
      const label = normalizeLabel(item?.title || item?.name || field.title);
      pairs.push([label, item?.value ?? item?.answer ?? item]);
    });
    return pairs;
  }
  if (answer && typeof answer === "object") {
    for (const field of fields) {
      const label = normalizeLabel(field.title);
      const value = answer[field.uuid] ?? answer[field.title] ?? answer[label];
      if (value != null) pairs.push([label, value]);
    }
    if (!fields.length) {
      for (const [key, value] of Object.entries(answer)) {
        if (key === "url") continue;
        pairs.push([normalizeLabel(key), value]);
      }
    }
  }
  return pairs;
}

function parseRating(answer) {
  if (typeof answer === "number" && Number.isInteger(answer) && answer >= 1 && answer <= 5) return answer;
  const text = answerText(answer);
  const match = text.match(/\b([1-5])\b/);
  return match ? Number(match[1]) : null;
}

function yearOnly(answer) {
  const match = answerText(answer).match(/\b(?:19|20)\d{2}\b/);
  return match ? match[0] : "";
}

function containsSensitive(text) {
  const hay = ` ${normalizeLabel(text)} `;
  return SENSITIVE_WORDS.filter((word) => hay.includes(` ${word} `) || hay.includes(` ${word}`));
}

export function reviewBranchName(slug, submissionId) {
  const safeSlug = String(slug || "review").toLowerCase().replace(/[^a-z0-9-]+/g, "").slice(0, 60) || "review";
  const safeId = String(submissionId || "submission").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "submission";
  return `review/${safeSlug}-${safeId}`;
}

export function reviewFileName(slug, submissionId) {
  return `${reviewBranchName(slug, submissionId).replace(/^review\//, "")}.json`;
}

function publicJson(review) {
  const out = {};
  for (const key of PUBLIC_KEYS) {
    if (review[key] != null && review[key] !== "") out[key] = review[key];
  }
  return out;
}

/**
 * Turn one Tally submission into a public review and a list of human-review flags.
 * Email, name, unit, and file URLs are never copied onto the result.
 */
export function mapTallySubmission(submission, questions = [], options = {}) {
  const byId = new Map((questions || []).map((question) => [question.id, question]));
  const fields = {
    address: "",
    slug: "",
    moveIn: "",
    moveOut: "",
    text: "",
    ratings: {},
    honesty: null,
    proof: { present: false, empty: true, tiny: false },
  };

  for (const response of submission?.responses || []) {
    const question = byId.get(response.questionId) || response.question || {};
    const kind = classifyQuestion(question);
    if (kind === "email" || kind === "name" || kind === "unit" || kind === "ignore") continue;
    if (kind === "hidden") {
      for (const [label, value] of hiddenPairs(question, response.answer)) {
        if (label === "slug" || label.includes("address slug")) fields.slug = fields.slug || answerText(value);
        else if (label === "address" || label.includes("address")) fields.address = fields.address || answerText(value);
      }
      continue;
    }
    if (kind === "address") fields.address = fields.address || answerText(response.answer);
    else if (kind === "slug") fields.slug = fields.slug || answerText(response.answer);
    else if (kind === "moveIn") fields.moveIn = yearOnly(response.answer);
    else if (kind === "moveOut") fields.moveOut = yearOnly(response.answer);
    else if (kind === "text") fields.text = fields.text || answerText(response.answer);
    else if (kind === "proof") fields.proof = proofStatus(response.answer);
    else if (kind === "honesty") {
      const text = answerText(response.answer).toLowerCase();
      fields.honesty = response.answer === true || text === "yes" || text === "true" || text === "i agree";
    } else if (kind.startsWith("rating:")) {
      const key = kind.slice("rating:".length);
      const rating = parseRating(response.answer);
      if (rating) fields.ratings[key] = rating;
    }
  }

  const derivedSlug = fields.address ? slugifyAddress(fields.address.replace(/,?\s*philadelphia.*$/i, "")) : "";
  const addressSlug = (fields.slug || derivedSlug || "").toLowerCase();
  const submittedAt = String(submission?.submittedAt || "").slice(0, 10);
  const published = String(options.publishedOn || submittedAt || "").slice(0, 10);
  const candidate = {
    addressSlug,
    address: fields.address,
    ratings: fields.ratings,
    text: fields.text,
    tenancyStart: fields.moveIn,
    tenancyEnd: fields.moveOut,
    verified: true,
    published,
    submissionId: String(submission?.id || ""),
    submittedAt,
  };
  const validation = validateReview(candidate);
  const safe = validation.ok
    ? publicJson({ ...validation.review, address: fields.address, submissionId: candidate.submissionId, submittedAt })
    : null;

  const flags = [];
  if (fields.proof.empty) flags.push({ code: "missing_proof", message: "No proof-of-tenancy file, or the uploaded file is empty. Check the submission in Tally before merging." });
  else if (fields.proof.tiny) flags.push({ code: "tiny_proof", message: "The proof file is under 2 KB. It may be a blank image. Open the submission in Tally and look at it." });
  else flags.push({ code: "check_proof", message: "Proof was attached. Open the submission in Tally and confirm it shows this tenancy. The file is not in this pull request." });
  if (options.duplicate) flags.push({ code: "duplicate", message: "This submission id, or the same text for this building, is already in a review file or an earlier pull request." });
  if (options.pageExists === false) flags.push({ code: "slug_not_published", message: `No building page is published at /building/${addressSlug}/. Add the license address to data/include-addresses.txt and rebuild if the review should have a page.` });
  if (options.pageCheckFailed) flags.push({ code: "page_check_failed", message: "The live site could not be checked for this slug. Confirm the building page yourself." });
  if (fields.slug && derivedSlug && fields.slug !== derivedSlug) {
    flags.push({ code: "slug_mismatch", message: `Hidden slug "${fields.slug}" does not match the address slug "${derivedSlug}".` });
  }
  if (fields.text.length > 0 && fields.text.length < 80) flags.push({ code: "short_text", message: "The written review is very short." });
  if (!validation.ok) flags.push({ code: "invalid_review", message: `This cannot be published as-is: ${validation.error}` });
  const sensitive = containsSensitive(fields.text);
  if (sensitive.length) flags.push({ code: "sensitive_language", message: `Read the text carefully before publishing. Trigger words: ${sensitive.join(", ")}.` });
  if (fields.honesty === false) flags.push({ code: "honesty_unchecked", message: "The honesty checkbox does not look accepted." });

  return {
    submissionId: candidate.submissionId,
    address: fields.address,
    addressSlug,
    safeJson: safe,
    flags,
    fileName: reviewFileName(addressSlug || "unknown", candidate.submissionId),
    branch: reviewBranchName(addressSlug || "unknown", candidate.submissionId),
  };
}

export function buildPullRequestBody({ formId, mapped }) {
  const formUrl = `https://tally.so/forms/${formId}/submissions`;
  const lines = [
    "Merging this pull request publishes the review on the building page. Closing it leaves the review unpublished.",
    "",
    "The diff has no email, no name, no unit number, and no proof-of-tenancy file or file URL. Check the proof in Tally.",
    "",
    "## Checklist",
    "- [ ] I opened the submission in Tally and the proof matches this address and these years",
    "- [ ] The written review is the tenant's own words and is fair to publish",
    "- [ ] I am merging to approve, or closing this pull request to reject",
    "",
    "## Flags",
    ...(mapped.flags.length ? mapped.flags.map((flag) => `- **${flag.code}:** ${flag.message}`) : ["- None."]),
    "",
    "## Submission",
    `- Id: \`${mapped.submissionId}\``,
    `- Address: ${mapped.address || "not mapped"}`,
    `- Slug: \`${mapped.addressSlug || "not mapped"}\``,
    `- Tally submissions: ${formUrl}`,
    "",
    `<!-- tally-submission:${mapped.submissionId} -->`,
    "",
  ];
  const body = lines.join("\n");
  if (/https?:\/\/(?!tally\.so\/)/i.test(body)) {
    throw new Error("pull request body included a non-Tally URL");
  }
  return body;
}

export function submissionMarker(submissionId) {
  return `tally-submission:${submissionId}`;
}
