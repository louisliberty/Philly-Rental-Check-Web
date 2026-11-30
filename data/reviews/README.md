# Approved tenant reviews

This directory is the only place reviews live. There is no database.

Do not commit sample, test, or fictional reviews. A JSON file in this folder is published on the next site build if it validates.

## Fields

| Field | Required | Notes |
| --- | --- | --- |
| `addressSlug` | yes | Slug from the building URL, such as `1234-n-broad-st` |
| `verified` | yes | Must be `true`. Set this only after proof of tenancy has been checked. |
| `text` | yes | The tenant's own words, 20 to 4000 characters. |
| `ratings` | yes | Integers 1 through 5 for `maintenance`, `responsiveness`, `pests`, `heatHotWater`, `depositReturn`, `noise`, and `value`. |
| `tenancyStart` | yes | `YYYY` or `YYYY-MM` |
| `tenancyEnd` | no | `YYYY` or `YYYY-MM`. Omit if the tenancy is current. |
| `published` | no | `YYYY-MM-DD` date the import pull request was opened. The review goes live when that pull request is merged. |
| `submissionId` | no | Tally submission id. Used to avoid importing the same submission twice. |
| `submittedAt` | no | `YYYY-MM-DD` from Tally. |
| `address` | no | Street address copied from the form. Not an email address. |

Do not put an email, a person’s name, a unit number, or a proof-of-tenancy file or URL in these files. Tenancy dates are years only (`YYYY`), even if the form collected a full date.

Proof of tenancy stays in Tally. Do not commit photos of IDs or leases.

If the building has no page yet, add its license address to `data/include-addresses.txt` so the next build publishes it, then use that page's slug here.

The site shows an aggregate rating only when at least one valid file points at that building.
