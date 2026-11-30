# Internal notes

These notes are not published on the site.

## Policies

The public policy pages are starter wording for a lawyer to review. They have not been reviewed by an attorney.

Proof of tenancy stays in Tally. Do not commit photos, IDs, or leases. The import job writes only the public review fields.

A review file lives in `data/reviews/` and is published on the next site build after it is merged to `main`. `verified` must be true or the build stops.

If a building is outside the page cap, add its license address to `data/include-addresses.txt`.

## Owner names

The OPA `owner_1` field in `opa_properties_public` is 40 characters. Names such as "TRUSTEES OF THE UNIVERSIT" and "TERMINAL PROPERTY OWNER L" are cut off in the city extract, not by a slice in this repository. The build prefers a longer license legal name when one name is a prefix of the other, repairs leftover stems (`PROPERT`, `UNIVERSIT`, `PHILADELPH`), drops a dangling final letter left from a cut `LP`/`LLC`, and `data/entity-aliases.json` merges known variants of Penn, Temple, and North East Apts.

Personal names are not shown. Organization detection looks for words such as LLC, LP, Inc, Trust, University, Authority, and Association.

## Licenses that are not active

`business_licenses` is filtered to `licensetype = Rental`. Active rows are cached in `licenses.json`. Rows with `licensestatus <> 'Active'` and `expirationdate` within five years are cached in `licenses-inactive-5y.json`. Apartment and multi-family parcels with no rental license come from `opa_properties_public` (`opa-apartments.json`) and are joined on `parcel_number`, not on the address string. Violations attach when `opa_account_num` matches or the violation address normalizes to the building, including each same-side number in a printed range such as 1500-14.

## Open violations

A violation is open only when its own status is open, or when that status is blank and the case is still in violation. A complied violation is never counted as open, even if the case status still says in violation.
