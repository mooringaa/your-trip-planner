// Turns a day's list of stops into a timed schedule with travel legs, breaks, and costs.

const PACE_BUFFER_MIN = { relaxed: 30, normal: 15, packed: 5 };
const PACE_LABELS = {
  relaxed: "Relaxed",
  normal: "Balanced",
  packed: "Packed",
};

function computeDay(day, settings) {
  const entries = [];
  const warnings = [];
  const people = settings.adults + settings.children;
  const buffer = PACE_BUFFER_MIN[settings.pace] ?? 15;
  const useHotel = Boolean(settings.hotel && settings.useHotel);
  const lunchStart = toMinutes(settings.lunch.start);

  let time = toMinutes(settings.dayStart);
  let previous = useHotel ? settings.hotel : null;
  let lunchDone = !settings.lunch.enabled;
  let entryCost = 0;
  let travelCost = 0;
  let travelMin = 0;
  let visitMin = 0;

  const maybeLunch = () => {
    if (lunchDone || time < lunchStart - 30) return;
    entries.push({ type: "lunch", start: time, end: time + settings.lunch.duration });
    time += settings.lunch.duration;
    lunchDone = true;
  };

  entries.push({ type: "start", start: time, place: previous });

  day.stops.forEach((stop, index) => {
    if (previous) {
      const leg = estimateLeg(previous, stop, settings);
      entries.push({ type: "leg", from: previous, to: stop, start: time, ...leg });
      time += leg.minutes;
      travelCost += leg.cost;
      travelMin += leg.minutes;
    }

    if (stop.fixedTime) {
      const fixed = toMinutes(stop.fixedTime);
      if (fixed > time) {
        // Use the waiting time for lunch when it fits.
        const lunchAt = Math.max(time, lunchStart);
        if (!lunchDone && lunchAt + settings.lunch.duration <= fixed) {
          if (lunchAt > time) entries.push({ type: "wait", start: time, end: lunchAt, stop });
          entries.push({ type: "lunch", start: lunchAt, end: lunchAt + settings.lunch.duration });
          time = lunchAt + settings.lunch.duration;
          lunchDone = true;
        }
        if (fixed > time) entries.push({ type: "wait", start: time, end: fixed, stop });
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

    maybeLunch();
    if (index < day.stops.length - 1) time += buffer;
  });

  if (useHotel && day.stops.length) {
    const leg = estimateLeg(previous, settings.hotel, settings);
    entries.push({ type: "leg", from: previous, to: settings.hotel, start: time, returning: true, ...leg });
    time += leg.minutes;
    travelCost += leg.cost;
    travelMin += leg.minutes;
  }

  entries.push({ type: "end", start: time, place: useHotel ? settings.hotel : null });

  if (day.stops.length && time > toMinutes(settings.dayEnd)) {
    warnings.push(
      `This day ends at about ${formatTime(time)}, later than your planned finish of ${settings.dayEnd}. Remove a place, shorten a visit, or move something to another day.`
    );
  }

  const food = settings.foodPerPersonPerDay * people;

  return {
    entries,
    warnings,
    start: toMinutes(settings.dayStart),
    end: time,
    entryCost,
    travelCost: Math.round(travelCost),
    travelMin,
    visitMin,
    food,
    total: entryCost + Math.round(travelCost) + food,
  };
}

function computeTrip(trip) {
  const days = trip.days.map((day) => computeDay(day, trip.settings));
  const totals = days.reduce(
    (sum, d) => ({
      entry: sum.entry + d.entryCost,
      transport: sum.transport + d.travelCost,
      food: sum.food + d.food,
    }),
    { entry: 0, transport: 0, food: 0 }
  );
  totals.total = totals.entry + totals.transport + totals.food;
  totals.remaining = trip.settings.budget - totals.total;
  return { days, totals };
}
