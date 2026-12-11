// Turns a day's list of stops into a timed schedule with travel legs, meals, and costs.

const PACE_BUFFER_MIN = { relaxed: 30, normal: 15, packed: 5 };
const PACE_LABELS = {
  relaxed: "Relaxed",
  normal: "Balanced",
  packed: "Packed",
};

const MEAL_KEYS = ["breakfast", "lunch", "dinner"];
const MEAL_LABELS = { breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner" };
const MEAL_ICONS = { breakfast: "🥐", lunch: "🍽", dinner: "🍲" };

// Typical prices per person, per meal. Rough averages the traveller can change.
const MEAL_PRICE_PRESETS = {
  TRY: {
    budget: { breakfast: 250, lunch: 350, dinner: 500 },
    mid: { breakfast: 450, lunch: 650, dinner: 1100 },
    upscale: { breakfast: 900, lunch: 1400, dinner: 2500 },
  },
  default: {
    budget: { breakfast: 8, lunch: 12, dinner: 18 },
    mid: { breakfast: 15, lunch: 22, dinner: 38 },
    upscale: { breakfast: 28, lunch: 45, dinner: 85 },
  },
};

function mealPricePreset(currency, level) {
  return (MEAL_PRICE_PRESETS[currency] || MEAL_PRICE_PRESETS.default)[level];
}

function defaultMeals(currency = "TRY") {
  const prices = mealPricePreset(currency, "mid");
  return {
    mode: "restaurants", // "restaurants" | "breaks" | "none"
    breakfast: { enabled: false, time: "09:00", duration: 45, price: prices.breakfast, atHotel: false },
    lunch: { enabled: true, time: "13:00", duration: 60, price: prices.lunch },
    dinner: { enabled: true, time: "19:30", duration: 75, price: prices.dinner },
    priceLevel: "mid",
    cuisines: [],
    diets: [],
    maxDetourKm: 0.7,
  };
}

function plannedMeals(settings) {
  const m = settings.meals;
  if (!m || m.mode === "none") return [];
  return MEAL_KEYS.filter((key) => m[key].enabled)
    .map((key) => ({ key, ...m[key], at: toMinutes(m[key].time) }))
    .sort((a, b) => a.at - b.at);
}

function mealCostFor(meal, settings) {
  if (meal.key === "breakfast" && meal.atHotel && settings.hotel) return 0;
  return meal.price * (settings.adults + settings.children);
}

// Chooses a restaurant for a meal between two points, keeping the extra walking small.
function pickRestaurant(meal, from, to, settings, ctx, offset) {
  if (!ctx.restaurants) return null;
  const m = settings.meals;
  const a = from || to;
  const b = to || from;
  if (!a) return null;
  const direct = haversineKm(a, b);

  const nearby = ctx.restaurants
    .filter((r) => restaurantSuitsMeal(r, meal.key, m) && !ctx.used.has(r.id))
    .map((r) => ({ r, detour: haversineKm(a, r) + haversineKm(r, b) - direct }))
    .filter((x) => x.detour <= m.maxDetourKm);

  // Cuisine choices (kebab, seafood...) apply to lunch and dinner; breakfast already means a breakfast place.
  const useCuisine = m.cuisines.length > 0 && meal.key !== "breakfast";
  let pool = useCuisine ? nearby.filter((x) => restaurantMatchesCuisine(x.r, m.cuisines)) : nearby;
  let fallback = false;
  if (!pool.length && useCuisine && nearby.length) {
    pool = nearby;
    fallback = true;
  }
  if (!pool.length) return { restaurant: null };

  pool.forEach((x) => {
    const dietMatches = m.diets.filter((d) => restaurantMatchesDiet(x.r, d)).length;
    x.score = x.detour - dietMatches * 0.6 - (x.r.hours || x.r.website ? 0.05 : 0);
  });
  pool.sort((p, q) => p.score - q.score);
  const chosen = pool[offset % pool.length];
  return { restaurant: chosen.r, detourKm: Math.max(0, chosen.detour), fallback, count: pool.length };
}

// ctx: { restaurants: list or null, restaurantStatus, used: Set of restaurant ids already chosen }
function computeDay(day, settings, ctx = {}) {
  ctx = { used: new Set(), ...ctx };
  const entries = [];
  const warnings = [];
  const people = settings.adults + settings.children;
  const buffer = PACE_BUFFER_MIN[settings.pace] ?? 15;
  const useHotel = Boolean(settings.hotel && settings.useHotel);
  const overrides = day.meals || {};
  const meals = plannedMeals(settings);
  const pending = [...meals];
  const extras = (settings.foodPerPersonPerDay || 0) * people;

  let time = toMinutes(settings.dayStart);
  let previous = useHotel ? settings.hotel : null;
  let entryCost = 0;
  let travelCost = 0;
  let travelMin = 0;
  let visitMin = 0;
  let mealCost = 0;

  // A day without places still counts its meals in the budget.
  if (!day.stops.length) {
    mealCost = meals.filter((meal) => !overrides[meal.key]?.skip).reduce((sum, meal) => sum + mealCostFor(meal, settings), 0);
    entries.push({ type: "start", start: time, place: previous });
    return {
      entries,
      warnings,
      start: time,
      end: time,
      entryCost: 0,
      travelCost: 0,
      travelMin: 0,
      visitMin: 0,
      mealCost,
      food: mealCost + extras,
      total: mealCost + extras,
    };
  }

  const addLeg = (from, to, extra = {}) => {
    const leg = estimateLeg(from, to, settings);
    entries.push({ type: "leg", from, to, start: time, ...leg, ...extra });
    time += leg.minutes;
    travelCost += leg.cost;
    travelMin += leg.minutes;
  };

  const insertMeal = (meal, next) => {
    const override = overrides[meal.key] || {};
    if (override.skip) {
      entries.push({ type: "meal-skipped", meal, start: time });
      return;
    }
    const cost = mealCostFor(meal, settings);
    mealCost += cost;

    if (meal.key === "breakfast" && meal.atHotel && settings.hotel) {
      entries.push({ type: "meal", meal, start: time, end: time + meal.duration, cost, atHotel: true });
      time += meal.duration;
      return;
    }

    const pick = settings.meals.mode === "restaurants" ? pickRestaurant(meal, previous, next, settings, ctx, override.offset || 0) : null;
    if (pick && pick.restaurant) {
      if (previous) addLeg(previous, pick.restaurant, { toMeal: true });
      entries.push({
        type: "meal",
        meal,
        start: time,
        end: time + meal.duration,
        cost,
        restaurant: pick.restaurant,
        detourKm: pick.detourKm,
        fallback: pick.fallback,
        options: pick.count,
      });
      ctx.used.add(pick.restaurant.id);
      previous = pick.restaurant;
    } else {
      let status = "break";
      if (settings.meals.mode === "restaurants") status = ctx.restaurants ? "none" : ctx.restaurantStatus || "loading";
      entries.push({ type: "meal", meal, start: time, end: time + meal.duration, cost, status });
    }
    time += meal.duration;
  };

  // Inserts every meal whose time has come. With force, also waits for meals later in the day.
  const mealsDue = (next, force = false) => {
    while (pending.length && (force || time >= pending[0].at - 30)) {
      const meal = pending.shift();
      if (meal.at > time) {
        if (meal.at > toMinutes(settings.dayEnd)) continue;
        entries.push({ type: "wait", start: time, end: meal.at, reason: MEAL_LABELS[meal.key].toLowerCase() });
        time = meal.at;
      }
      insertMeal(meal, next);
    }
  };

  entries.push({ type: "start", start: time, place: previous });
  mealsDue(day.stops[0]);

  day.stops.forEach((stop, index) => {
    if (stop.fixedTime) {
      const fixed = toMinutes(stop.fixedTime);
      const meal = pending[0];
      // Eat first when there is enough spare time before a fixed arrival.
      if (meal && !overrides[meal.key]?.skip && meal.at <= fixed) {
        const travel = previous ? estimateLeg(previous, stop, settings).minutes : 0;
        const startAt = Math.max(time, meal.at);
        if (fixed - startAt - travel >= meal.duration + 20) {
          if (startAt > time) {
            entries.push({ type: "wait", start: time, end: startAt, reason: MEAL_LABELS[meal.key].toLowerCase() });
            time = startAt;
          }
          insertMeal(pending.shift(), stop);
        }
      }
    }

    if (previous) addLeg(previous, stop);

    if (stop.fixedTime) {
      const fixed = toMinutes(stop.fixedTime);
      if (fixed > time) {
        entries.push({ type: "wait", start: time, end: fixed, stop });
        time = fixed;
      } else if (fixed < time) {
        warnings.push(
          `You can only reach ${stop.name} at about ${formatTime(time)}, which is after your fixed time of ${stop.fixedTime}. Move it earlier in the day.`
        );
      }
    }

    const cost = (stop.priceAdult || 0) * settings.adults + (stop.priceChild || 0) * settings.children;
    entries.push({ type: "stop", stop, index, start: time, end: time + stop.duration, cost });
    time += stop.duration;
    entryCost += cost;
    visitMin += stop.duration;
    previous = stop;

    const next = day.stops[index + 1] || (useHotel ? settings.hotel : null);
    mealsDue(next);
    if (index < day.stops.length - 1) time += buffer;
  });

  mealsDue(useHotel ? settings.hotel : null, true);

  if (useHotel) addLeg(previous, settings.hotel, { returning: true });

  entries.push({ type: "end", start: time, place: useHotel ? settings.hotel : null });

  if (time > toMinutes(settings.dayEnd)) {
    warnings.push(
      `This day ends at about ${formatTime(time)}, later than your planned finish of ${settings.dayEnd}. Remove a place, shorten a visit, or move something to another day.`
    );
  }

  const lastVisitEnd = Math.max(0, ...entries.filter((e) => e.type === "stop").map((e) => e.end));

  return {
    entries,
    warnings,
    start: toMinutes(settings.dayStart),
    end: time,
    lastVisitEnd,
    entryCost,
    travelCost: Math.round(travelCost),
    travelMin,
    visitMin,
    mealCost,
    food: mealCost + extras,
    total: entryCost + Math.round(travelCost) + mealCost + extras,
  };
}

function computeTrip(trip, ctx = {}) {
  const used = new Set();
  const days = trip.days.map((day) => computeDay(day, trip.settings, { ...ctx, used }));
  const totals = days.reduce(
    (sum, d) => ({
      entry: sum.entry + d.entryCost,
      transport: sum.transport + d.travelCost,
      meals: sum.meals + d.mealCost,
      food: sum.food + d.food,
    }),
    { entry: 0, transport: 0, meals: 0, food: 0 }
  );
  totals.extras = totals.food - totals.meals;
  totals.total = totals.entry + totals.transport + totals.food;
  totals.remaining = trip.settings.budget - totals.total;
  return { days, totals };
}
