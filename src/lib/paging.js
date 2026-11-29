import { siteConfig } from "../../site.config.mjs";

export const PAGE_SIZE = siteConfig.listPageSize;

export function pageCount(count) {
  return Math.max(1, Math.ceil((count || 0) / PAGE_SIZE));
}

export function slicePage(items, page) {
  const current = Math.max(1, Number(page) || 1);
  const start = (current - 1) * PAGE_SIZE;
  return items.slice(start, start + PAGE_SIZE);
}

export function numberedPaths(records, { includeFirst }) {
  const paths = [];
  for (const record of records) {
    const pages = pageCount(record.cards?.length || record.addresses?.length || 0);
    for (let page = 1; page <= pages; page += 1) {
      if (page === 1 && !includeFirst) continue;
      if (page > 1 && includeFirst) continue;
      paths.push({ record, page, pages });
    }
  }
  return paths;
}
