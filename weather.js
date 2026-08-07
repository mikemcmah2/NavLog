// weather.js — free, keyless weather lookups.
//   Surface wind/temp + airport coordinates: aviationweather.gov (NWS/FAA public API)
//   Winds/temp aloft at arbitrary lat/lon + altitude: Open-Meteo pressure-level forecast
//
// Both are public APIs that don't require a key. Results are always meant to be
// reviewed/edited by the pilot before use — this is a training tool, not a
// certified flight-planning source.

// Standard atmosphere: approximate pressure altitude (ft) for common levels (hPa).
const PRESSURE_LEVELS_FT = [
  { hpa: 1000, ft: 364 },
  { hpa: 925, ft: 2500 },
  { hpa: 850, ft: 5000 },
  { hpa: 700, ft: 9880 },
  { hpa: 600, ft: 13800 },
  { hpa: 500, ft: 18300 },
  { hpa: 400, ft: 23600 },
  { hpa: 300, ft: 30100 },
];

function nearestPressureLevel(altitudeFt) {
  let best = PRESSURE_LEVELS_FT[0];
  let bestDiff = Infinity;
  for (const lvl of PRESSURE_LEVELS_FT) {
    const diff = Math.abs(lvl.ft - altitudeFt);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = lvl;
    }
  }
  return best;
}

/** Look up an airport's lat/lon from its ICAO/FAA identifier. Returns {lat, lon} or null. */
async function getAirportCoords(ident) {
  if (!ident) return null;
  const id = ident.trim().toUpperCase();
  const url = `https://aviationweather.gov/api/data/airport?ids=${encodeURIComponent(id)}&format=json`;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = await res.json();
    const row = Array.isArray(data) ? data[0] : data;
    if (!row || row.lat == null) return null;
    return { lat: row.lat, lon: row.lon };
  } catch (e) {
    console.error("getAirportCoords failed", e);
    return null;
  }
}

/** Current surface wind/temp for an airport identifier (METAR-derived). */
async function getSurfaceWx(ident) {
  if (!ident) return null;
  const id = ident.trim().toUpperCase();
  const url = `https://aviationweather.gov/api/data/metar?ids=${encodeURIComponent(id)}&format=json`;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = await res.json();
    const row = Array.isArray(data) ? data[0] : data;
    if (!row) return null;
    return {
      windDir: row.wdir ?? null, // true-north-referenced in most feeds; NOTE: METAR wdir is magnetic by convention, see UI note
      windSpeed: row.wspd ?? null,
      tempC: row.temp ?? null,
      raw: row.rawOb || "",
      source: "METAR",
    };
  } catch (e) {
    console.error("getSurfaceWx failed", e);
    return null;
  }
}

/** Winds + temp aloft at a lat/lon and target altitude, via Open-Meteo pressure levels. */
async function getWindsAloft(lat, lon, altitudeFt) {
  if (lat == null || lon == null) return null;
  const lvl = nearestPressureLevel(altitudeFt || 3000);
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    `&hourly=wind_speed_${lvl.hpa}hPa,wind_direction_${lvl.hpa}hPa,temperature_${lvl.hpa}hPa` +
    `&wind_speed_unit=kn&forecast_days=1&timezone=UTC`;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = await res.json();
    const hourly = data.hourly;
    if (!hourly) return null;
    // Pick the hour closest to "now" (UTC).
    const nowIso = new Date().toISOString().slice(0, 13); // "YYYY-MM-DDTHH"
    let idx = hourly.time.findIndex((t) => t.startsWith(nowIso));
    if (idx < 0) idx = 0;
    return {
      windDir: hourly[`wind_direction_${lvl.hpa}hPa`]?.[idx] ?? null,
      windSpeed: hourly[`wind_speed_${lvl.hpa}hPa`]?.[idx] ?? null,
      tempC: hourly[`temperature_${lvl.hpa}hPa`]?.[idx] ?? null,
      approximatedAtFt: lvl.ft,
      source: `Open-Meteo (${lvl.hpa}hPa level, ≈${lvl.ft} ft std atm)`,
    };
  } catch (e) {
    console.error("getWindsAloft failed", e);
    return null;
  }
}

/**
 * High-level helper: given a checkpoint identifier (airport code) and target
 * altitude, try surface wx first if altitude is low/near the field, otherwise
 * geocode the checkpoint and pull winds aloft. Always returns editable fields.
 */
async function lookupLegWeather(ident, altitudeFt) {
  const coords = await getAirportCoords(ident);
  if (!coords) {
    return { ok: false, reason: "no-coords", message: "Couldn't geocode that identifier — enter wind/temp manually." };
  }
  const aloft = await getWindsAloft(coords.lat, coords.lon, altitudeFt);
  if (!aloft) {
    return { ok: false, reason: "no-data", message: "Weather service unavailable — enter manually." };
  }
  return { ok: true, ...aloft, coords };
}

window.WxUtil = { getAirportCoords, getSurfaceWx, getWindsAloft, lookupLegWeather, nearestPressureLevel };
