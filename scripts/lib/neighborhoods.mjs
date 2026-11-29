/**
 * ZIP → neighborhood. One ZIP belongs to one neighborhood so building pages
 * do not claim two official areas. The mapping is approximate: Philadelphia
 * ZIPs cross real neighborhood boundaries. That limitation is stated on the site.
 */
export const NEIGHBORHOODS = [
  { slug: "center-city", name: "Center City", zips: ["19102", "19103", "19106", "19107"], featured: true },
  { slug: "university-city", name: "University City", zips: ["19104"], featured: true },
  { slug: "fishtown", name: "Fishtown", zips: ["19125"], featured: true },
  { slug: "northern-liberties", name: "Northern Liberties", zips: ["19123"], featured: true },
  { slug: "fairmount", name: "Fairmount & Spring Garden", zips: ["19130"], featured: true },
  { slug: "graduate-hospital", name: "Graduate Hospital & Point Breeze", zips: ["19146"], featured: true },
  { slug: "bella-vista", name: "Bella Vista & Queen Village", zips: ["19147"], featured: true },
  { slug: "passyunk", name: "East Passyunk & Whitman", zips: ["19148"], featured: true },
  { slug: "west-passyunk", name: "West Passyunk & Newbold", zips: ["19145"], featured: false },
  { slug: "temple-north-central", name: "Temple & North Central", zips: ["19122"], featured: true },
  { slug: "brewerytown", name: "Brewerytown & Strawberry Mansion", zips: ["19121"], featured: true },
  { slug: "fairhill", name: "Fairhill & West Kensington", zips: ["19133"], featured: false },
  { slug: "kensington", name: "Kensington & Port Richmond", zips: ["19134"], featured: true },
  { slug: "manayunk", name: "Manayunk", zips: ["19127"], featured: true },
  { slug: "roxborough", name: "Roxborough", zips: ["19128"], featured: false },
  { slug: "east-falls", name: "East Falls", zips: ["19129"], featured: false },
  { slug: "germantown", name: "Germantown", zips: ["19144", "19138"], featured: true },
  { slug: "chestnut-hill", name: "Chestnut Hill", zips: ["19118"], featured: false },
  { slug: "mount-airy", name: "Mount Airy", zips: ["19119"], featured: false },
  { slug: "west-philadelphia", name: "West Philadelphia", zips: ["19139"], featured: true },
  { slug: "cedar-park", name: "Cedar Park & Kingsessing", zips: ["19143"], featured: false },
  { slug: "overbrook", name: "Overbrook", zips: ["19151"], featured: false },
  { slug: "wynnefield", name: "Wynnefield", zips: ["19131"], featured: false },
  { slug: "north-philadelphia", name: "North Philadelphia", zips: ["19132", "19140"], featured: false },
  { slug: "logan", name: "Logan", zips: ["19141"], featured: false },
  { slug: "olney", name: "Olney", zips: ["19120"], featured: false },
  { slug: "frankford", name: "Frankford", zips: ["19124"], featured: false },
  { slug: "mayfair", name: "Mayfair & Oxford Circle", zips: ["19149"], featured: false },
  {
    slug: "northeast",
    name: "Northeast Philadelphia",
    zips: ["19111", "19114", "19115", "19116", "19135", "19136", "19137", "19152", "19154"],
    featured: false,
  },
  { slug: "southwest", name: "Southwest Philadelphia", zips: ["19142", "19153"], featured: false },
  { slug: "oak-lane", name: "Oak Lane", zips: ["19126", "19150"], featured: false },
  { slug: "other", name: "Other Philadelphia ZIP codes", zips: [], featured: false },
];

const BY_ZIP = new Map();
for (const neighborhood of NEIGHBORHOODS) {
  for (const zip of neighborhood.zips) BY_ZIP.set(zip, neighborhood);
}

export function neighborhoodForZip(zip) {
  return BY_ZIP.get(zip) || NEIGHBORHOODS.find((item) => item.slug === "other");
}

export const TEMPLE_ZIPS = new Set(["19122", "19121", "19133"]);

/** Streets used to separate a Drexel / Powelton / Mantua slice from the rest of ZIP 19104. */
export const DREXEL_STREETS = new Set([
  "MARKET ST",
  "CHESTNUT ST",
  "LANCASTER AVE",
  "POWELTON AVE",
  "SPRING GARDEN ST",
  "HAMILTON ST",
  "BARING ST",
  "RACE ST",
  "ARCH ST",
  "FILBERT ST",
  "PEARL ST",
  "NATRONA ST",
  "MANTUA AVE",
  "PARRISH ST",
  "POPLAR ST",
  "CAMBRIDGE ST",
  "OGDEN ST",
  "WARREN ST",
  "BRANDYWINE ST",
  "GREEN ST",
  "BROWN ST",
  "WILLOW ST",
  "N 31ST ST",
  "N 32ND ST",
  "N 33RD ST",
  "N 34TH ST",
  "N 35TH ST",
  "N 36TH ST",
  "N 37TH ST",
  "N 38TH ST",
  "31ST ST",
  "32ND ST",
  "33RD ST",
  "34TH ST",
  "35TH ST",
  "36TH ST",
  "SASSAFRAS ST",
  "SUMMER ST",
  "WINTER ST",
  "BOUCHER ST",
  "ALTER ST",
  "PRESTON ST",
  "HUTTON ST",
  "UNION ST",
]);

export function inStudentCorridor(zip) {
  return zip === "19104" || TEMPLE_ZIPS.has(zip);
}

export function inDrexelArea(zip, streetKey) {
  return zip === "19104" && DREXEL_STREETS.has(streetKey);
}

export const CORRIDORS = [
  {
    slug: "university-city",
    name: "Penn & University City",
    h1: "Off-Campus Housing in University City",
    title: "University City & Penn Off-Campus Apartments | Licenses & Violations",
    description:
      "Off campus housing near Penn and University City apartments: active Philadelphia rental licenses, owners, and L&I violations for published buildings in ZIP 19104.",
    zips: ["19104"],
  },
  {
    slug: "drexel",
    name: "Drexel off-campus",
    h1: "Drexel Off-Campus Housing in University City",
    title: "Drexel Off-Campus Housing | University City Licenses & Violations",
    description:
      "Licensed rentals on Powelton, Mantua, Market, Lancaster, and nearby streets in ZIP 19104, the area Drexel students usually search. Other University City buildings are on the Penn and University City page.",
    zips: ["19104"],
  },
  {
    slug: "temple",
    name: "Temple off-campus",
    h1: "Off-Campus Housing Near Temple",
    title: "Off Campus Housing Temple | Licensed Rentals & L&I Violations",
    description:
      "Off campus housing Temple reviews start with the public record. Active rental licenses, owners, and L&I violations for published buildings in ZIPs 19122, 19121, and 19133.",
    zips: ["19122", "19121", "19133"],
  },
];
