/**
 * Single site configuration for Philly Rental Check.
 *
 * Change values here, or override them in the environment (GitHub Actions
 * variables work) without editing code:
 *   CUSTOM_DOMAIN, SITE_URL, BASE_PATH, REVIEW_FORM_URL, CONTACT_EMAIL,
 *   MAX_BUILDING_PAGES, VIOLATION_LOOKBACK_YEARS
 *
 * CUSTOM_DOMAIN empty → GitHub project-site URL
 *   https://louisliberty.github.io/Philly-Rental-Check-Web/
 * CUSTOM_DOMAIN set → https://that-domain/ and a CNAME file is written at build.
 */
export const siteConfig = {
  name: "Philly Rental Check",
  githubOwner: "louisliberty",
  githubRepo: "Philly-Rental-Check-Web",
  /** Bare hostname, no protocol. Example: "phillyrentalcheck.com" */
  customDomain: "",
  /**
   * External form (Tally or similar) that asks for proof of tenancy.
   * Replace the placeholder before asking tenants to review.
   */
  reviewFormUrl: "https://tally.so/r/PLACEHOLDER",
  contactEmail: "thelouisliberty@gmail.com",
  /**
   * How many building pages to publish. ~94k active rental addresses do not
   * fit comfortably under GitHub Pages' 1 GB artifact limit once violation
   * text is on each page. Default keeps multi-unit buildings, open-violation
   * addresses, student-corridor rentals, and matched portfolios.
   */
  maxBuildingPages: 15000,
  /** Closed violations older than this are omitted. Open cases are always kept. */
  violationLookbackYears: 4,
  maxViolationsPerBuilding: 40,
  /** Portfolio hub if an entity has this many addresses OR this many units. */
  minPortfolioBuildings: 4,
  minPortfolioUnits: 40,
  /** "Highest open violations per unit" only includes portfolios at least this large. */
  minRankBuildings: 2,
  minRankUnits: 30,
  /** Neighborhood / corridor list pages slice their building links. */
  listPageSize: 200,
  minBuildingsForNeighborhood: 8,
  minBuildingsForStreet: 5,
  maxStreetsPerCorridor: 20,
};

/** Bracket access so Vite does not replace process.env.REVIEW_FORM_URL at bundle time. */
function readEnv(env, key) {
  if (!env || typeof env !== "object") return "";
  const value = env[key];
  if (typeof value !== "string") return "";
  let text = value.trim();
  if (
    (text.startsWith('"') && text.endsWith('"')) ||
    (text.startsWith("'") && text.endsWith("'"))
  ) {
    text = text.slice(1, -1).trim();
  }
  return text;
}

export function resolveRuntimeConfig(env = process.env) {
  const customDomain = readEnv(env, "CUSTOM_DOMAIN") || String(siteConfig.customDomain ?? "").trim();
  const reviewFormUrl = readEnv(env, "REVIEW_FORM_URL") || siteConfig.reviewFormUrl;
  const contactEmail = readEnv(env, "CONTACT_EMAIL") || siteConfig.contactEmail;
  const maxBuildingPages = positiveInt(readEnv(env, "MAX_BUILDING_PAGES"), siteConfig.maxBuildingPages);
  const violationLookbackYears = positiveInt(
    readEnv(env, "VIOLATION_LOOKBACK_YEARS"),
    siteConfig.violationLookbackYears,
  );

  let siteOrigin = `https://${siteConfig.githubOwner}.github.io`;
  let base = `/${siteConfig.githubRepo}`;
  if (customDomain) {
    siteOrigin = `https://${customDomain.replace(/^https?:\/\//, "").replace(/\/$/, "")}`;
    base = "/";
  }
  const basePath = readEnv(env, "BASE_PATH");
  if (basePath) {
    base = basePath.startsWith("/") ? basePath : `/${basePath}`;
    if (base !== "/" && base.endsWith("/")) base = base.slice(0, -1);
  }
  const siteUrl = String(readEnv(env, "SITE_URL") || (base === "/" ? siteOrigin : `${siteOrigin}${base}`)).replace(
    /\/$/,
    "",
  );

  return {
    ...siteConfig,
    customDomain: customDomain.replace(/^https?:\/\//, "").replace(/\/$/, ""),
    reviewFormUrl,
    contactEmail,
    maxBuildingPages,
    violationLookbackYears,
    siteOrigin,
    base,
    siteUrl,
  };
}

function positiveInt(value, fallback) {
  const n = Number(value ?? fallback);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.floor(n);
}
