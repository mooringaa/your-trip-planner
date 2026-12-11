// The planning screen: overview, day schedules, adding places, and the map.

const DAY_COLORS = ["#1f6f5c", "#c4553a", "#3b6fb6", "#8a5cb5", "#b8862b", "#2a8c8c", "#a8396a"];

const Planner = (() => {
  let map = null;
  let mapLayer = null;
  let markers = [];
  let activeDay = 0;
  let activeTab = "search";
  let searchResults = [];
  let suggestions = null;
  let dialogContext = null;
  let dragIndex = null;
  let restaurants = { status: "idle", list: null, key: "", error: "" };
  let restaurantTimer = null;

  const $ = (selector) => document.querySelector(selector);
  const trip = () => App.trip;
  const settings = () => App.trip.settings;
  const money = (amount) => formatMoney(amount, settings().currency);

  function dayDate(index) {
    return addDays(parseDate(settings().startDate), index);
  }

  // ---------- Restaurants along the route ----------

  function restaurantContext() {
    return {
      restaurants: restaurants.status === "ready" ? restaurants.list : null,
      restaurantStatus: restaurants.status === "error" ? "error" : "loading",
    };
  }

  function dayRoutes() {
    const s = settings();
    const hotel = s.hotel && s.useHotel ? [s.hotel] : [];
    return trip().days.map((day) => (day.stops.length ? [...hotel, ...day.stops, ...hotel] : []));
  }

  function restaurantRadius() {
    return Math.max(250, settings().meals.maxDetourKm * 650);
  }

  // Looks up restaurants again only when the routes or the detour limit change.
  function scheduleRestaurantFetch() {
    if (settings().meals.mode !== "restaurants") return;
    const routes = dayRoutes();
    const key = JSON.stringify([restaurantRadius(), routes.map((r) => r.map((p) => [p.lat.toFixed(4), p.lng.toFixed(4)]))]);
    if (key === restaurants.key && restaurants.status !== "error") return;
    if (!routes.some((r) => r.length)) return;
    restaurants.key = key;
    clearTimeout(restaurantTimer);
    restaurantTimer = setTimeout(() => fetchRestaurants(key, routes), 700);
  }

  async function fetchRestaurants(key, routes) {
    restaurants.status = "loading";
    try {
      const list = await findRestaurants(routes, restaurantRadius());
      if (key !== restaurants.key) return; // the plan changed while loading
      restaurants = { status: "ready", list, key, error: "" };
    } catch (error) {
      if (key !== restaurants.key) return;
      restaurants = { status: "error", list: null, key, error: error.message };
    }
    render();
  }

  // ---------- Rendering ----------

  function render() {
    activeDay = Math.min(activeDay, trip().days.length - 1);
    const result = computeTrip(trip(), restaurantContext());
    renderOverview(result);
    renderTabs(result);
    renderDay(result.days[activeDay]);
    renderAddPanel();
    renderMap(result.days[activeDay]);
    saveTrip(trip());
    scheduleRestaurantFetch();
  }

  function renderOverview(result) {
    const s = settings();
    const days = trip().days.length;
    const people = `${s.adults} ${s.adults === 1 ? "adult" : "adults"}${s.children ? `, ${s.children} ${s.children === 1 ? "child" : "children"}` : ""}`;
    const t = result.totals;
    const used = s.budget > 0 ? Math.min(100, (t.total / s.budget) * 100) : 100;
    const over = t.remaining < 0;
    const modeText = { transit: "walking and public transport", taxi: "walking and taxis", car: "car" }[s.transport.mode];

    const unknownPrices = trip().days.reduce((n, d) => n + d.stops.filter((st) => st.priceUnknown).length, 0);
    const priceNote = unknownPrices
      ? `<p class="warning small-warning">${unknownPrices} ${unknownPrices === 1 ? "place has" : "places have"} no ticket price yet, so the total may be too low. Use "Edit" on each place to add its price.</p>`
      : "";

    $("#trip-overview").innerHTML = `
      <div class="card overview">
        <div class="overview-text">
          <p class="eyebrow">${escapeHtml(s.city.name)}</p>
          <h1>${escapeHtml(s.name)}</h1>
          <p class="muted">
            ${formatDate(parseDate(s.startDate))} – ${formatDate(parseDate(s.endDate))} · ${days} ${days === 1 ? "day" : "days"} · ${people}
          </p>
          <p class="muted">
            ${s.hotel ? `Staying at ${escapeHtml(s.hotel.name)}` : "No accommodation added"} ·
            Getting around by ${modeText} · ${PACE_LABELS[s.pace]} pace
          </p>
        </div>
        <div class="budget">
          <div class="budget-line"><span>Tickets and entry</span><span>${money(t.entry)}</span></div>
          <div class="budget-line"><span>Getting around</span><span>${money(t.transport)}</span></div>
          ${s.meals.mode === "none"
            ? `<div class="budget-line"><span>Food and drinks</span><span>${money(t.food)}</span></div>`
            : `<div class="budget-line"><span>Meals (estimated)</span><span>${money(t.meals)}</span></div>
               <div class="budget-line"><span>Snacks and drinks</span><span>${money(t.extras)}</span></div>`}
          <div class="budget-line total"><span>Estimated total</span><span>${money(t.total)}</span></div>
          <div class="budget-bar ${over ? "over" : ""}"><div style="width:${used}%"></div></div>
          <div class="budget-line ${over ? "negative" : "positive"}">
            <span>${over ? "Over budget by" : "Left from"} ${over ? "" : money(s.budget)}</span>
            <strong>${money(Math.abs(t.remaining))}</strong>
          </div>
          ${priceNote}
        </div>
      </div>`;
  }

  function renderTabs(result) {
    $("#day-tabs").innerHTML = trip()
      .days.map((day, i) => {
        const warn = result.days[i].warnings.length > 0;
        return `
          <button type="button" role="tab" class="day-tab ${i === activeDay ? "active" : ""}" data-day="${i}"
            aria-selected="${i === activeDay}" style="--day-color:${DAY_COLORS[i % DAY_COLORS.length]}">
            <strong>Day ${i + 1}${warn ? ' <span class="warn-dot" title="This day needs attention"></span>' : ""}</strong>
            <span>${formatDate(dayDate(i))}</span>
            <small>${day.stops.length} ${day.stops.length === 1 ? "place" : "places"}</small>
          </button>`;
      })
      .join("");
  }

  function legHtml(entry) {
        return `
      <li class="entry leg">
        <span class="entry-time">${formatTime(entry.start)}</span>
        <div class="leg-body">
          <span class="leg-icon" aria-hidden="true">${MODE_ICONS[entry.mode]}</span>
          <div>
            <strong>${MODE_LABELS[entry.mode]} ${formatKm(entry.km)}, about ${formatDuration(entry.minutes)}</strong>
            ${entry.cost ? `<span class="leg-cost">${money(entry.cost)}</span>` : ""}
            <small>From ${escapeHtml(entry.from.name)} ${entry.returning ? "back to" : "to"} ${escapeHtml(entry.to.name)}</small>
          </div>
          <a class="directions" href="${entry.url}" target="_blank" rel="noopener">Directions</a>
        </div>
      </li>`;
  }

  function stopHtml(entry, dayCountTotal) {
    const stop = entry.stop;
    const i = entry.index;
    const moveOptions = Array.from({ length: dayCountTotal }, (_, d) =>
      d === activeDay ? "" : `<option value="${d}">Day ${d + 1}</option>`
    ).join("");
    return `
      <li class="entry stop" draggable="true" data-index="${i}">
        <span class="entry-time">${formatTime(entry.start)}<small>until ${formatTime(entry.end)}</small></span>
        <div class="stop-card">
          <div class="stop-head">
            <span class="stop-number" style="background:${DAY_COLORS[activeDay % DAY_COLORS.length]}">${i + 1}</span>
            <div class="stop-title">
              <button type="button" class="link stop-name" data-action="focus" data-index="${i}">${escapeHtml(stop.name)}</button>
              <small><span class="cap">${escapeHtml(stop.category)}</span> · ${formatDuration(stop.duration)}${stop.fixedTime ? ` · fixed at ${stop.fixedTime}` : ""}</small>
            </div>
            <span class="stop-cost ${stop.priceUnknown ? "unknown" : ""}">${stop.priceUnknown ? "Price not set" : entry.cost ? money(entry.cost) : "Free"}</span>
          </div>
          ${stop.note ? `<p class="stop-note">${escapeHtml(stop.note)}</p>` : ""}
          <div class="stop-actions">
            <button type="button" class="icon" data-action="up" data-index="${i}" aria-label="Move earlier" ${i === 0 ? "disabled" : ""}>↑</button>
            <button type="button" class="icon" data-action="down" data-index="${i}" aria-label="Move later" ${i === trip().days[activeDay].stops.length - 1 ? "disabled" : ""}>↓</button>
            <button type="button" class="ghost small" data-action="edit" data-index="${i}">Edit</button>
            <select class="small" data-action="move" data-index="${i}" aria-label="Move to another day">
              <option value="">Move to…</option>
              ${moveOptions}
              <option value="saved">Saved for later</option>
            </select>
            <button type="button" class="ghost small danger" data-action="remove" data-index="${i}">Remove</button>
          </div>
        </div>
      </li>`;
  }

  function mealHtml(entry) {
    const s = settings();
    const key = entry.meal.key;
    const label = MEAL_LABELS[key];
    const people = s.adults + s.children;
    const costText = entry.cost ? `about ${money(entry.cost)} for ${people} ${people === 1 ? "person" : "people"}` : "included";
    const skip = `<button type="button" class="ghost small" data-action="meal-skip" data-meal="${key}">Skip ${label.toLowerCase()} on this day</button>`;
    let body;

    if (entry.atHotel) {
      body = `<div class="stop-title"><strong>${label} at ${escapeHtml(s.hotel.name)}</strong><small>Included at your accommodation</small></div>`;
    } else if (entry.restaurant) {
      const r = entry.restaurant;
      const dietTags = s.meals.diets.filter((d) => restaurantMatchesDiet(r, d)).map((d) => DIETS[d].label);
      const missingDiets = s.meals.diets.filter((d) => !restaurantMatchesDiet(r, d)).map((d) => DIETS[d].label.toLowerCase());
      body = `
        <div class="stop-title">
          <strong>${label}: ${escapeHtml(r.name)}</strong>
          <small><span class="cap">${escapeHtml(describeCuisine(r))}</span> · ${entry.detourKm < 0.1 ? "right on your route" : `${formatKm(entry.detourKm)} extra walking`}</small>
          ${dietTags.length ? `<small class="diet-ok">✓ Listed as ${escapeHtml(dietTags.join(", ").toLowerCase())}</small>` : ""}
          ${missingDiets.length ? `<small class="diet-unknown">Not listed as ${escapeHtml(missingDiets.join(", "))}, check the menu</small>` : ""}
          ${entry.fallback ? `<small class="diet-unknown">Nothing matching your food choices on this part of the route, so this is the closest alternative</small>` : ""}
          ${r.hours ? `<small>Hours: ${escapeHtml(r.hours)}</small>` : ""}
        </div>`;
    } else if (entry.status === "break") {
      body = `<div class="stop-title"><strong>${label} break</strong><small>Eat wherever you like nearby</small></div>`;
    } else if (entry.status === "loading") {
      body = `<div class="stop-title"><strong>${label}</strong><small>Finding a restaurant on your route…</small></div>`;
    } else if (entry.status === "error") {
      body = `<div class="stop-title"><strong>${label}</strong><small>Could not load restaurants. <button type="button" class="link" data-action="retry-restaurants">Try again</button></small></div>`;
    } else {
      body = `<div class="stop-title"><strong>${label}</strong><small>No restaurant found within ${formatKm(s.meals.maxDetourKm)} of your route here. Allow a longer detour in "Edit trip details", or eat nearby.</small></div>`;
    }

    return `
      <li class="entry meal">
        <span class="entry-time">${formatTime(entry.start)}<small>until ${formatTime(entry.end)}</small></span>
        <div class="stop-card meal-card">
          <div class="stop-head">
            <span class="meal-icon" aria-hidden="true">${MEAL_ICONS[key]}</span>
            ${body}
            <span class="stop-cost">${entry.cost ? money(entry.cost) : ""}</span>
          </div>
          <p class="stop-note">${costText}${entry.restaurant ? " (estimate)" : ""}</p>
          <div class="stop-actions">
            ${entry.restaurant && entry.options > 1 ? `<button type="button" class="ghost small" data-action="meal-next" data-meal="${key}">Show another option</button>` : ""}
            ${entry.restaurant?.website ? `<a class="small-link" href="${escapeHtml(entry.restaurant.website)}" target="_blank" rel="noopener">Website</a>` : ""}
            ${skip}
          </div>
        </div>
      </li>`;
  }

  function renderDay(result) {
    const s = settings();
    const day = trip().days[activeDay];
    const color = DAY_COLORS[activeDay % DAY_COLORS.length];

    const timeline = result.entries
      .map((entry) => {
        switch (entry.type) {
          case "start":
            return `<li class="entry marker"><span class="entry-time">${formatTime(entry.start)}</span><span>${
              entry.place ? `Leave ${escapeHtml(entry.place.name)}` : "Day starts"
            }</span></li>`;
          case "end":
            return day.stops.length
              ? `<li class="entry marker"><span class="entry-time">${formatTime(entry.start)}</span><span>${
                  entry.place ? `Back at ${escapeHtml(entry.place.name)}` : "Day ends"
                }</span></li>`
              : "";
          case "leg":
            return legHtml(entry);
          case "stop":
            return stopHtml(entry, trip().days.length);
          case "meal":
            return mealHtml(entry);
          case "meal-skipped":
            return `<li class="entry break"><span class="entry-time">${formatTime(entry.start)}</span>
              <span class="meal-skipped">${MEAL_LABELS[entry.meal.key]} skipped on this day
              <button type="button" class="link" data-action="meal-restore" data-meal="${entry.meal.key}">Add it back</button></span></li>`;
          case "wait":
            return `<li class="entry break"><span class="entry-time">${formatTime(entry.start)}</span><span>Free time until ${formatTime(entry.end)}, ${
              entry.stop ? `your fixed time for ${escapeHtml(entry.stop.name)}` : `then ${entry.reason}`
            }</span></li>`;
          default:
            return "";
        }
      })
      .join("");

    const summary = day.stops.length
      ? `${formatTime(result.start)} – ${formatTime(result.end)} · ${formatDuration(result.visitMin)} visiting · ${formatDuration(result.travelMin)} travelling · ${money(result.total)} including food and transport`
      : "Nothing planned yet";

    $("#day-panel").innerHTML = `
      <div class="card day-card" style="--day-color:${color}">
        <div class="day-head">
          <h2>Day ${activeDay + 1} <span>${formatDate(dayDate(activeDay), { weekday: "long", day: "numeric", month: "long" })}</span></h2>
          <p class="muted">${summary}</p>
        </div>
        ${result.warnings.map((w) => `<p class="warning">${escapeHtml(w)}</p>`).join("")}
        ${
          day.stops.length
            ? `<ol class="timeline">${timeline}</ol>
               <p class="muted small">Travel times are estimates based on distance. Use "Directions" for exact routes. Drag places to reorder them.</p>`
            : `<div class="empty">
                 <p><strong>No places on this day yet.</strong></p>
                 <p class="muted">Search for a place below, open "Suggestions", or let the planner fill your empty days.</p>
                 <button type="button" data-action="autofill">Fill my empty days</button>
               </div>`
        }
      </div>`;
  }

  function resultItemHtml(place, i, source) {
    return `
      <li class="result">
        <div>
          <strong>${escapeHtml(place.name)}</strong>
          <small><span class="cap">${escapeHtml(place.category)}</span>${place.distanceKm != null ? ` · ${formatKm(place.distanceKm)} away` : ""}</small>
          ${place.address ? `<small class="address">${escapeHtml(place.address)}</small>` : ""}
        </div>
        <div class="result-actions">
          <button type="button" class="small" data-add="${source}" data-index="${i}">Add to Day ${activeDay + 1}</button>
          ${source !== "saved"
            ? `<button type="button" class="ghost small" data-save="${source}" data-index="${i}">Save for later</button>`
            : `<button type="button" class="ghost small danger" data-unsave="${i}">Remove</button>`}
        </div>
      </li>`;
  }

  function renderAddPanel() {
    document.querySelectorAll(".add-tabs button").forEach((el) => {
      el.classList.toggle("active", el.dataset.tab === activeTab);
    });
    document.querySelectorAll("[data-tab-panel]").forEach((el) => {
      el.hidden = el.dataset.tabPanel !== activeTab;
    });
    $("#saved-count").textContent = trip().saved.length ? `(${trip().saved.length})` : "";
    $("#place-search-results").innerHTML = searchResults.map((p, i) => resultItemHtml(p, i, "search")).join("");
    $("#suggestion-results").innerHTML = suggestions ? suggestions.map((p, i) => resultItemHtml(p, i, "suggestions")).join("") : "";
    $("#saved-results").innerHTML = trip().saved.length
      ? trip().saved.map((p, i) => resultItemHtml(p, i, "saved")).join("")
      : `<li class="muted">Places you save for later appear here.</li>`;
  }

  // ---------- Map ----------

  function ensureMap() {
    if (map) return;
    map = L.map("map", { scrollWheelZoom: true });
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);
    mapLayer = L.layerGroup().addTo(map);
  }

  function renderMap(dayResult) {
    const s = settings();
    const day = trip().days[activeDay];
    const color = DAY_COLORS[activeDay % DAY_COLORS.length];
    mapLayer.clearLayers();
    markers = [];
    const points = [];

    if (s.hotel) {
      L.marker([s.hotel.lat, s.hotel.lng], {
        icon: L.divIcon({ className: "hotel-marker", html: "🏨", iconSize: [30, 30], iconAnchor: [15, 15] }),
      })
        .bindPopup(`<strong>Your accommodation</strong><br>${escapeHtml(s.hotel.name)}`)
        .addTo(mapLayer);
      points.push([s.hotel.lat, s.hotel.lng]);
    }

    day.stops.forEach((stop, i) => {
      const marker = L.marker([stop.lat, stop.lng], {
        icon: L.divIcon({
          className: "stop-marker",
          html: `<span style="background:${color}">${i + 1}</span>`,
          iconSize: [28, 28],
          iconAnchor: [14, 14],
        }),
      })
        .bindPopup(`<strong>${i + 1}. ${escapeHtml(stop.name)}</strong><br>${escapeHtml(stop.category)}`)
        .addTo(mapLayer);
      markers.push(marker);
      points.push([stop.lat, stop.lng]);
    });

    // The route follows the schedule, so it includes restaurants in the right order.
    const route = [];
    dayResult.entries.forEach((entry) => {
      if (entry.type === "leg") {
        if (!route.length) route.push([entry.from.lat, entry.from.lng]);
        route.push([entry.to.lat, entry.to.lng]);
      }
      if (entry.type === "meal" && entry.restaurant) {
        const r = entry.restaurant;
        L.marker([r.lat, r.lng], {
          icon: L.divIcon({ className: "meal-marker", html: MEAL_ICONS[entry.meal.key], iconSize: [26, 26], iconAnchor: [13, 13] }),
        })
          .bindPopup(`<strong>${MEAL_LABELS[entry.meal.key]}: ${escapeHtml(r.name)}</strong><br>${formatTime(entry.start)} – ${formatTime(entry.end)}`)
          .addTo(mapLayer);
        points.push([r.lat, r.lng]);
      }
    });

    if (route.length > 1) {
      L.polyline(route, { color, weight: 4, opacity: 0.85, dashArray: "8 8" }).addTo(mapLayer);
    }

    if (points.length > 1) map.fitBounds(points, { padding: [40, 40], maxZoom: 16, animate: false });
    else if (points.length === 1) map.setView(points[0], 15, { animate: false });
    else map.setView([s.city.lat, s.city.lng], 13, { animate: false });
  }

  // ---------- Changing the plan ----------

  function placeFrom(source, index) {
    if (source === "search") return searchResults[index];
    if (source === "suggestions") return suggestions[index];
    return trip().saved[index];
  }

  function toStop(place) {
    return {
      id: place.id || newId(),
      name: place.name,
      address: place.address || "",
      lat: place.lat,
      lng: place.lng,
      category: place.category || "place",
      duration: place.duration || defaultDuration(place.category),
      priceAdult: place.priceAdult ?? 0,
      priceChild: place.priceChild ?? 0,
      fixedTime: place.fixedTime || "",
      note: place.note || "",
    };
  }

  function openStopDialog(stop, context) {
    dialogContext = context;
    const s = settings();
    $("#stop-dialog-title").textContent = context.mode === "edit" ? `Edit ${stop.name}` : `Add ${stop.name} to Day ${activeDay + 1}`;
    $("#stop-dialog-address").textContent = stop.address || stop.category;
    $("#stop-duration").value = stop.duration;
    $("#stop-price-adult").value = stop.priceAdult;
    $("#stop-price-child").value = stop.priceChild;
    $("#stop-price-child-field").hidden = s.children === 0;
    $("#stop-fixed-time").value = stop.fixedTime;
    $("#stop-note").value = stop.note;
    document.querySelectorAll(".currency").forEach((el) => (el.textContent = s.currency));
    $("#stop-dialog-error").textContent = "";
    dialogContext.stop = stop;
    $("#stop-dialog").showModal();
    $("#stop-duration").focus();
  }

  function saveStopDialog(event) {
    event.preventDefault();
    const duration = Number($("#stop-duration").value);
    const priceAdult = Number($("#stop-price-adult").value || 0);
    const priceChild = Number($("#stop-price-child").value || 0);
    if (!(duration >= 5)) {
      $("#stop-dialog-error").textContent = "Enter how long you want to stay (at least 5 minutes).";
      return;
    }
    if (priceAdult < 0 || priceChild < 0) {
      $("#stop-dialog-error").textContent = "Prices cannot be negative.";
      return;
    }
    const stop = {
      ...dialogContext.stop,
      duration,
      priceAdult,
      priceChild,
      fixedTime: $("#stop-fixed-time").value,
      note: $("#stop-note").value.trim(),
      priceUnknown: false,
    };

    const stops = trip().days[activeDay].stops;
    if (dialogContext.mode === "edit") {
      stops[dialogContext.index] = stop;
    } else {
      stops.push(stop);
      if (dialogContext.fromSaved != null) trip().saved.splice(dialogContext.fromSaved, 1);
    }
    $("#stop-dialog").close();
    dialogContext = null;
    render();
  }

  function handleDayAction(event) {
    const target = event.target.closest("[data-action]");
    if (!target) return;
    const action = target.dataset.action;
    const index = Number(target.dataset.index);
    const stops = trip().days[activeDay].stops;

    if (action === "up" && index > 0) {
      [stops[index - 1], stops[index]] = [stops[index], stops[index - 1]];
      render();
    } else if (action === "down" && index < stops.length - 1) {
      [stops[index + 1], stops[index]] = [stops[index], stops[index + 1]];
      render();
    } else if (action === "edit") {
      openStopDialog(stops[index], { mode: "edit", index });
    } else if (action === "remove") {
      if (confirm(`Remove ${stops[index].name} from Day ${activeDay + 1}?`)) {
        stops.splice(index, 1);
        render();
      }
    } else if (action === "meal-next" || action === "meal-skip" || action === "meal-restore") {
      const day = trip().days[activeDay];
      const key = target.dataset.meal;
      day.meals = day.meals || {};
      const current = day.meals[key] || {};
      if (action === "meal-next") day.meals[key] = { ...current, offset: (current.offset || 0) + 1 };
      if (action === "meal-skip") day.meals[key] = { ...current, skip: true };
      if (action === "meal-restore") day.meals[key] = { ...current, skip: false };
      render();
    } else if (action === "retry-restaurants") {
      restaurants.key = "";
      render();
    } else if (action === "autofill") {
      autoFill();
    } else if (action === "focus") {
      const marker = markers[index];
      if (marker) {
        map.setView(marker.getLatLng(), 16);
        marker.openPopup();
        $("#map").scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    }
  }

  function handleMove(event) {
    const target = event.target.closest('[data-action="move"]');
    if (!target || target.value === "") return;
    const index = Number(target.dataset.index);
    const [stop] = trip().days[activeDay].stops.splice(index, 1);
    if (target.value === "saved") trip().saved.push(stop);
    else trip().days[Number(target.value)].stops.push(stop);
    render();
  }

  function handleResultClick(event) {
    const add = event.target.closest("[data-add]");
    const save = event.target.closest("[data-save]");
    const unsave = event.target.closest("[data-unsave]");

    if (add) {
      const source = add.dataset.add;
      const index = Number(add.dataset.index);
      openStopDialog(toStop(placeFrom(source, index)), {
        mode: "add",
        fromSaved: source === "saved" ? index : null,
      });
    } else if (save) {
      const place = placeFrom(save.dataset.save, Number(save.dataset.index));
      trip().saved.push(toStop(place));
      save.textContent = "Saved";
      save.disabled = true;
      $("#saved-count").textContent = `(${trip().saved.length})`;
      saveTrip(trip());
    } else if (unsave) {
      trip().saved.splice(Number(unsave.dataset.unsave), 1);
      render();
    }
  }

  async function runPlaceSearch(event) {
    event.preventDefault();
    const query = $("#place-search-input").value.trim();
    if (!query) return;
    const status = $("#place-search-status");
    status.textContent = "Searching…";
    try {
      searchResults = await searchPlaces(query, settings().city.bbox);
      status.textContent = searchResults.length
        ? ""
        : `Nothing found in ${settings().city.name}. Try another name or spelling.`;
    } catch (error) {
      searchResults = [];
      status.textContent = `${error.message} Check your internet connection and try again.`;
    }
    renderAddPanel();
  }

  async function loadSuggestions() {
    const s = settings();
    const center = s.hotel || s.city;
    const status = $("#suggestion-status");
    const button = $("#load-suggestions");
    button.disabled = true;
    status.textContent = "Looking for places that match your interests… This can take a few seconds.";
    try {
      suggestions = await findSuggestions(center, s.interests);
      status.textContent = suggestions.length
        ? `${suggestions.length} places near ${s.hotel ? "your accommodation" : s.city.name}, closest first.`
        : "No suggestions found. Try adding more interests in \"Edit trip details\".";
    } catch (error) {
      suggestions = [];
      status.textContent = `${error.message} Please try again in a minute.`;
    }
    button.disabled = false;
    button.textContent = "Refresh suggestions";
    renderAddPanel();
  }

  // Drag and drop to reorder stops within the day.
  function handleDragStart(event) {
    const item = event.target.closest(".entry.stop");
    if (!item) return;
    dragIndex = Number(item.dataset.index);
    item.classList.add("dragging");
    event.dataTransfer.effectAllowed = "move";
  }

  function handleDragOver(event) {
    if (dragIndex === null) return;
    const item = event.target.closest(".entry.stop");
    if (!item) return;
    event.preventDefault();
    document.querySelectorAll(".drop-target").forEach((el) => el.classList.remove("drop-target"));
    item.classList.add("drop-target");
  }

  function handleDrop(event) {
    const item = event.target.closest(".entry.stop");
    if (dragIndex === null || !item) return;
    event.preventDefault();
    const to = Number(item.dataset.index);
    const stops = trip().days[activeDay].stops;
    const [moved] = stops.splice(dragIndex, 1);
    stops.splice(to, 0, moved);
    dragIndex = null;
    render();
  }

  function handleDragEnd() {
    dragIndex = null;
    document.querySelectorAll(".dragging, .drop-target").forEach((el) => el.classList.remove("dragging", "drop-target"));
  }

  // ---------- Automatic planning ----------

  function setNotice(html, kind = "info") {
    const el = $("#planner-notice");
    el.hidden = !html;
    el.className = `notice ${kind}`;
    el.innerHTML = html || "";
  }

  const AREA_RADIUS_KM = 1.5; // places this close count as the same area
  const DAY_RADIUS_KM = 4; // a day never strays further than this from its main area

  // The place with the most other places around it: the centre of the busiest area.
  function busiestPlace(pool, start) {
    let best = null;
    let bestScore = -1;
    for (const p of pool) {
      const neighbours = pool.filter((q) => haversineKm(p, q) <= AREA_RADIUS_KM).length;
      const score = neighbours - haversineKm(start, p) / 100; // ties go to the place nearer the start
      if (score > bestScore) {
        bestScore = score;
        best = p;
      }
    }
    return best;
  }

  // Adds places to a day, nearest first, as long as the day still ends on time.
  function fillDay(day, candidates, start) {
    const s = settings();
    const limit = toMinutes(s.dayEnd);
    const dinner = s.meals.mode !== "none" && s.meals.dinner.enabled ? toMinutes(s.meals.dinner.time) : null;
    const visitLimit = dinner != null ? Math.min(limit, dinner + 15) : limit;
    let current = start;
    const rest = [...candidates];
    const skipped = [];
    while (rest.length) {
      rest.sort((a, b) => haversineKm(current, a) - haversineKm(current, b));
      const next = rest.shift();
      day.stops.push(next);
      const planned = computeDay(day, s);
      if (planned.end > limit || planned.lastVisitEnd > visitLimit) {
        day.stops.pop();
        skipped.push(next);
      } else {
        current = next;
      }
    }
    return skipped;
  }

  async function autoFill() {
    const s = settings();
    const emptyDays = trip().days.filter((d) => d.stops.length === 0);
    if (!emptyDays.length) {
      setNotice("Every day already has places. Remove places from a day to let the planner fill it.");
      return;
    }

    setNotice(`<strong>Planning your days…</strong> Finding places in ${escapeHtml(s.city.name)} that match your interests. This can take a few seconds.`, "busy");
    let found;
    try {
      found = await findSuggestions(s.hotel || s.city, s.interests);
    } catch (error) {
      setNotice(`Could not plan your days: ${escapeHtml(error.message)} Try "Fill my empty days" again in a minute, or add places yourself below.`, "error");
      return;
    }

    const taken = new Set([...trip().days, { stops: trip().saved }].flatMap((d) => d.stops.map((st) => st.name)));
    const available = found
      .filter((p) => !taken.has(p.name))
      .map((p) => ({ ...toStop(p), priceUnknown: true }));

    if (!available.length) {
      setNotice("No matching places were found near your destination. Try more interests in \"Edit trip details\", or add places yourself below.", "error");
      return;
    }

    const start = s.hotel || s.city;
    let pool = [...available];
    emptyDays.forEach((day) => {
      if (!pool.length) return;
      const seed = busiestPlace(pool, start);
      const nearby = pool.filter((p) => haversineKm(seed, p) <= DAY_RADIUS_KM);
      fillDay(day, nearby, seed);
      pool = pool.filter((p) => !day.stops.includes(p));
    });
    const leftovers = pool;

    trip().saved.push(...leftovers.slice(0, 20));
    const added = emptyDays.reduce((n, d) => n + d.stops.length, 0);
    setNotice(
      `<strong>${added} places planned across ${emptyDays.length} ${emptyDays.length === 1 ? "day" : "days"}.</strong>
       Each day stays in one part of the city and ends by ${escapeHtml(s.dayEnd)}. ${leftovers.length ? `${Math.min(leftovers.length, 20)} more ideas are in "Saved for later". ` : ""}
       Ticket prices are not known yet: use "Edit" on each place to add them. Reorder, move, or remove anything you like.`,
      "success"
    );
    render();
  }

  // ---------- Setup ----------

  function show() {
    $("#wizard").hidden = true;
    $("#planner").hidden = false;
    $("#topbar-actions").hidden = false;
    ensureMap();
    render();
    setTimeout(() => {
      map.invalidateSize();
      render();
    }, 0);
  }

  function reset() {
    activeDay = 0;
    activeTab = "search";
    searchResults = [];
    suggestions = null;
    $("#place-search-input").value = "";
    $("#place-search-status").textContent = "";
    $("#suggestion-status").textContent = "";
    $("#load-suggestions").textContent = "Find suggestions";
    setNotice("");
    restaurants = { status: "idle", list: null, key: "", error: "" };
  }

  document.addEventListener("DOMContentLoaded", () => {
    $("#day-tabs").addEventListener("click", (event) => {
      const tab = event.target.closest("[data-day]");
      if (!tab) return;
      activeDay = Number(tab.dataset.day);
      render();
    });

    const panel = $("#day-panel");
    panel.addEventListener("click", handleDayAction);
    panel.addEventListener("change", handleMove);
    panel.addEventListener("dragstart", handleDragStart);
    panel.addEventListener("dragover", handleDragOver);
    panel.addEventListener("drop", handleDrop);
    panel.addEventListener("dragend", handleDragEnd);

    document.querySelectorAll(".add-tabs button").forEach((el) =>
      el.addEventListener("click", () => {
        activeTab = el.dataset.tab;
        renderAddPanel();
      })
    );
    $("#place-search-form").addEventListener("submit", runPlaceSearch);
    $("#load-suggestions").addEventListener("click", loadSuggestions);
    $(".add-panel").addEventListener("click", handleResultClick);

    $("#stop-form").addEventListener("submit", saveStopDialog);
    $("#stop-cancel").addEventListener("click", () => $("#stop-dialog").close());
  });

  return { show, reset, autoFill };
})();
