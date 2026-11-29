import fs from "node:fs";
import path from "node:path";

export const RATING_KEYS = [
  "maintenance",
  "responsiveness",
  "pests",
  "heatHotWater",
  "depositReturn",
  "noise",
  "value",
];

export const RATING_LABELS = {
  maintenance: "Maintenance",
  responsiveness: "Responsiveness",
  pests: "Pests",
  heatHotWater: "Heat & hot water",
  depositReturn: "Deposit return",
  noise: "Noise",
  value: "Value",
};

export function validateReview(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "review must be an object" };
  }
  const addressSlug = String(input.addressSlug || "").trim();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(addressSlug)) {
    return { ok: false, error: "addressSlug must be the building page slug" };
  }
  if (input.verified !== true) {
    return { ok: false, error: "verified must be true after proof of tenancy is checked" };
  }
  const text = String(input.text || "").trim();
  if (text.length < 20 || text.length > 4000) {
    return { ok: false, error: "text must be between 20 and 4000 characters" };
  }
  const ratings = input.ratings;
  if (!ratings || typeof ratings !== "object") return { ok: false, error: "ratings object is required" };
  const cleanRatings = {};
  for (const key of RATING_KEYS) {
    const value = ratings[key];
    if (!Number.isInteger(value) || value < 1 || value > 5) {
      return { ok: false, error: `${key} must be an integer from 1 to 5` };
    }
    cleanRatings[key] = value;
  }
  const tenancyStart = String(input.tenancyStart || "").trim();
  const tenancyEnd = String(input.tenancyEnd || "").trim();
  if (!/^\d{4}(-\d{2})?$/.test(tenancyStart)) {
    return { ok: false, error: "tenancyStart must be YYYY or YYYY-MM" };
  }
  if (tenancyEnd && !/^\d{4}(-\d{2})?$/.test(tenancyEnd)) {
    return { ok: false, error: "tenancyEnd must be YYYY or YYYY-MM" };
  }
  const published = String(input.published || "").trim();
  if (published && !/^\d{4}-\d{2}-\d{2}$/.test(published)) {
    return { ok: false, error: "published must be YYYY-MM-DD" };
  }
  const review = {
    addressSlug,
    ratings: cleanRatings,
    text,
    tenancyStart,
    tenancyEnd: tenancyEnd || "",
    verified: true,
    published,
  };
  const submissionId = String(input.submissionId || "").trim();
  if (/^[A-Za-z0-9_-]{1,80}$/.test(submissionId)) review.submissionId = submissionId;
  const submittedAt = String(input.submittedAt || "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(submittedAt)) review.submittedAt = submittedAt;
  const address = String(input.address || "").trim();
  if (address && address.length <= 180 && !address.includes("@")) review.address = address;
  return { ok: true, review };
}

export function overallRating(ratings) {
  const values = RATING_KEYS.map((key) => ratings[key]);
  const sum = values.reduce((total, value) => total + value, 0);
  return Math.round((sum / values.length) * 10) / 10;
}

export function summarizeReviews(reviews) {
  if (!reviews?.length) return null;
  const averages = {};
  for (const key of RATING_KEYS) {
    const sum = reviews.reduce((total, review) => total + review.ratings[key], 0);
    averages[key] = Math.round((sum / reviews.length) * 10) / 10;
  }
  const overall = Math.round((RATING_KEYS.reduce((total, key) => total + averages[key], 0) / RATING_KEYS.length) * 10) / 10;
  return { count: reviews.length, averages, overall };
}

export function loadReviews(dir) {
  if (!dir || !fs.existsSync(dir)) return [];
  const reviews = [];
  for (const name of fs.readdirSync(dir).sort()) {
    if (!name.endsWith(".json") || name.startsWith("_") || name.startsWith(".")) continue;
    const raw = JSON.parse(fs.readFileSync(path.join(dir, name), "utf8"));
    const list = Array.isArray(raw) ? raw : [raw];
    list.forEach((item, index) => {
      const result = validateReview(item);
      if (!result.ok) throw new Error(`${name}[${index}]: ${result.error}`);
      reviews.push(result.review);
    });
  }
  return reviews;
}

export function reviewsBySlug(reviews) {
  const map = new Map();
  for (const review of reviews) {
    if (!map.has(review.addressSlug)) map.set(review.addressSlug, []);
    map.get(review.addressSlug).push(review);
  }
  return map;
}
