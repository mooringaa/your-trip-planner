// Trip Planner: plan logic and map
let places = [];
let map = null;
let markersLayer = null;

async function loadPlaces() {
  const response = await fetch("data/places.json");
  places = await response.json();
}

// For each day, pick places in order while respecting the time and budget limits.
function buildPlan(city, days, budget) {
  const pool = places.filter((p) => p.city === city);
  const plan = [];
  let remainingBudget = budget;

  for (let d = 1; d <= days; d++) {
    const dayPlaces = [];
    let minutesLeft = 480; // 8 hours per day

    for (const place of pool) {
      if (dayPlaces.includes(place)) continue;
      if (place.duration_min > minutesLeft) continue;
      if (place.price_try > remainingBudget) continue;

      dayPlaces.push(place);
      minutesLeft -= place.duration_min;
      remainingBudget -= place.price_try;
    }
    plan.push({ day: d, places: dayPlaces });
  }
  return plan;
}

function renderPlan(plan) {
  const section = document.getElementById("itinerary");
  section.innerHTML = "";

  plan.forEach((day) => {
    const div = document.createElement("div");
    div.className = "day";
    const items = day.places.map((p) => `<li>${p.name} (${p.duration_min} min)</li>`).join("");
    div.innerHTML = `<h2>Day ${day.day}</h2><ul>${items || "<li>No matching places found</li>"}</ul>`;
    section.appendChild(div);
  });
}

function renderMap(plan) {
  if (!map) {
    map = L.map("map").setView([41.0082, 28.9784], 13);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap",
    }).addTo(map);
  }
  if (markersLayer) markersLayer.clearLayers();
  else markersLayer = L.layerGroup().addTo(map);

  plan.forEach((day) =>
    day.places.forEach((p) => L.marker([p.lat, p.lng]).bindPopup(p.name).addTo(markersLayer))
  );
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
