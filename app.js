// Trip Planner: plan logic and map

const DAY_START = 9 * 60; // 09:00, in minutes from midnight
const DAY_END = 20 * 60; // 20:00
const DAY_COLORS = ["#2f5d50", "#c0583a", "#3a6ea5", "#8a5fb0", "#b08a2e", "#2e8a8a", "#a33a6b"];

let places = [];
let map = null;
let routeLayer = null;

async function loadPlaces() {
  const response = await fetch("data/places.json");
  places = await response.json();
}

// Straight-line distance in km between two lat/lng points.
function distanceKm(a, b) {
  const R = 6371;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Rough travel time estimate: walking for short hops, transit-like speed for longer ones.
function travelMinutes(a, b) {
  const km = distanceKm(a, b);
  const kmh = km > 2 ? 15 : 4;
  return Math.round((km / kmh) * 60);
}

function formatTime(minutes) {
  const h = String(Math.floor(minutes / 60)).padStart(2, "0");
  const m = String(minutes % 60).padStart(2, "0");
  return `${h}:${m}`;
}

// Builds a plan where each place is used at most once across all days.
// Each day starts from the first unused place, then keeps adding the nearest
// affordable place that still fits before the end of the day.
function buildPlan(city, days, budget) {
  const unused = places.filter((p) => p.city === city);
  let remainingBudget = budget;
  const plan = [];

  for (let d = 1; d <= days; d++) {
    const items = [];
    let current = null;
    let time = DAY_START;

    while (true) {
      const affordable = unused.filter((p) => p.price_try <= remainingBudget);

      let next = null;
      let nextArrival = 0;
      let nextTravel = 0;

      for (const candidate of affordable) {
        const travel = current ? travelMinutes(current, candidate) : 0;
        const arrival = time + travel;
        const end = arrival + candidate.duration_min;
        if (end > DAY_END) continue;

        // Prefer the nearest candidate to the current location.
        const score = travel;
        if (next === null || score < nextTravel) {
          next = candidate;
          nextArrival = arrival;
          nextTravel = travel;
        }
      }

      if (!next) break;

      items.push({
        place: next,
        travel: nextTravel,
        start: nextArrival,
        end: nextArrival + next.duration_min,
      });

      unused.splice(unused.indexOf(next), 1);
      remainingBudget -= next.price_try;
      time = nextArrival + next.duration_min;
      current = next;
    }

    const cost = items.reduce((sum, item) => sum + item.place.price_try, 0);
    plan.push({ day: d, items, cost });
  }

  return { days: plan, budget, spent: budget - remainingBudget };
}

function renderPlan(plan) {
  const section = document.getElementById("itinerary");
  section.innerHTML = "";

  const remaining = plan.budget - plan.spent;
  const summary = document.createElement("div");
  summary.className = "summary";
  summary.innerHTML = `<strong>Total spent:</strong> ${plan.spent} TRY &middot; <strong>Remaining:</strong> ${remaining} TRY`;
  section.appendChild(summary);

  plan.days.forEach((day, index) => {
    const div = document.createElement("div");
    div.className = "day";
    div.style.borderLeftColor = DAY_COLORS[index % DAY_COLORS.length];

    const sightseeingMin = day.items.reduce((sum, item) => sum + item.place.duration_min, 0);
    const travelMin = day.items.reduce((sum, item) => sum + item.travel, 0);

    const rows = day.items
      .map(
        (item) => `
          ${item.travel > 0 ? `<li class="travel">+ ${item.travel} min travel</li>` : ""}
          <li>
            <span class="time">${formatTime(item.start)} &ndash; ${formatTime(item.end)}</span>
            ${item.place.name}
            <span class="price">${item.place.price_try} TRY</span>
          </li>`
      )
      .join("");

    div.innerHTML = `
      <h2>Day ${day.day}</h2>
      <p class="meta">${day.items.length} places &middot; ${sightseeingMin} min sightseeing &middot; ${travelMin} min travel &middot; ${day.cost} TRY</p>
      <ul>${rows || "<li>No matching places fit this day.</li>"}</ul>`;
    section.appendChild(div);
  });
}

function renderMap(plan) {
  if (!map) {
    map = L.map("map").setView([41.0082, 28.9784], 12);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap",
    }).addTo(map);
  }

  if (routeLayer) routeLayer.remove();
  routeLayer = L.layerGroup().addTo(map);

  const allPoints = [];

  plan.days.forEach((day, index) => {
    const color = DAY_COLORS[index % DAY_COLORS.length];
    const points = day.items.map((item) => [item.place.lat, item.place.lng]);

    if (points.length > 1) {
      L.polyline(points, { color, weight: 4, opacity: 0.8 }).addTo(routeLayer);
    }

    day.items.forEach((item, i) => {
      const marker = L.circleMarker([item.place.lat, item.place.lng], {
        radius: 8,
        color,
        fillColor: color,
        fillOpacity: 0.9,
      });
      marker.bindPopup(
        `<strong>Day ${day.day}, stop ${i + 1}</strong><br>${item.place.name}<br>${formatTime(item.start)} &ndash; ${formatTime(item.end)}`
      );
      marker.addTo(routeLayer);
      allPoints.push([item.place.lat, item.place.lng]);
    });
  });

  if (allPoints.length > 0) {
    map.fitBounds(allPoints, { padding: [30, 30] });
  }
}

document.getElementById("plan-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const city = document.getElementById("city").value;
  const days = Number(document.getElementById("days").value);
  const budget = Number(document.getElementById("budget").value);

  const plan = buildPlan(city, days, budget);
  renderPlan(plan);
  renderMap(plan);
  localStorage.setItem("lastPlan", JSON.stringify(plan));
});

loadPlaces();
