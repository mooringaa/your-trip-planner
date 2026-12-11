// Step-by-step questions that collect everything the planner needs.

const Wizard = (() => {
  let draft = null;
  let stepIndex = 0;
  let options = {};
  let returnToReview = false;

  const $ = (selector) => document.querySelector(selector);
  const stepRoot = () => $("#wizard-step");

  // Shared search box used for the destination and the accommodation.
  function wireSearch({ input, button, results, bbox, onSelect }) {
    const inputEl = stepRoot().querySelector(input);
    const buttonEl = stepRoot().querySelector(button);
    const resultsEl = stepRoot().querySelector(results);

    async function run() {
      const query = inputEl.value.trim();
      if (!query) return;
      resultsEl.innerHTML = `<p class="muted">Searching…</p>`;
      try {
        const places = await searchPlaces(query, bbox ? bbox() : null);
        if (!places.length) {
          resultsEl.innerHTML = `<p class="muted">No results. Try a different spelling or a nearby landmark.</p>`;
          return;
        }
        resultsEl.innerHTML = places
          .map(
            (p, i) => `
              <button type="button" class="choice" data-index="${i}">
                <strong>${escapeHtml(p.name)}</strong>
                <span>${escapeHtml(p.address)}</span>
              </button>`
          )
          .join("");
        resultsEl.querySelectorAll(".choice").forEach((el) =>
          el.addEventListener("click", () => {
            resultsEl.querySelectorAll(".choice").forEach((c) => c.classList.remove("selected"));
            el.classList.add("selected");
            onSelect(places[Number(el.dataset.index)]);
            setError("");
          })
        );
      } catch (error) {
        resultsEl.innerHTML = `<p class="form-error">${escapeHtml(error.message)} Check your internet connection and try again.</p>`;
      }
    }

    buttonEl.addEventListener("click", run);
    inputEl.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        run();
      }
    });
  }

  function selectedPlaceHtml(place) {
    return `<div class="choice selected static"><strong>${escapeHtml(place.name)}</strong><span>${escapeHtml(place.address)}</span></div>`;
  }

  function numberValue(selector) {
    const value = stepRoot().querySelector(selector).value;
    return value === "" ? NaN : Number(value);
  }

  const steps = [
    {
      title: "Destination",
      render: (s) => `
        <h2>Where are you going?</h2>
        <p class="lead">Search for the city or town you want to visit, then choose the right result.</p>
        <label for="w-city-q">Destination</label>
        <div class="inline-form">
          <input id="w-city-q" type="search" placeholder="e.g. Istanbul" value="${escapeHtml(s.city?.name || "")}">
          <button type="button" id="w-city-search">Search</button>
        </div>
        <div id="w-city-results" class="choice-list">${s.city ? selectedPlaceHtml(s.city) : ""}</div>
        <label for="w-name">Trip name <span class="optional">(optional)</span></label>
        <input id="w-name" type="text" maxlength="60" placeholder="e.g. Long weekend in Istanbul" value="${escapeHtml(s.name)}">`,
      bind: (s) =>
        wireSearch({
          input: "#w-city-q",
          button: "#w-city-search",
          results: "#w-city-results",
          onSelect: (place) => {
            const changed = !s.city || s.city.lat !== place.lat || s.city.lng !== place.lng;
            s.city = { name: place.name, address: place.address, lat: place.lat, lng: place.lng, bbox: place.bbox };
            if (changed) s.hotel = null;
          },
        }),
      read: (s) => {
        s.name = stepRoot().querySelector("#w-name").value.trim();
        if (!s.city) return "Search for your destination and choose one of the results.";
        if (!s.name) s.name = `Trip to ${s.city.name}`;
        return null;
      },
    },
    {
      title: "Dates",
      render: (s) => `
        <h2>When are you travelling?</h2>
        <p class="lead">Each date becomes one day in your plan.</p>
        <div class="field-row">
          <div><label for="w-start">First day</label><input id="w-start" type="date" value="${s.startDate}"></div>
          <div><label for="w-end">Last day</label><input id="w-end" type="date" value="${s.endDate}"></div>
        </div>
        <p class="muted" id="w-days-info"></p>`,
      bind: () => {
        const update = () => {
          const start = stepRoot().querySelector("#w-start").value;
          const end = stepRoot().querySelector("#w-end").value;
          const info = stepRoot().querySelector("#w-days-info");
          if (!start || !end) return (info.textContent = "");
          const days = dayCount({ startDate: start, endDate: end });
          info.textContent = days > 0 ? `That is ${days} ${days === 1 ? "day" : "days"}.` : "";
        };
        stepRoot().querySelectorAll("input").forEach((el) => el.addEventListener("input", update));
        update();
      },
      read: (s) => {
        const start = stepRoot().querySelector("#w-start").value;
        const end = stepRoot().querySelector("#w-end").value;
        if (!start || !end) return "Choose both your first and last day.";
        const days = dayCount({ startDate: start, endDate: end });
        if (days < 1) return "The last day cannot be before the first day.";
        if (days > 21) return "Plans can cover up to 21 days.";
        s.startDate = start;
        s.endDate = end;
        return null;
      },
    },
    {
      title: "Travellers",
      render: (s) => `
        <h2>Who is coming?</h2>
        <p class="lead">This is used for ticket prices, public transport fares, and food costs.</p>
        <div class="field-row">
          <div><label for="w-adults">Adults</label><input id="w-adults" type="number" min="1" max="20" value="${s.adults}"></div>
          <div><label for="w-children">Children</label><input id="w-children" type="number" min="0" max="20" value="${s.children}"></div>
        </div>`,
      read: (s) => {
        const adults = numberValue("#w-adults");
        const children = numberValue("#w-children");
        if (!Number.isInteger(adults) || adults < 1) return "At least one adult is needed.";
        if (!Number.isInteger(children) || children < 0) return "Enter the number of children (0 if none).";
        s.adults = adults;
        s.children = children;
        return null;
      },
    },
    {
      title: "Accommodation",
      render: (s) => `
        <h2>Where are you staying?</h2>
        <p class="lead">If you add your hotel or apartment, each day can start and end there, and travel times include getting back.</p>
        <label for="w-hotel-q">Accommodation <span class="optional">(optional)</span></label>
        <div class="inline-form">
          <input id="w-hotel-q" type="search" placeholder="Hotel name or street address" value="${escapeHtml(s.hotel?.name || "")}">
          <button type="button" id="w-hotel-search">Search</button>
        </div>
        <div id="w-hotel-results" class="choice-list">${s.hotel ? selectedPlaceHtml(s.hotel) : ""}</div>
        ${s.hotel ? `<button type="button" class="link" id="w-hotel-clear">I have not booked yet, remove it</button>` : ""}
        <label class="check">
          <input type="checkbox" id="w-use-hotel" ${s.useHotel ? "checked" : ""}>
          Start and end every day at my accommodation
        </label>`,
      bind: (s) => {
        wireSearch({
          input: "#w-hotel-q",
          button: "#w-hotel-search",
          results: "#w-hotel-results",
          bbox: () => s.city.bbox,
          onSelect: (place) => {
            s.hotel = { name: place.name, address: place.address, lat: place.lat, lng: place.lng };
          },
        });
        stepRoot().querySelector("#w-hotel-clear")?.addEventListener("click", () => {
          s.hotel = null;
          render();
        });
      },
      read: (s) => {
        s.useHotel = stepRoot().querySelector("#w-use-hotel").checked;
        return null;
      },
    },
    {
      title: "Daily rhythm",
      render: (s) => `
        <h2>What does a typical day look like?</h2>
        <p class="lead">The planner uses these times to build each day's schedule and warns you when a day runs too long.</p>
        <div class="field-row">
          <div><label for="w-day-start">Start the day at</label><input id="w-day-start" type="time" value="${s.dayStart}"></div>
          <div><label for="w-day-end">Be done by</label><input id="w-day-end" type="time" value="${s.dayEnd}"></div>
        </div>
        <fieldset>
          <legend>Pace</legend>
          ${Object.entries({
            relaxed: "Plenty of breathing room, 30 minutes between places",
            normal: "A steady pace, 15 minutes between places",
            packed: "See as much as possible, 5 minutes between places",
          })
            .map(
              ([key, text]) => `
              <label class="radio-card">
                <input type="radio" name="w-pace" value="${key}" ${s.pace === key ? "checked" : ""}>
                <span><strong>${PACE_LABELS[key]}</strong><small>${text}</small></span>
              </label>`
            )
            .join("")}
        </fieldset>
        <label class="check"><input type="checkbox" id="w-lunch" ${s.lunch.enabled ? "checked" : ""}> Plan a lunch break</label>
        <div class="field-row" id="w-lunch-fields">
          <div><label for="w-lunch-start">Around</label><input id="w-lunch-start" type="time" value="${s.lunch.start}"></div>
          <div><label for="w-lunch-duration">For (minutes)</label><input id="w-lunch-duration" type="number" min="15" max="180" step="5" value="${s.lunch.duration}"></div>
        </div>`,
      bind: () => {
        const toggle = stepRoot().querySelector("#w-lunch");
        const fields = stepRoot().querySelector("#w-lunch-fields");
        const update = () => (fields.hidden = !toggle.checked);
        toggle.addEventListener("change", update);
        update();
      },
      read: (s) => {
        const dayStart = stepRoot().querySelector("#w-day-start").value;
        const dayEnd = stepRoot().querySelector("#w-day-end").value;
        if (!dayStart || !dayEnd) return "Enter both a start and an end time.";
        if (toMinutes(dayEnd) - toMinutes(dayStart) < 120) return "Leave at least two hours between the start and end of the day.";
        const lunchEnabled = stepRoot().querySelector("#w-lunch").checked;
        const lunchDuration = numberValue("#w-lunch-duration");
        if (lunchEnabled && !(lunchDuration >= 15)) return "Lunch should be at least 15 minutes.";
        s.dayStart = dayStart;
        s.dayEnd = dayEnd;
        s.pace = stepRoot().querySelector('input[name="w-pace"]:checked')?.value || "normal";
        s.lunch = {
          enabled: lunchEnabled,
          start: stepRoot().querySelector("#w-lunch-start").value || "13:00",
          duration: lunchEnabled ? lunchDuration : s.lunch.duration,
        };
        return null;
      },
    },
    {
      title: "Getting around",
      render: (s) => `
        <h2>How will you get around?</h2>
        <p class="lead">Short distances are walked. Longer ones use the option you pick here. Enter local prices so the costs match your trip.</p>
        <fieldset>
          <legend>For longer distances</legend>
          ${Object.entries({
            transit: ["Public transport", "Metro, tram, bus, or ferry"],
            taxi: ["Taxi", "Faster, but more expensive"],
            car: ["My own car", "Every distance is driven"],
          })
            .map(
              ([key, [label, text]]) => `
              <label class="radio-card">
                <input type="radio" name="w-mode" value="${key}" ${s.transport.mode === key ? "checked" : ""}>
                <span><strong>${label}</strong><small>${text}</small></span>
              </label>`
            )
            .join("")}
        </fieldset>
        <div class="field-row">
          <div>
            <label for="w-currency">Currency</label>
            <select id="w-currency">
              ${["TRY", "EUR", "USD", "GBP"].map((c) => `<option ${s.currency === c ? "selected" : ""}>${c}</option>`).join("")}
            </select>
          </div>
          <div data-mode="transit taxi">
            <label for="w-walk">Longest walk you are happy with (km)</label>
            <input id="w-walk" type="number" min="0" max="10" step="0.1" value="${s.transport.maxWalkKm}">
          </div>
        </div>
        <div class="field-row" data-mode="transit">
          <div><label for="w-fare">Public transport fare per ride, per person</label><input id="w-fare" type="number" min="0" step="any" value="${s.transport.transitFare}"></div>
        </div>
        <div class="field-row" data-mode="taxi">
          <div><label for="w-taxi-base">Taxi starting fare</label><input id="w-taxi-base" type="number" min="0" step="any" value="${s.transport.taxiBase}"></div>
          <div><label for="w-taxi-km">Taxi price per km</label><input id="w-taxi-km" type="number" min="0" step="any" value="${s.transport.taxiPerKm}"></div>
        </div>
        <div class="field-row" data-mode="car">
          <div><label for="w-car-km">Fuel and parking cost per km</label><input id="w-car-km" type="number" min="0" step="any" value="${s.transport.carPerKm}"></div>
        </div>`,
      bind: () => {
        const update = () => {
          const mode = stepRoot().querySelector('input[name="w-mode"]:checked')?.value || "transit";
          stepRoot().querySelectorAll("[data-mode]").forEach((el) => {
            el.hidden = !el.dataset.mode.split(" ").includes(mode);
          });
        };
        stepRoot().querySelectorAll('input[name="w-mode"]').forEach((el) => el.addEventListener("change", update));
        update();
      },
      read: (s) => {
        const mode = stepRoot().querySelector('input[name="w-mode"]:checked')?.value || "transit";
        const values = {
          maxWalkKm: numberValue("#w-walk"),
          transitFare: numberValue("#w-fare"),
          taxiBase: numberValue("#w-taxi-base"),
          taxiPerKm: numberValue("#w-taxi-km"),
          carPerKm: numberValue("#w-car-km"),
        };
        const needed = {
          transit: ["maxWalkKm", "transitFare"],
          taxi: ["maxWalkKm", "taxiBase", "taxiPerKm"],
          car: ["carPerKm"],
        }[mode];
        if (needed.some((key) => !(values[key] >= 0))) return "Fill in the prices for the option you picked (0 is fine).";
        s.currency = stepRoot().querySelector("#w-currency").value;
        s.transport = { ...s.transport, mode };
        needed.forEach((key) => (s.transport[key] = values[key]));
        return null;
      },
    },
    {
      title: "Budget",
      render: (s) => `
        <h2>What is your budget?</h2>
        <p class="lead">The planner adds up tickets, transport, and food, and shows how much is left.</p>
        <label for="w-budget">Total budget for the whole trip (${escapeHtml(s.currency)})</label>
        <input id="w-budget" type="number" min="0" step="any" value="${s.budget}">
        <label for="w-food">Food and drinks per person, per day (${escapeHtml(s.currency)})</label>
        <input id="w-food" type="number" min="0" step="any" value="${s.foodPerPersonPerDay}">
        <p class="muted small">Accommodation and flights are not included. Leave them out of the budget above.</p>`,
      read: (s) => {
        const budget = numberValue("#w-budget");
        const food = numberValue("#w-food");
        if (!(budget >= 0)) return "Enter your total budget.";
        if (!(food >= 0)) return "Enter a daily food budget (0 is fine).";
        s.budget = budget;
        s.foodPerPersonPerDay = food;
        return null;
      },
    },
    {
      title: "Interests",
      render: (s) => `
        <h2>What do you enjoy?</h2>
        <p class="lead">Suggestions near your destination will match what you pick here.</p>
        <div class="check-grid">
          ${Object.entries(INTERESTS)
            .map(
              ([key, interest]) => `
              <label class="check-card">
                <input type="checkbox" name="w-interest" value="${key}" ${s.interests.includes(key) ? "checked" : ""}>
                <span>${interest.label}</span>
              </label>`
            )
            .join("")}
        </div>
        <fieldset>
          <legend>How do you want to start?</legend>
          <label class="radio-card">
            <input type="radio" name="w-autofill" value="yes" ${s.autoFill !== false ? "checked" : ""}>
            <span><strong>Plan my days for me</strong><small>We pick places that match your interests, group them by area, and fit them into your days. You can change everything afterwards.</small></span>
          </label>
          <label class="radio-card">
            <input type="radio" name="w-autofill" value="no" ${s.autoFill === false ? "checked" : ""}>
            <span><strong>I will add places myself</strong><small>Start with empty days.</small></span>
          </label>
        </fieldset>`,
      read: (s) => {
        s.autoFill = stepRoot().querySelector('input[name="w-autofill"]:checked')?.value !== "no";
        s.interests = [...stepRoot().querySelectorAll('input[name="w-interest"]:checked')].map((el) => el.value);
        if (!s.interests.length) return "Pick at least one interest.";
        return null;
      },
    },
    {
      title: "Review",
      render: (s) => {
        const days = dayCount(s);
        const rows = [
          [0, "Destination", `${s.city.name} · ${s.name}`],
          [1, "Dates", `${formatDate(parseDate(s.startDate))} – ${formatDate(parseDate(s.endDate))} (${days} ${days === 1 ? "day" : "days"})`],
          [2, "Travellers", `${s.adults} ${s.adults === 1 ? "adult" : "adults"}${s.children ? `, ${s.children} ${s.children === 1 ? "child" : "children"}` : ""}`],
          [3, "Accommodation", s.hotel ? `${s.hotel.name}${s.useHotel ? ", start and end each day here" : ""}` : "Not set"],
          [4, "Daily rhythm", `${s.dayStart} – ${s.dayEnd}, ${PACE_LABELS[s.pace].toLowerCase()} pace${s.lunch.enabled ? `, lunch around ${s.lunch.start} for ${s.lunch.duration} min` : ", no lunch break"}`],
          [5, "Getting around", `${{ transit: "Public transport", taxi: "Taxi", car: "My own car" }[s.transport.mode]}${s.transport.mode !== "car" ? `, walking up to ${s.transport.maxWalkKm} km` : ""}`],
          [6, "Budget", `${formatMoney(s.budget, s.currency)} total, ${formatMoney(s.foodPerPersonPerDay, s.currency)} food per person per day`],
          [7, "Interests", s.interests.map((k) => INTERESTS[k].label).join(", ")],
          [7, "Starting plan", s.autoFill !== false ? "Plan my days for me" : "Empty days, I will add places myself"],
        ];
        return `
          <h2>Does this look right?</h2>
          <p class="lead">You can change any of this later with "Edit trip details".</p>
          <dl class="review">
            ${rows
              .map(
                ([step, label, value]) => `
                <div>
                  <dt>${label}</dt>
                  <dd>${escapeHtml(value)}</dd>
                  <button type="button" class="link" data-goto="${step}">Edit</button>
                </div>`
              )
              .join("")}
          </dl>`;
      },
      bind: () => {
        stepRoot().querySelectorAll("[data-goto]").forEach((el) =>
          el.addEventListener("click", () => {
            returnToReview = true;
            stepIndex = Number(el.dataset.goto);
            render();
          })
        );
      },
      read: () => null,
    },
  ];

  function setError(message) {
    $("#wizard-error").textContent = message;
  }

  function render() {
    const step = steps[stepIndex];
    const last = stepIndex === steps.length - 1;
    stepRoot().innerHTML = step.render(draft);
    $("#wizard-progress").style.width = `${((stepIndex + 1) / steps.length) * 100}%`;
    $("#wizard-step-count").textContent = `Step ${stepIndex + 1} of ${steps.length} · ${step.title}`;
    $("#wizard-back").hidden = stepIndex === 0 && !options.onCancel;
    $("#wizard-back").textContent = stepIndex === 0 ? "Cancel" : "Back";
    $("#wizard-next").textContent = last ? options.finishLabel || "Create my trip" : returnToReview ? "Back to review" : "Next";
    setError("");
    step.bind?.(draft);
    stepRoot().querySelector("input, select")?.focus();
  }

  function next(event) {
    event.preventDefault();
    const error = steps[stepIndex].read(draft);
    if (error) return setError(error);
    if (stepIndex === steps.length - 1) {
      $("#wizard").hidden = true;
      options.onFinish(draft);
      return;
    }
    if (returnToReview) {
      returnToReview = false;
      stepIndex = steps.length - 1;
    } else {
      stepIndex += 1;
    }
    render();
    window.scrollTo({ top: 0 });
  }

  function back() {
    if (stepIndex === 0) {
      $("#wizard").hidden = true;
      options.onCancel?.();
      return;
    }
    steps[stepIndex].read(draft); // keep what was typed, even if incomplete
    returnToReview = false;
    stepIndex -= 1;
    render();
  }

  function open(settings, opts = {}) {
    draft = structuredClone(settings);
    options = opts;
    returnToReview = false;
    stepIndex = opts.startStep ?? 0;
    $("#planner").hidden = true;
    $("#topbar-actions").hidden = true;
    $("#wizard").hidden = false;
    render();
  }

  document.addEventListener("DOMContentLoaded", () => {
    $("#wizard-form").addEventListener("submit", next);
    $("#wizard-back").addEventListener("click", back);
  });

  return { open, stepCount: () => steps.length };
})();
