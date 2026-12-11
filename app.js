// Your Trip Planner: app state and start-up.

const App = { trip: null };

function defaultSettings() {
  const start = addDays(new Date(), 7);
  return {
    name: "",
    city: null,
    startDate: toDateInput(start),
    endDate: toDateInput(addDays(start, 2)),
    adults: 2,
    children: 0,
    hotel: null,
    useHotel: true,
    dayStart: "09:00",
    dayEnd: "19:00",
    pace: "normal",
    lunch: { enabled: true, start: "13:00", duration: 60 },
    currency: "TRY",
    transport: {
      mode: "transit",
      maxWalkKm: 1.5,
      transitFare: 0,
      taxiBase: 0,
      taxiPerKm: 0,
      carPerKm: 0,
    },
    budget: 0,
    foodPerPersonPerDay: 0,
    interests: ["history", "museums", "viewpoints"],
    autoFill: true,
  };
}

// Keeps one entry in trip.days per travel date. Places on removed days go to "Saved for later".
function syncDays(trip) {
  const count = dayCount(trip.settings);
  while (trip.days.length < count) trip.days.push({ stops: [] });
  while (trip.days.length > count) trip.saved.push(...trip.days.pop().stops);
}

function startNewTrip() {
  Wizard.open(defaultSettings(), {
    onFinish: (settings) => {
      App.trip = { version: 1, settings, days: [], saved: [] };
      syncDays(App.trip);
      Planner.reset();
      Planner.show();
      if (settings.autoFill) Planner.autoFill();
    },
    onCancel: App.trip ? () => Planner.show() : null,
  });
}

function editTripDetails() {
  Wizard.open(App.trip.settings, {
    startStep: Wizard.stepCount() - 1,
    finishLabel: "Save changes",
    onFinish: (settings) => {
      App.trip.settings = settings;
      syncDays(App.trip);
      Planner.show();
    },
    onCancel: () => Planner.show(),
  });
}

document.addEventListener("DOMContentLoaded", () => {
  document.getElementById("btn-edit-trip").addEventListener("click", editTripDetails);
  document.getElementById("btn-export").addEventListener("click", () => exportTrip(App.trip));
  document.getElementById("btn-new-trip").addEventListener("click", () => {
    if (confirm("Start a new trip? Your current plan will be replaced. Export it first if you want to keep it.")) {
      startNewTrip();
    }
  });
  document.getElementById("import-file").addEventListener("change", async (event) => {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    try {
      App.trip = await importTrip(file);
      syncDays(App.trip);
      Planner.reset();
      Planner.show();
    } catch (error) {
      alert(error.message);
    }
  });

  const saved = loadTrip();
  if (saved && saved.settings && saved.settings.city) {
    App.trip = { saved: [], ...saved };
    syncDays(App.trip);
    Planner.show();
  } else {
    startNewTrip();
  }
});
