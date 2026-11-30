# Philly Rental Check

Static website for Philadelphia renters to check a building, a landlord, and a property manager before signing a lease. Pages are plain HTML built from City of Philadelphia open data. There is no database and no Supabase.

Search runs in the browser. Every fact on a page is in the HTML, so the site still reads with JavaScript turned off.

## Go live on GitHub Pages

The workflow deploys with the official GitHub Pages artifact actions (`actions/upload-pages-artifact` and `actions/deploy-pages`). Generated HTML is not committed.

1. Merge this project to `main`.
2. On GitHub, open **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**.
3. Open the **Actions** tab, select **Refresh data and deploy**, and click **Run workflow**. The push to `main` may already have started a run. If that run failed because Pages was not enabled yet, run the workflow again after step 2.
4. When the deploy job is green, the site is at `https://louisliberty.github.io/Philly-Rental-Check-Web/`.

The nightly job is `.github/workflows/pages.yml`. It runs on every push to `main`, every day at 09:15 UTC, and whenever you start it by hand. Pull requests build and test, and they do not deploy.

## Custom domain

`CNAME.example` is a placeholder and is not used by GitHub Pages. Canonical URLs, the sitemap, and `robots.txt` all use `SITE_URL` from `site.config.mjs` (or the `SITE_URL` environment variable).

1. Set `customDomain` in `site.config.mjs` to the bare hostname (`phillyrentalcheck.com`), or set the Actions variable `CUSTOM_DOMAIN` to that hostname. Copy `CNAME.example` to `CNAME` only if you are not letting the build write it.
2. Leave `BASE_PATH` unset so the build uses `/`.
3. The build writes a `CNAME` file into the Pages artifact.
4. In **Settings → Pages → Custom domain**, enter the same hostname and follow GitHub’s DNS instructions (an `A`/`AAAA` record or a `www` `CNAME` to `louisliberty.github.io`).
5. Run the workflow again.

`SITE_URL` and `BASE_PATH` override the derived URL if you need a one-off preview. With no custom domain, the project-site base path is `/Philly-Rental-Check-Web`.

## Review form

Reviews are not stored in a database. Set the form URL in one place:

- `reviewFormUrl` in `site.config.mjs`, or
- the `REVIEW_FORM_URL` environment variable (repository variable on the Actions job is enough).

The default in `site.config.mjs` is a Tally placeholder (`https://tally.so/r/PLACEHOLDER`). The Pages workflow passes these **Actions repository variables** (Settings → Secrets and variables → Actions → Variables, not Secrets) into the build step:

- `REVIEW_FORM_URL` — the full form URL. An empty value keeps the placeholder.
- `CUSTOM_DOMAIN` — bare hostname, if you use one.

Save the variable, then run **Refresh data and deploy** again. A run that started before the variable existed will not see it. The build fails if `REVIEW_FORM_URL` is set and the HTML still contains the placeholder.

Every review button uses that URL. The header button “Rate your building” opens the form with no address. Building-page buttons append query parameters so Tally can prefill hidden fields:

`?address=30%20N%2023rd%20St%2C%20Philadelphia%2C%20PA%2019103&slug=30-n-23rd-st`

Tally ignores a parameter that does not match a field. To store the address with the submission:

1. Open the form in Tally and type `/hidden` to insert a Hidden fields block.
2. Add a hidden field named exactly `address`.
3. Add a second hidden field named exactly `slug` if you want the building-page slug (that is the `addressSlug` you put in `data/reviews/`).
4. Publish the form. No site change is required after the field names match.

The form itself is external. This repository only publishes reviews you approve. City license and violation text is never hidden behind the form.

`CONTACT_EMAIL` changes the address on the policy pages. The default is `thelouisliberty@gmail.com`.

## How Louis approves a review

There are no sample reviews in this repo. Do not add fictional ones.

Tally form `0VOzg9` (`https://tally.so/r/0VOzg9`) is pulled in by `.github/workflows/import-reviews.yml`. The Tally API is free on the free plan, so this does not use a Cloudflare Worker. Each completed submission that has not been seen before becomes a pull request.

**Merging the pull request publishes the review. Closing the pull request rejects it.** A publishable file already has `verified: true`. The site only reads files on `main`, so the merge is the approval. Do not commit `verified: false`; the site build rejects those files.

The JSON stores the slug, street address, tenancy years (not the month or day), the seven ratings, the review text, the Tally submission id, and the submitted date. It does not store the email, the name, the unit number, or the proof file. The proof URL is also left out of the pull request body, because Tally file links are signed and do not expire. The body links to the form’s submissions page and says to check the proof there.

### One-time setup

1. In Tally, open the account menu, then **Settings → API keys** (keys start with `tly-`). Create a key and copy it. Tally’s steps are on [the API help page](https://tally.so/help/api).
2. In this repo, open **Settings → Secrets and variables → Actions → Secrets → New repository secret**. Name it `TALLY_API_KEY` and paste the key.
3. Open **Variables → New repository variable**. Name it `TALLY_FORM_ID` and set the value to `0VOzg9`.
4. Open **Settings → Actions → General → Workflow permissions**. Choose **Read and write permissions**, and check **Allow GitHub Actions to create and approve pull requests**. Save.

### Schedule, and running it by hand

The workflow runs Mondays at 13:00 UTC (8:00am Eastern Standard Time, 9:00am Eastern Daylight Time), and whenever you start it.

To run it now: **Actions → Import Tally reviews → Run workflow → Run workflow**. That button uses the workflow file on `main`, so it appears after this change is merged.

To change the schedule, edit the `cron` line in `.github/workflows/import-reviews.yml`. GitHub’s cron is UTC, in five fields: minute, hour, day of month, month, day of week. `0 13 * * 1` means Monday at 13:00 UTC. Merge that edit to `main`.

### What the pull request flags

The body lists anything that should slow you down: no proof file or an empty file, a proof file under 2 KB (often a blank image), a slug with no building page, a slug that does not match the address, a duplicate, review text under 80 characters, text under 20 characters (that pull request has no JSON file, because merging it would break the site build), an unchecked honesty box, and a short list of profanity or accusation words. Flags do not auto-close the pull request. You still choose merge or close.

A visually blank photo that is still a normal-sized file is not detected. Open the submission in Tally and look at it.

### Adding a review by hand

1. Check the proof off GitHub. Do not commit it.
2. Add `data/reviews/<slug>.json` with `verified: true` and the fields in `data/reviews/README.md`.
3. Push to `main`. The site rebuilds and shows the review, including `AggregateRating`, only on that building.

## Nightly refresh

`pages.yml` checks out the repo, runs the unit tests, runs `npm run data` (live Carto queries), runs `astro build`, uploads `dist`, and deploys. `DATA_REFRESH=1` skips the local fetch cache. A failed run leaves the previous GitHub Pages deploy in place.

The data script reads:

| Table | What it is used for |
| --- | --- |
| `business_licenses` | Active `licensetype = 'Rental'` rows: address, license number, status, issue and expiration dates, units, legal name, business name, OPA owner, license contact |
| `opa_properties_public` | Owner, category, building type, year built, ZIP, stories, zoning, assessed market value. Join key: `parcel_number = opa_account_num` |
| `violations` | `violationcode`, `violationcodetitle`, violation status, case status, violation and case dates, `mostrecentinvestigation` |

Violation titles are on the current `violations` table, so pages can say what a violation is. The legacy `li_violations` table is not copied. Case open/closed state and the latest inspection time come from columns on `violations`, so `case_investigations` is not fetched separately.

Open cases are kept at any age. Other violations are kept from a lookback window (`violationLookbackYears`, default 4). Each building page stores at most 40 lines and shows the total.

## Page-count cap

GitHub Pages artifacts must stay under 1 GB. Publishing every active rental address (about 94,000) with violation text would press that limit and would mostly be single-family rentals.

`maxBuildingPages` in `site.config.mjs` defaults to **15000**. Override it with `MAX_BUILDING_PAGES`.

City queries are paginated, retried, and limited to 90 seconds each. If the parcel queries for OPA or violations still fail, the fetch retries at half the page cap, then half again, down to 2,500 buildings, and records that reduction in the build.

Within the cap, the build keeps addresses in this order:

1. Addresses listed in `data/include-addresses.txt`, and any building that already has an approved review.
2. Licenses that name PMC, OCF, a legal/owner name starting with `POST `, or Alterra.
3. Buildings with 3 or more units.
4. Any building with an open L&I case.
5. Buildings whose rental license expired in the last five years, and multi-family or apartment parcels with no rental license. These come ahead of small active-license buildings that have no violations.
6. Two-unit buildings in the Penn, Drexel, or Temple ZIP corridors (19104, 19122, 19121, 19133).
7. Remaining two-unit buildings, then other licensed rentals, if the cap still has room.

Owner-occupied single-family homes are not published. Pure hotel and pure assisted-living licenses are not published. A building with no active license still gets a page when its rental license expired in the last five years, or when the assessment record calls it multi-family or an apartment. The page says the City shows no active rental license and, when the record has one, the last expiration date.

Company hubs are created for matched brand names, and for other company legal names or named agents with at least 4 buildings or 40 units (`minPortfolioBuildings`, `minPortfolioUnits`). “Highest open violations per unit” only includes groups with at least 2 buildings and 30 units. That list is arithmetic on City records. It is not an opinion.

Name matching is incomplete on purpose. A manager who is not written on the license, the license contact, or the OPA owner is not added. POST Brothers does not appear as that exact string on the active rental licenses checked while building this project. The POST page is only licensees whose public name starts with `POST `.

## Local development

```bash
npm ci
npm test
npm run data    # writes src/data/generated and the sitemap, robots.txt, llms.txt, search index
npm run build
npm run preview
```

`npm run build:site` fetches, builds, and checks `dist`. The fetch cache in `data/cache/` is gitignored and is reused for 18 hours unless `DATA_REFRESH=1`.

Generated HTML, the search index, and sitemaps are build outputs. Do not commit them.

## Rankings and reviews

- **Top** on the homepage means the most licensed units.
- **Worst** means the most open L&I violations per licensed unit, among portfolios large enough to measure. The pages say that in plain language.
- Reviews ship as zero files. Stars and `AggregateRating` appear only after a real verified file is added.
