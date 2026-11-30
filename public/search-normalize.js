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

export function tokenCovers(entryToken, queryToken) {
  if (entryToken === queryToken) return true;
  const range = houseRange(entryToken);
  if (!range || !/^\d+$/.test(queryToken)) return false;
  return numberInHouseRange(Number(queryToken), range);
}

export function matchesQuery(entryNorm, queryNorm) {
  const query = String(queryNorm || "").split(" ").filter(Boolean);
  const entry = String(entryNorm || "").split(" ").filter(Boolean);
  if (!query.length || !entry.length) return false;
  return query.every((token) => entry.some((part) => tokenCovers(part, token)));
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

export function rankHit(type, entryNorm, queryNorm) {
  if (type === "b" && entryNorm === queryNorm) return 0;
  if (type === "b" && (entryNorm.startsWith(`${queryNorm} `) || entryNorm === queryNorm || rangeAddressHit(entryNorm, queryNorm))) return 1;
  if (type === "c" || type === "o") return 2;
  return 3;
}

function rangeAddressHit(entryNorm, queryNorm) {
  const query = queryNorm.split(" ").filter(Boolean);
  const entry = entryNorm.split(" ").filter(Boolean);
  const queryNumber = query.find((token) => /^\d+$/.test(token));
  const entryRange = entry.map(houseRange).find(Boolean);
  if (!queryNumber || !entryRange) return false;
  const number = Number(queryNumber);
  if (!numberInHouseRange(number, entryRange)) return false;
  return query.filter((token) => !/^\d+$/.test(token)).every((token) => entry.some((part) => tokenCovers(part, token)));
}
