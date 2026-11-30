import { RATING_LABELS, overallRating, summarizeReviews } from "./reviews.mjs";

export function breadcrumbNode(items) {
  return {
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      ...(item.url ? { item: item.url } : {}),
    })),
  };
}

export function homeGraph({ siteUrl, searchUrl, description }) {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        name: "Philly Rental Check",
        url: siteUrl,
        description,
      },
      {
        "@type": "WebSite",
        name: "Philly Rental Check",
        url: siteUrl,
        description,
        potentialAction: {
          "@type": "SearchAction",
          target: {
            "@type": "EntryPoint",
            urlTemplate: searchUrl,
          },
          "query-input": "required name=search_term_string",
        },
      },
    ],
  };
}

/**
 * ApartmentComplex when the license records 3 or more units, otherwise Place.
 * AggregateRating is added only when verified reviews were passed in.
 */
export function buildingGraph({ building, reviews, pageUrl, breadcrumbs, dateModified }) {
  const summary = summarizeReviews(reviews);
  const place = {
    "@type": building.units >= 3 ? "ApartmentComplex" : "Place",
    name: building.leadAddress || building.address,
    url: pageUrl,
    dateModified,
    address: {
      "@type": "PostalAddress",
      streetAddress: building.address,
      addressLocality: "Philadelphia",
      addressRegion: "PA",
      postalCode: building.zip || undefined,
      addressCountry: "US",
    },
  };
  if (building.marketingName) place.alternateName = building.marketingName;
  if (building.units) {
    place.numberOfAccommodationUnits = { "@type": "QuantitativeValue", value: building.units };
  }
  if (building.yearBuilt) {
    const year = Number(building.yearBuilt);
    place.yearBuilt = Number.isFinite(year) ? year : building.yearBuilt;
  }
  if (building.lat && building.lng) {
    place.geo = { "@type": "GeoCoordinates", latitude: building.lat, longitude: building.lng };
  }
  if (building.owner && building.ownerSlug) {
    place.landlord = {
      "@type": "Organization",
      name: building.owner,
      url: building.ownerHubUrl || undefined,
    };
  }
  if (summary) {
    place.aggregateRating = {
      "@type": "AggregateRating",
      ratingValue: summary.overall,
      reviewCount: summary.count,
      bestRating: 5,
      worstRating: 1,
    };
    place.review = reviews.map((review) => ({
      "@type": "Review",
      author: { "@type": "Person", name: "Verified tenant" },
      reviewBody: review.text,
      ...(review.published ? { datePublished: review.published } : {}),
      reviewRating: {
        "@type": "Rating",
        ratingValue: overallRating(review.ratings),
        bestRating: 5,
        worstRating: 1,
      },
      additionalProperty: Object.entries(review.ratings).map(([key, value]) => ({
        "@type": "PropertyValue",
        name: RATING_LABELS[key] || key,
        value,
      })),
    }));
  }
  return {
    "@context": "https://schema.org",
    "@graph": [place, breadcrumbNode(breadcrumbs)],
  };
}

export function organizationGraph({ name, url, description, dateModified, buildings = [] }) {
  return {
    "@type": "Organization",
    name,
    url,
    description,
    dateModified,
    areaServed: { "@type": "City", name: "Philadelphia" },
    subjectOf: {
      "@type": "ItemList",
      itemListElement: buildings.slice(0, 50).map((item, index) => ({
        "@type": "ListItem",
        position: index + 1,
        name: item.address,
        url: item.url,
      })),
    },
  };
}

export function collectionGraph({ name, url, description, dateModified, buildings = [] }) {
  return {
    "@type": "CollectionPage",
    name,
    url,
    description,
    dateModified,
    mainEntity: {
      "@type": "ItemList",
      itemListElement: buildings.map((item, index) => ({
        "@type": "ListItem",
        position: index + 1,
        name: item.address,
        url: item.url,
      })),
    },
  };
}

export function jsonLdScript(value) {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}
