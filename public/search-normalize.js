const SUFFIX = {
  street: "st",
  st: "st",
  avenue: "ave",
  ave: "ave",
  road: "rd",
  rd: "rd",
  boulevard: "blvd",
  blvd: "blvd",
  drive: "dr",
  dr: "dr",
  lane: "ln",
  ln: "ln",
  place: "pl",
  pl: "pl",
  terrace: "ter",
  ter: "ter",
  terr: "ter",
  court: "ct",
  ct: "ct",
  parkway: "pkwy",
  pkwy: "pkwy",
};

const DIRECTION = {
  north: "n",
  south: "s",
  east: "e",
  west: "w",
  n: "n",
  s: "s",
  e: "e",
  w: "w",
};

const STOP_AFTER = new Set(["apt", "apartment", "unit", "#", "fl", "floor", "ste", "suite"]);
const DROP = new Set(["philadelphia", "phila", "pa"]);
const SHARD_SKIP = new Set(["n", "s", "e", "w", "st", "ave", "rd", "blvd", "dr", "ln", "pl", "ter", "ct", "pkwy"]);

export function normalizeSearch(input) {
  const text = String(input || "")
    .toLowerCase()
    .replace(/[.,#]/g, " ")
    .replace(/[^a-z0-9\s-]/g, " ");
  const words = text.split(/\s+/).filter(Boolean);
  const out = [];
  for (const original of words) {
    if (STOP_AFTER.has(original)) break;
    if (DROP.has(original) || /^\d{5}$/.test(original)) continue;
    if (DIRECTION[original]) out.push(DIRECTION[original]);
    else if (SUFFIX[original]) out.push(SUFFIX[original]);
    else out.push(original);
  }
  return out.join(" ");
}

export function houseRange(token) {
  const match = /^(\d+)-(\d+)$/.exec(token || "");
  if (!match) return null;
  const start = match[1];
  let end = match[2];
  if (end.length < start.length) end = start.slice(0, start.length - end.length) + end;
  const from = Number(start);
  const to = Number(end);
  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from || to - from > 400) return null;
  const step = from % 2 === to % 2 ? 2 : 1;
  return [from, to, step];
}

export function numberInHouseRange(number, range) {
  if (!range) return false;
  const [from, to, step] = range;
  if (number < from || number > to) return false;
  return (number - from) % (step || 1) === 0;
}

function rangeHasNumericPrefix(range, queryToken) {
  const [from, to, step] = range;
  for (let number = from; number <= to; number += step || 1) {
    if (String(number).startsWith(queryToken)) return true;
  }
  return false;
}

/** Last token may be a prefix. Earlier alphabetic tokens may be a prefix once they are 2 characters. */
export function prefixAllowed(token, index, count) {
  const last = index === count - 1;
  if (/^\d+$/.test(token)) return last;
  if (/^[a-z]/.test(token)) return last || token.length >= 2;
  return false;
}

export function tokenCovers(entryToken, queryToken, prefix = false) {
  if (entryToken === queryToken) return true;
  if (/^\d+$/.test(queryToken)) {
    const range = houseRange(entryToken);
    if (range && numberInHouseRange(Number(queryToken), range)) return true;
    if (!prefix) return false;
    if (/^\d+$/.test(entryToken) && entryToken.startsWith(queryToken)) return true;
    if (range && rangeHasNumericPrefix(range, queryToken)) return true;
    return false;
  }
  return prefix && /^[a-z]/.test(queryToken) && entryToken.startsWith(queryToken);
}

export function matchesQuery(entryNorm, queryNorm) {
  const query = String(queryNorm || "").split(" ").filter(Boolean);
  const entry = String(entryNorm || "").split(" ").filter(Boolean);
  if (!query.length || !entry.length) return false;
  return query.every((token, index) =>
    entry.some((part) => tokenCovers(part, token, prefixAllowed(token, index, query.length))),
  );
}

export function emptyOutcome(queryNorm, hitCount) {
  if (hitCount > 0) return "results";
  if (numberOnlyQuery(queryNorm)) return "keep-typing";
  return "missing";
}

export function streetToken(entryNorm, queryNorm) {
  const query = String(queryNorm || "").split(" ").filter(Boolean);
  const lastAlpha = [...query].reverse().find((token) => /[a-z]/.test(token) && !SHARD_SKIP.has(token));
  if (!lastAlpha) return "";
  const entry = String(entryNorm || "").split(" ").filter(Boolean);
  return entry.find((part) => part === lastAlpha || part.startsWith(lastAlpha)) || "";
}

/** Exact and range hits stay in rank order. Prefix hits are spread across streets so one name cannot fill the list. */
export function selectResults(items, limit = 12) {
  const sorted = items
    .slice()
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        (b.units || 0) - (a.units || 0) ||
        b.specificity - a.specificity ||
        String(a.label).localeCompare(String(b.label)),
    );
  const chosen = sorted.filter((item) => item.rank <= 1).slice(0, limit);
  if (chosen.length >= limit) return chosen;
  const groups = new Map();
  for (const item of sorted) {
    if (item.rank <= 1) continue;
    const key = item.street || item.label;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  const lists = [...groups.values()];
  let index = 0;
  while (chosen.length < limit && lists.some((list) => list.length)) {
    const list = lists[index % lists.length];
    if (list.length) chosen.push(list.shift());
    index += 1;
  }
  return chosen;
}

export function numberOnlyQuery(queryNorm) {
  const tokens = String(queryNorm || "").split(" ").filter(Boolean);
  return tokens.length > 0 && tokens.every((token) => /^\d+$/.test(token));
}

export function missingAddressLinks(formUrl, query) {
  const address = encodeURIComponent(query);
  const form = formUrl || "https://tally.so/r/0VOzg9";
  return {
    message: "We don't have a page for this address yet.",
    review: `${form}?address=${address}`,
    atlas: `https://atlas.phila.gov/${address}`,
    notify: `${form}?address=${address}&notify=1`,
  };
}

export function entrySearchText(row) {
  return row && row[3] ? `${row[2]} ${row[3]}` : row?.[2] || "";
}

export function shardFor(norm) {
  const words = String(norm || "").split(" ").filter(Boolean);
  const word = words.find((item) => /[a-z]/.test(item) && !SHARD_SKIP.has(item)) || words.find((item) => /[a-z]/.test(item)) || "0";
  const letter = word[0];
  return /[a-z]/.test(letter) ? letter : "0";
}

export function addressQuery(queryNorm) {
  return /^\d/.test(String(queryNorm || "").trim());
}

export function rankHit(type, entryNorm, queryNorm) {
  const named = !addressQuery(queryNorm);
  if (named && (type === "c" || type === "o") && matchesQuery(entryNorm, queryNorm)) return 0;
  if (type === "b" && (entryNorm === queryNorm || entryNorm.startsWith(`${queryNorm} `))) return named ? 1 : 0;
  if (type === "b" && rangeAddressHit(entryNorm, queryNorm)) return named ? 2 : 1;
  if (type === "b" && matchesQuery(entryNorm, queryNorm)) return named ? 3 : 2;
  if (type === "c" || type === "o") return named ? 4 : 3;
  return 5;
}

/** Higher when a query token uses more of the indexed word, so "locust" beats "lo". */
export function matchSpecificity(entryNorm, queryNorm) {
  const query = String(queryNorm || "").split(" ").filter(Boolean);
  const entry = String(entryNorm || "").split(" ").filter(Boolean);
  let score = 0;
  for (const [index, token] of query.entries()) {
    const prefix = prefixAllowed(token, index, query.length);
    let best = 0;
    for (const part of entry) {
      if (!tokenCovers(part, token, prefix)) continue;
      best = Math.max(best, part === token ? 100 + part.length : part.length);
    }
    score += best;
  }
  return score;
}

function rangeAddressHit(entryNorm, queryNorm) {
  const query = queryNorm.split(" ").filter(Boolean);
  const entry = entryNorm.split(" ").filter(Boolean);
  const queryNumber = query.find((token) => /^\d+$/.test(token));
  const entryRange = entry.map(houseRange).find(Boolean);
  if (!queryNumber || !entryRange) return false;
  const number = Number(queryNumber);
  if (!numberInHouseRange(number, entryRange)) return false;
  return query.every((token, index) => {
    if (/^\d+$/.test(token)) return entry.some((part) => tokenCovers(part, token, prefixAllowed(token, index, query.length)));
    return entry.some((part) => tokenCovers(part, token, prefixAllowed(token, index, query.length)));
  });
}

const INDEX_SKIP = new Set(["of", "the", "and", "for", "to", "at", "in", "on", "by", ...SHARD_SKIP]);

/** Shards that should hold this text so a query for any significant word can load it. */
export function indexShards(norm) {
  const keys = new Set();
  const words = String(norm || "").split(" ").filter(Boolean);
  for (const word of words) {
    if (!/^[a-z]/.test(word) || word.length < 3 || INDEX_SKIP.has(word)) continue;
    keys.add(word[0]);
  }
  if (!keys.size) keys.add(shardFor(norm));
  return [...keys];
}
