import {
  entrySearchText,
  matchSpecificity,
  matchesQuery,
  missingAddressLinks,
  normalizeSearch,
  numberOnlyQuery,
  rankHit,
  selectResults,
  shardFor,
  streetToken,
} from "./search-normalize.js";

const input = document.querySelector("[data-search]");
const out = document.querySelector("[data-results]");
if (input && out) {
  const base = document.documentElement.getAttribute("data-base") || "/";
  const formUrl = document.documentElement.getAttribute("data-review-form") || "https://tally.so/r/0VOzg9";
  const cache = new Map();

  function loadShard(key) {
    if (!cache.has(key)) {
      cache.set(
        key,
        fetch(`${base}search/${key}.json`).then((response) => (response.ok ? response.json() : [])),
      );
    }
    return cache.get(key);
  }

  function resultHref(row) {
    const kind = row[0] === "c" ? "company" : row[0] === "o" ? "owner" : "building";
    return `${base}${kind}/${row[1]}/`;
  }

  const RESULT_LIMIT = 12;

  function keepTyping() {
    out.replaceChildren();
    const note = document.createElement("p");
    note.className = "note";
    note.textContent = "Keep typing the street name";
    out.append(note);
  }

  function emptyState(query) {
    out.replaceChildren();
    const links = missingAddressLinks(formUrl, query);
    const note = document.createElement("p");
    note.className = "note";
    note.textContent = links.message;
    const actions = document.createElement("p");
    actions.className = "cta";
    const review = document.createElement("a");
    review.className = "button review-cta";
    review.href = links.review;
    review.rel = "noopener noreferrer";
    review.textContent = "Review this address anyway";
    const atlas = document.createElement("a");
    atlas.href = links.atlas;
    atlas.rel = "noopener noreferrer";
    atlas.textContent = "Check it on the City's Atlas";
    const notify = document.createElement("a");
    notify.href = links.notify;
    notify.rel = "noopener noreferrer";
    notify.textContent = "Get notified when we add it";
    actions.append(review, document.createTextNode(" "), atlas);
    const small = document.createElement("p");
    small.className = "fine";
    small.append(notify);
    out.append(note, actions, small);
  }

  function render(rows) {
    out.replaceChildren();
    const list = document.createElement("ul");
    list.className = "results";
    rows.forEach((row) => {
      const item = document.createElement("li");
      const link = document.createElement("a");
      link.href = resultHref(row);
      link.textContent = row[2];
      item.append(link);
      list.append(item);
    });
    out.append(list);
  }

  let timer = 0;
  async function run() {
    const typed = input.value.trim();
    const query = normalizeSearch(typed);
    if (query.length < 2) {
      out.replaceChildren();
      return;
    }
    try {
      const data = await loadShard(shardFor(query));
      const hits = selectResults(
        data
          .map((row) => {
            const norm = normalizeSearch(entrySearchText(row));
            return {
              row,
              label: row[2],
              street: streetToken(norm, query),
              rank: rankHit(row[0], norm, query),
              specificity: matchSpecificity(norm, query),
              units: Number(row[4]) || 0,
              matches: matchesQuery(norm, query),
            };
          })
          .filter((item) => item.matches),
        RESULT_LIMIT,
      ).map((item) => item.row);
      if (hits.length) render(hits);
      else if (numberOnlyQuery(query)) keepTyping();
      else emptyState(typed);
    } catch {
      out.replaceChildren();
      const fail = document.createElement("p");
      fail.className = "note";
      fail.textContent = "The search index did not load. The links below still work.";
      out.append(fail);
    }
  }

  input.addEventListener("focus", () => {
    const query = normalizeSearch(input.value);
    if (query) loadShard(shardFor(query));
  });
  input.addEventListener("input", () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(run, 220);
  });
  const initial = new URLSearchParams(window.location.search).get("q");
  if (initial) {
    input.value = initial;
    run();
  }
}
