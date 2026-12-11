// Geography: distances, travel estimates, and free OpenStreetMap lookups.

const ROUTE_FACTOR = 1.3; // real streets are longer than a straight line
const SPEEDS_KMH = { walk: 4.5, transit: 20, taxi: 22, car: 25 };
const MODE_OVERHEAD_MIN = { walk: 0, transit: 10, taxi: 5, car: 10 }; // waiting, parking, getting to the stop
const MODE_LABELS = { walk: "Walk", transit: "Public transport", taxi: "Taxi", car: "Drive" };
const MODE_ICONS = { walk: "🚶", transit: "🚇", taxi: "🚕", car: "🚗" };
const GOOGLE_TRAVEL_MODES = { walk: "walking", transit: "transit", taxi: "driving", car: "driving" };

const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";
const OVERPASS_URL = "https://overpass-api.de/api/interpreter";

const INTERESTS = {
  history: {
    label: "History & monuments",
    duration: 60,
    query: ['["historic"~"^(monument|castle|memorial|ruins|archaeological_site|fort|palace|city_gate)$"]'],
    test: (t) => /^(monument|castle|memorial|ruins|archaeological_site|fort|palace|city_gate)$/.test(t.historic || ""),
  },
  museums: {
    label: "Museums & galleries",
    duration: 90,
    query: ['["tourism"~"^(museum|gallery)$"]'],
    test: (t) => /^(museum|gallery)$/.test(t.tourism || ""),
  },
  viewpoints: {
    label: "Viewpoints",
    duration: 30,
    query: ['["tourism"="viewpoint"]'],
    test: (t) => t.tourism === "viewpoint",
  },
  nature: {
    label: "Parks & nature",
    duration: 60,
    query: ['["leisure"~"^(park|garden|nature_reserve)$"]'],
    test: (t) => /^(park|garden|nature_reserve)$/.test(t.leisure || ""),
  },
  religion: {
    label: "Religious sites",
    duration: 30,
    query: ['["amenity"="place_of_worship"]'],
    test: (t) => t.amenity === "place_of_worship",
  },
  shopping: {
    label: "Markets & shopping",
    duration: 60,
    query: ['["amenity"="marketplace"]', '["shop"="mall"]'],
    test: (t) => t.amenity === "marketplace" || t.shop === "mall",
  },
  attractions: {
    label: "Landmarks & attractions",
    duration: 60,
    query: ['["tourism"="attraction"]'],
    test: (t) => t.tourism === "attraction",
  },
};

function haversineKm(a, b) {
  const R = 6371;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function pickMode(km, transport) {
  if (transport.mode === "car") return "car";
  if (km <= transport.maxWalkKm) return "walk";
  return transport.mode === "taxi" ? "taxi" : "transit";
}

function directionsUrl(from, to, mode) {
  const params = new URLSearchParams({
    api: "1",
    origin: `${from.lat},${from.lng}`,
    destination: `${to.lat},${to.lng}`,
    travelmode: GOOGLE_TRAVEL_MODES[mode],
  });
  return `https://www.google.com/maps/dir/?${params}`;
}

// Estimated travel between two points, based on the traveller's own settings.
function estimateLeg(from, to, settings) {
  const km = haversineKm(from, to) * ROUTE_FACTOR;
  const t = settings.transport;
  const people = settings.adults + settings.children;
  const mode = pickMode(km, t);
  const minutes = Math.max(1, Math.round(MODE_OVERHEAD_MIN[mode] + (km / SPEEDS_KMH[mode]) * 60));

  let cost = 0;
  if (mode === "transit") cost = t.transitFare * people;
  if (mode === "taxi") cost = Math.ceil(people / 4) * (t.taxiBase + km * t.taxiPerKm);
  if (mode === "car") cost = km * t.carPerKm;

  return { km, mode, minutes, cost: Math.round(cost * 100) / 100, url: directionsUrl(from, to, mode) };
}

// Place search through OpenStreetMap Nominatim. bbox is [south, north, west, east].
async function searchPlaces(query, bbox) {
  const params = new URLSearchParams({
    q: query,
    format: "jsonv2",
    limit: "8",
    "accept-language": "en",
  });
  if (bbox) {
    params.set("viewbox", `${bbox[2]},${bbox[1]},${bbox[3]},${bbox[0]}`);
    params.set("bounded", "1");
  }
  const response = await fetch(`${NOMINATIM_URL}?${params}`);
  if (!response.ok) throw new Error(`Search failed (${response.status}).`);
  const results = await response.json();
  return results.map((r) => ({
    name: r.name || r.display_name.split(",")[0],
    address: r.display_name,
    lat: Number(r.lat),
    lng: Number(r.lon),
    category: (r.type || r.category || "place").replace(/_/g, " "),
    bbox: r.boundingbox.map(Number),
  }));
}

// Notable places (those with a Wikidata entry) near a point, matching the chosen interests.
async function findSuggestions(center, interestKeys, radiusMeters = 12000) {
  const keys = interestKeys.length ? interestKeys : Object.keys(INTERESTS);
  const parts = keys.flatMap((key) =>
    INTERESTS[key].query.map(
      (filter) => `nwr${filter}["name"]["wikidata"](around:${radiusMeters},${center.lat},${center.lng});`
    )
  );
  const query = `[out:json][timeout:25];(${parts.join("")});out center 150;`;

  const response = await fetch(OVERPASS_URL, {
    method: "POST",
    body: new URLSearchParams({ data: query }),
  });
  if (!response.ok) throw new Error(`Suggestions are unavailable right now (${response.status}).`);
  const data = await response.json();

  const seen = new Set();
  const places = [];
  for (const el of data.elements) {
    const lat = el.lat ?? el.center?.lat;
    const lng = el.lon ?? el.center?.lon;
    const tags = el.tags || {};
    const name = tags["name:en"] || tags.name;
    if (lat == null || !name || seen.has(name)) continue;
    seen.add(name);
    const interest = keys.find((key) => INTERESTS[key].test(tags)) || keys[0];
    places.push({
      name,
      address: [tags["addr:street"], tags["addr:city"]].filter(Boolean).join(", "),
      lat,
      lng,
      category: INTERESTS[interest].label,
      duration: INTERESTS[interest].duration,
      distanceKm: haversineKm(center, { lat, lng }),
    });
  }
  return places.sort((a, b) => a.distanceKm - b.distanceKm).slice(0, 40);
}

function defaultDuration(category) {
  const c = String(category).toLowerCase();
  if (/museum/.test(c)) return 90;
  if (/gallery|palace|castle/.test(c)) return 75;
  if (/viewpoint|worship|mosque|church|religious|memorial|monument/.test(c)) return 30;
  if (/park|garden|nature|market|mall|shopping/.test(c)) return 60;
  if (/restaurant|cafe|food/.test(c)) return 60;
  return 60;
}

// ---------- Restaurants ----------

const CUISINES = {
  local: { label: "Local and traditional", pattern: /regional|local|traditional|turkish|ottoman|anatolian/ },
  kebab: { label: "Kebab and grill", pattern: /kebab|grill|barbecue|steak|meat|doner|kofte|meatball/ },
  seafood: { label: "Fish and seafood", pattern: /seafood|fish/ },
  cafe: { label: "Cafes and brunch", pattern: /breakfast|brunch|coffee|cafe|bakery|pastry|dessert/, amenity: "cafe" },
  street: { label: "Street food and fast food", pattern: /burger|sandwich|street|fast_food|wrap|pide|lahmacun|simit/, amenity: "fast_food" },
  italian: { label: "Pizza and Italian", pattern: /pizza|italian|pasta/ },
  asian: { label: "Asian", pattern: /asian|chinese|japanese|sushi|thai|korean|vietnamese|indian|ramen|noodle/ },
  international: { label: "International", pattern: /international|french|mediterranean|mexican|american|fusion|greek|spanish/ },
};

const DIETS = {
  vegetarian: { label: "Vegetarian", tag: "vegetarian", cuisine: /vegetarian|vegan/ },
  vegan: { label: "Vegan", tag: "vegan", cuisine: /vegan/ },
  halal: { label: "Halal", tag: "halal", cuisine: /halal/ },
  gluten_free: { label: "Gluten-free", tag: "gluten_free", cuisine: /gluten/ },
};

function restaurantMatchesCuisine(r, keys) {
  return keys.some((key) => CUISINES[key].pattern.test(r.cuisine) || (CUISINES[key].amenity && r.amenity === CUISINES[key].amenity));
}

function restaurantMatchesDiet(r, key) {
  return /^(yes|only)$/.test(r.diets[DIETS[key].tag] || "") || DIETS[key].cuisine.test(r.cuisine);
}

function restaurantSuitsMeal(r, meal, prefs) {
  if (meal === "breakfast") {
    return r.amenity === "cafe" || /breakfast|brunch|bakery|pastry|coffee/.test(r.cuisine);
  }
  if (r.amenity === "restaurant") return true;
  if (r.amenity === "fast_food") return prefs.cuisines.includes("street") || prefs.priceLevel === "budget";
  if (r.amenity === "cafe") return prefs.cuisines.includes("cafe") && meal === "lunch";
  return false;
}

// Restaurants and cafes within reach of each day's route. Each route is a list of {lat, lng} points.
async function findRestaurants(routes, radiusMeters) {
  const parts = routes
    .filter((points) => points.length)
    .map((points) => {
      const coords = points.map((p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).join(",");
      return `nwr["amenity"~"^(restaurant|cafe|fast_food)$"]["name"](around:${Math.round(radiusMeters)},${coords});`;
    });
  if (!parts.length) return [];
  const query = `[out:json][timeout:30];(${parts.join("")});out center 4000;`;

  const response = await fetch(OVERPASS_URL, {
    method: "POST",
    body: new URLSearchParams({ data: query }),
  });
  if (!response.ok) throw new Error(`Restaurants are unavailable right now (${response.status}).`);
  const data = await response.json();

  return data.elements
    .map((el) => {
      const tags = el.tags || {};
      const lat = el.lat ?? el.center?.lat;
      const lng = el.lon ?? el.center?.lon;
      if (lat == null) return null;
      const diets = {};
      Object.keys(DIETS).forEach((key) => {
        diets[DIETS[key].tag] = tags[`diet:${DIETS[key].tag}`] || "";
      });
      return {
        id: `${el.type}/${el.id}`,
        name: tags["name:en"] || tags.name,
        lat,
        lng,
        amenity: tags.amenity,
        cuisine: (tags.cuisine || "").toLowerCase(),
        diets,
        hours: tags.opening_hours || "",
        website: tags.website || tags["contact:website"] || "",
      };
    })
    .filter(Boolean);
}

function describeCuisine(r) {
  if (r.cuisine) return r.cuisine.split(";").map((c) => c.trim().replace(/_/g, " ")).join(", ");
  return { cafe: "cafe", fast_food: "fast food", restaurant: "restaurant" }[r.amenity] || "restaurant";
}
