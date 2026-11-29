import test from "node:test";
import assert from "node:assert/strict";
import { buildPullRequestBody, mapTallySubmission, reviewFileName } from "../lib/tally-review.mjs";
import { validateReview } from "../lib/reviews.mjs";

const questions = [
  { id: "q-address", type: "INPUT_TEXT", title: "Street address" },
  { id: "q-unit", type: "INPUT_TEXT", title: "Unit" },
  { id: "q-in", type: "INPUT_DATE", title: "Move-in date" },
  { id: "q-out", type: "INPUT_DATE", title: "Move-out date" },
  { id: "q-maint", type: "LINEAR_SCALE", title: "Maintenance" },
  { id: "q-resp", type: "LINEAR_SCALE", title: "Responsiveness" },
  { id: "q-pests", type: "LINEAR_SCALE", title: "Pests" },
  { id: "q-heat", type: "LINEAR_SCALE", title: "Heat / hot water" },
  { id: "q-deposit", type: "LINEAR_SCALE", title: "Deposit return" },
  { id: "q-noise", type: "LINEAR_SCALE", title: "Noise" },
  { id: "q-value", type: "LINEAR_SCALE", title: "Value" },
  { id: "q-text", type: "TEXTAREA", title: "Written review" },
  { id: "q-proof", type: "FILE_UPLOAD", title: "Proof of tenancy" },
  { id: "q-email", type: "INPUT_EMAIL", title: "Email address" },
  { id: "q-name", type: "INPUT_TEXT", title: "Your name" },
  { id: "q-honest", type: "CHECKBOX", title: "Honesty confirmation" },
  {
    id: "q-hidden",
    type: "HIDDEN_FIELDS",
    title: "Hidden fields",
    fields: [
      { uuid: "field-address", title: "address" },
      { uuid: "field-slug", title: "slug" },
    ],
  },
];

function ratings(value = 4) {
  return [
    ["q-maint", value],
    ["q-resp", value],
    ["q-pests", 3],
    ["q-heat", 2],
    ["q-deposit", 5],
    ["q-noise", 4],
    ["q-value", 3],
  ].map(([questionId, answer]) => ({ questionId, answer }));
}

function submission(extra = {}) {
  return {
    id: "sub_3559",
    isCompleted: true,
    submittedAt: "2026-11-20T15:04:00.000Z",
    responses: [
      { questionId: "q-address", answer: "3559 N 8th St" },
      { questionId: "q-unit", answer: "2F" },
      { questionId: "q-in", answer: "2022-08-01" },
      { questionId: "q-out", answer: "2024-06-15" },
      ...ratings(),
      { questionId: "q-text", answer: "The heat failed for three weeks in January and emails were not returned." },
      { questionId: "q-email", answer: "tenant@example.com" },
      { questionId: "q-name", answer: "Private Person" },
      { questionId: "q-honest", answer: true },
      {
        questionId: "q-hidden",
        answer: { "field-address": "3559 N 8th St", "field-slug": "3559-n-8th-st" },
      },
      ...(extra.responses || []),
    ],
  };
}

test("maps the 3559 N 8th St submission to public fields only", () => {
  const mapped = mapTallySubmission(
    submission({
      responses: [{ questionId: "q-proof", answer: [{ name: "blank.png", url: "https://files.example/secret-proof", size: 120 }] }],
    }),
    questions,
    { publishedOn: "2026-11-29", pageExists: true },
  );
  assert.equal(mapped.addressSlug, "3559-n-8th-st");
  assert.equal(mapped.safeJson.tenancyStart, "2022");
  assert.equal(mapped.safeJson.tenancyEnd, "2024");
  assert.equal(mapped.safeJson.verified, true);
  assert.equal(mapped.safeJson.ratings.heatHotWater, 2);
  assert.equal(mapped.fileName, reviewFileName("3559-n-8th-st", "sub_3559"));
  const packed = JSON.stringify(mapped.safeJson);
  assert.equal(packed.includes("tenant@example.com"), false);
  assert.equal(packed.includes("Private Person"), false);
  assert.equal(packed.includes("2F"), false);
  assert.equal(packed.includes("secret-proof"), false);
  assert.equal(packed.includes("files.example"), false);
  assert.equal(validateReview(mapped.safeJson).ok, true);
  assert.ok(mapped.flags.some((flag) => flag.code === "tiny_proof"));
  assert.equal(mapped.flags.some((flag) => flag.code === "slug_not_published"), false);
});

test("a missing proof file is flagged and a slug that is not published is flagged", () => {
  const mapped = mapTallySubmission(submission(), questions, { pageExists: false, publishedOn: "2026-11-29" });
  assert.ok(mapped.flags.some((flag) => flag.code === "missing_proof"));
  assert.ok(mapped.flags.some((flag) => flag.code === "slug_not_published"));
  const body = buildPullRequestBody({ formId: "0VOzg9", mapped });
  assert.equal(body.includes("https://tally.so/forms/0VOzg9/submissions"), true);
  assert.equal(body.includes("secret"), false);
  assert.equal(body.includes("tenant@"), false);
  assert.equal(body.includes("tally-submission:sub_3559"), true);
});

test("short text, sensitive language, and duplicates are flagged and not published as a valid file", () => {
  const mapped = mapTallySubmission(
    {
      id: "sub_short",
      submittedAt: "2026-11-01T00:00:00.000Z",
      responses: [
        { questionId: "q-address", answer: "3559 N 8th St" },
        { questionId: "q-in", answer: "2023" },
        ...ratings(1),
        { questionId: "q-text", answer: "Total scam." },
        { questionId: "q-proof", answer: [{ name: "lease.pdf", url: "https://files.example/lease", size: 20000 }] },
      ],
    },
    questions,
    { duplicate: true, pageExists: true, publishedOn: "2026-11-29" },
  );
  assert.equal(mapped.safeJson, null);
  assert.ok(mapped.flags.some((flag) => flag.code === "short_text"));
  assert.ok(mapped.flags.some((flag) => flag.code === "invalid_review"));
  assert.ok(mapped.flags.some((flag) => flag.code === "sensitive_language"));
  assert.ok(mapped.flags.some((flag) => flag.code === "duplicate"));
  assert.equal(mapped.flags.some((flag) => flag.code === "missing_proof"), false);
});
