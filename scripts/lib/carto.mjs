const ENDPOINT = "https://phl.carto.com/api/v2/sql";
const USER_AGENT =
  "PhillyRentalCheck/1.0 (static site refresh; +https://github.com/louisliberty/Philly-Rental-Check-Web)";

export async function carto(sql, { attempts = 5 } = {}) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetch(ENDPOINT, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/x-www-form-urlencoded",
          "User-Agent": USER_AGENT,
        },
        body: new URLSearchParams({ q: sql }),
        signal: AbortSignal.timeout(90_000),
      });
      const text = await response.text();
      let data;
      try {
        data = JSON.parse(text);
      } catch {
        throw new Error(`Carto returned non-JSON (${response.status}): ${text.slice(0, 180)}`);
      }
      if (!response.ok || data.error) {
        const message = Array.isArray(data.error) ? data.error.join("; ") : data.error || response.statusText;
        const error = new Error(`Carto ${response.status}: ${message}`);
        error.status = response.status;
        throw error;
      }
      return data.rows || [];
    } catch (error) {
      lastError = error;
      if (attempt === attempts) break;
      const limited = error.status === 429 || error.name === "TimeoutError";
      const wait = (limited ? 2000 : 500) * 2 ** (attempt - 1);
      console.warn(`Carto attempt ${attempt} failed: ${error.message}. Retrying in ${wait}ms`);
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
  throw lastError;
}

export async function mapPool(items, limit = 2, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  async function run() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await worker(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => run()));
  return results;
}

export function quoteId(value) {
  const id = String(value || "").trim();
  if (!/^\d{1,20}$/.test(id)) return null;
  return `'${id}'`;
}
