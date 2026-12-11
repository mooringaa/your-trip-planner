# Your Trip Planner

A free, browser-based trip planner. It asks you about your trip, then lets you build each day yourself while it works out the schedule, travel between places, directions, and costs.

## How it works

1. **Trip questions.** A step-by-step setup asks for your destination, dates, travellers, accommodation, daily start and end times, pace, lunch break, how you get around (with local prices), budget, and interests.
2. **Add places.** Search any place in your destination, pick from suggestions that match your interests, or save places for later.
3. **Plan each day.** For every place you choose how long to stay, the ticket prices, an optional fixed arrival time, and notes. Reorder places by dragging or with the arrow buttons, or move them to another day.
4. **See the result.** Each day shows a timed schedule, every leg between places (mode, distance, estimated time, cost, and a link to directions), lunch breaks, warnings when a day runs too long, and a budget summary for the whole trip. The map shows the day's route.

Plans are saved in your browser automatically. Use **Export** and **Import** to back up a plan or move it to another device.

## Usage

Open `index.html` in a browser, or visit the GitHub Pages site. An internet connection is needed for search, suggestions, and the map.

## Project structure

```
index.html        Page layout
style.css         Styles
app.js            App state and start-up
js/utils.js       Formatting and time helpers
js/geo.js         Distances, travel estimates, place search, suggestions
js/schedule.js    Builds each day's schedule and the budget totals
js/storage.js     Browser storage, export, and import
js/wizard.js      The trip questions
js/planner.js     The planning screen and map
```

## Estimates

Travel times are estimated from straight-line distance multiplied by 1.3, at about 4.5 km/h walking, 20 km/h public transport (plus 10 minutes of waiting), 22 km/h by taxi, and 25 km/h by car. Every leg links to Google Maps directions for an exact route. Prices come from what you enter.

## Tech

HTML, CSS, and JavaScript with no build step. Leaflet and OpenStreetMap for the map, Nominatim for place search, and the Overpass API for suggestions. No paid APIs and no API keys.
