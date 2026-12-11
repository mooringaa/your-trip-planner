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
          <div><label for="w-day-end">Be back by</label><input id="w-day-end" type="time" value="${s.dayEnd}"></div>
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
        <p class="muted small">Meals are set up in a later step.</p>`,
      read: (s) => {
        const dayStart = stepRoot().querySelector("#w-day-start").value;
        const dayEnd = stepRoot().querySelector("#w-day-end").value;
        if (!dayStart || !dayEnd) return "Enter both a start and an end time.";
        if (toMinutes(dayEnd) - toMinutes(dayStart) < 120) return "Leave at least two hours between the start and end of the day.";
        s.dayStart = dayStart;
        s.dayEnd = dayEnd;
        s.pace = stepRoot().querySelector('input[name="w-pace"]:checked')?.value || "normal";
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
        const currency = stepRoot().querySelector("#w-currency").value;
        if (currency !== s.currency) {
          // Meal prices were in the old currency; switch them to typical prices in the new one.
          const prices = mealPricePreset(currency, s.meals.priceLevel);
          MEAL_KEYS.forEach((key) => (s.meals[key].price = prices[key]));
        }
        s.currency = currency;
        s.transport = { ...s.transport, mode };
        needed.forEach((key) => (s.transport[key] = values[key]));
        return null;
      },
    },
    {
      title: "Food",
      render: (s) => {
        const m = s.meals;
        const mealRow = (key) => `
          <div class="meal-row">
            <label class="check"><input type="checkbox" id="w-meal-${key}" ${m[key].enabled ? "checked" : ""}> ${MEAL_ICONS[key]} ${MEAL_LABELS[key]}</label>
            <div class="meal-fields" id="w-meal-${key}-fields">
              <div><label for="w-meal-${key}-time">Around</label><input id="w-meal-${key}-time" type="time" value="${m[key].time}"></div>
              <div><label for="w-meal-${key}-duration">For (min)</label><input id="w-meal-${key}-duration" type="number" min="15" max="240" step="5" value="${m[key].duration}"></div>
              <div><label for="w-meal-${key}-price">Per person (${escapeHtml(s.currency)})</label><input id="w-meal-${key}-price" type="number" min="0" step="any" value="${m[key].price}"></div>
            </div>
            ${key === "breakfast" && s.hotel
              ? `<label class="check sub"><input type="checkbox" id="w-breakfast-hotel" ${m.breakfast.atHotel ? "checked" : ""}> Breakfast is included at my accommodation</label>`
              : ""}
          </div>`;
        const option = (name, value, current, title, text) => `
          <label class="radio-card">
            <input type="radio" name="${name}" value="${value}" ${String(current) === String(value) ? "checked" : ""}>
            <span><strong>${title}</strong><small>${text}</small></span>
          </label>`;
        return `
          <h2>How should we handle food?</h2>
          <p class="lead">We can add restaurants to your route at the right time of day, matched to what you like to eat.</p>
          <fieldset>
            <legend>Meals in your plan</legend>
            ${option("w-meal-mode", "restaurants", m.mode, "Add restaurants to my route", "We pick places on or near your route that match your taste.")}
            ${option("w-meal-mode", "breaks", m.mode, "Just leave time for meals", "Your days get meal breaks, but no specific restaurants.")}
            ${option("w-meal-mode", "none", m.mode, "Do not plan meals", "Only sightseeing. Food is counted as a daily amount in your budget.")}
          </fieldset>

          <div data-food="restaurants breaks">
            <fieldset>
              <legend>Which meals?</legend>
              ${MEAL_KEYS.map(mealRow).join("")}
            </fieldset>
            <label for="w-price-level">Price range</label>
            <select id="w-price-level">
              ${[["budget", "Budget"], ["mid", "Mid-range"], ["upscale", "Upscale"]]
                .map(([v, l]) => `<option value="${v}" ${m.priceLevel === v ? "selected" : ""}>${l}</option>`)
                .join("")}
            </select>
            <p class="muted small">Changing the price range fills in typical prices per person. They are rough averages; change them if you know local prices.</p>
          </div>

          <div data-food="restaurants">
            <fieldset>
              <legend>What do you like to eat? <span class="optional">(leave empty for anything)</span></legend>
              <div class="check-grid">
                ${Object.entries(CUISINES)
                  .map(([key, c]) => `<label class="check-card"><input type="checkbox" name="w-cuisine" value="${key}" ${m.cuisines.includes(key) ? "checked" : ""}><span>${c.label}</span></label>`)
                  .join("")}
              </div>
            </fieldset>
            <fieldset>
              <legend>Dietary needs <span class="optional">(optional)</span></legend>
              <div class="check-grid">
                ${Object.entries(DIETS)
                  .map(([key, d]) => `<label class="check-card"><input type="checkbox" name="w-diet" value="${key}" ${m.diets.includes(key) ? "checked" : ""}><span>${d.label}</span></label>`)
                  .join("")}
              </div>
              <p class="muted small">Places marked as suitable come first. Many restaurants do not list this, so check the menu.</p>
            </fieldset>
            <fieldset>
              <legend>How far off your route can a restaurant be?</legend>
              ${option("w-detour", 0.3, m.maxDetourKm, "Right on the way", "Up to about 300 m of extra walking")}
              ${option("w-detour", 0.7, m.maxDetourKm, "A short detour", "Up to about 700 m of extra walking")}
              ${option("w-detour", 1.5, m.maxDetourKm, "Anywhere nearby", "Up to about 1.5 km of extra walking")}
            </fieldset>
          </div>`;
      },
      bind: (s) => {
        const root = stepRoot();
        const update = () => {
          const mode = root.querySelector('input[name="w-meal-mode"]:checked')?.value || "none";
          root.querySelectorAll("[data-food]").forEach((el) => (el.hidden = !el.dataset.food.split(" ").includes(mode)));
          MEAL_KEYS.forEach((key) => {
            root.querySelector(`#w-meal-${key}-fields`).hidden = !root.querySelector(`#w-meal-${key}`).checked;
          });
          const atHotel = root.querySelector("#w-breakfast-hotel");
          if (atHotel) {
            root.querySelector("#w-meal-breakfast-price").disabled = atHotel.checked;
            atHotel.closest("label").hidden = !root.querySelector("#w-meal-breakfast").checked;
          }
        };
        root.querySelectorAll("input").forEach((el) => el.addEventListener("change", update));
        root.querySelector("#w-price-level").addEventListener("change", (event) => {
          const prices = mealPricePreset(s.currency, event.target.value);
          MEAL_KEYS.forEach((key) => (root.querySelector(`#w-meal-${key}-price`).value = prices[key]));
        });
        update();
      },
      read: (s) => {
        const root = stepRoot();
        const mode = root.querySelector('input[name="w-meal-mode"]:checked')?.value || "none";
        const meals = { ...s.meals, mode };
        if (mode !== "none") {
          for (const key of MEAL_KEYS) {
            const enabled = root.querySelector(`#w-meal-${key}`).checked;
            const time = root.querySelector(`#w-meal-${key}-time`).value;
            const duration = numberValue(`#w-meal-${key}-duration`);
            const price = numberValue(`#w-meal-${key}-price`);
            if (enabled) {
              if (!time) return `Choose a time for ${MEAL_LABELS[key].toLowerCase()}.`;
              if (!(duration >= 15)) return `${MEAL_LABELS[key]} should last at least 15 minutes.`;
              if (!(price >= 0)) return `Enter an average price for ${MEAL_LABELS[key].toLowerCase()} (0 is fine).`;
            }
            meals[key] = {
              ...s.meals[key],
              enabled,
              time: time || s.meals[key].time,
              duration: duration >= 15 ? duration : s.meals[key].duration,
              price: price >= 0 ? price : s.meals[key].price,
            };
          }
          if (!MEAL_KEYS.some((key) => meals[key].enabled)) return "Pick at least one meal, or choose \"Do not plan meals\".";
          meals.breakfast.atHotel = Boolean(root.querySelector("#w-breakfast-hotel")?.checked);
          meals.priceLevel = root.querySelector("#w-price-level").value;
          meals.cuisines = [...root.querySelectorAll('input[name="w-cuisine"]:checked')].map((el) => el.value);
          meals.diets = [...root.querySelectorAll('input[name="w-diet"]:checked')].map((el) => el.value);
          meals.maxDetourKm = Number(root.querySelector('input[name="w-detour"]:checked')?.value || 0.7);
        }
        s.meals = meals;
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
        <label for="w-food">${s.meals.mode === "none" ? "Food and drinks" : "Snacks, coffee, and drinks (meals are counted separately)"} per person, per day (${escapeHtml(s.currency)})</label>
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
        const m = s.meals;
        const mealText =
          m.mode === "none"
            ? "Not planned"
            : `${m.mode === "restaurants" ? "Restaurants on my route" : "Meal breaks only"}: ` +
              MEAL_KEYS.filter((k) => m[k].enabled)
                .map((k) => `${MEAL_LABELS[k].toLowerCase()} ${m[k].time}${k === "breakfast" && m.breakfast.atHotel && s.hotel ? " (at accommodation)" : ` (~${formatMoney(m[k].price, s.currency)} pp)`}`)
                .join(", ") +
              (m.mode === "restaurants"
                ? `. ${m.cuisines.length ? m.cuisines.map((k) => CUISINES[k].label).join(", ") : "Any cuisine"}${m.diets.length ? `, ${m.diets.map((k) => DIETS[k].label.toLowerCase()).join(", ")}` : ""}, up to ${m.maxDetourKm * 1000} m off route`
                : "");
        const rows = [
          [0, "Destination", `${s.city.name} · ${s.name}`],
          [1, "Dates", `${formatDate(parseDate(s.startDate))} – ${formatDate(parseDate(s.endDate))} (${days} ${days === 1 ? "day" : "days"})`],
          [2, "Travellers", `${s.adults} ${s.adults === 1 ? "adult" : "adults"}${s.children ? `, ${s.children} ${s.children === 1 ? "child" : "children"}` : ""}`],
          [3, "Accommodation", s.hotel ? `${s.hotel.name}${s.useHotel ? ", start and end each day here" : ""}` : "Not set"],
          [4, "Daily rhythm", `${s.dayStart} – ${s.dayEnd}, ${PACE_LABELS[s.pace].toLowerCase()} pace`],
          [5, "Getting around", `${{ transit: "Public transport", taxi: "Taxi", car: "My own car" }[s.transport.mode]}${s.transport.mode !== "car" ? `, walking up to ${s.transport.maxWalkKm} km` : ""}`],
          [6, "Food", mealText],
          [7, "Budget", `${formatMoney(s.budget, s.currency)} total, ${formatMoney(s.foodPerPersonPerDay, s.currency)} ${m.mode === "none" ? "food" : "snacks and drinks"} per person per day`],
          [8, "Interests", s.interests.map((k) => INTERESTS[k].label).join(", ")],
          [8, "Starting plan", s.autoFill !== false ? "Plan my days for me" : "Empty days, I will add places myself"],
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
