// Saving the trip in the browser, plus export and import as a JSON file.

const STORAGE_KEY = "yourTripPlanner.trip";

function loadTrip() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveTrip(trip) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(trip));
  } catch {
    // Storage can be full or disabled; the planner keeps working in memory.
  }
}

function clearTrip() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing to clear.
  }
}

function exportTrip(trip) {
  const blob = new Blob([JSON.stringify(trip, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const safeName = (trip.settings.name || "trip").replace(/[^a-z0-9]+/gi, "-").toLowerCase();
  link.href = url;
  link.download = `${safeName}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

async function importTrip(file) {
  const trip = JSON.parse(await file.text());
  if (!trip || !trip.settings || !Array.isArray(trip.days)) {
    throw new Error("This file is not a trip exported from Your Trip Planner.");
  }
  trip.saved = Array.isArray(trip.saved) ? trip.saved : [];
  return trip;
}
