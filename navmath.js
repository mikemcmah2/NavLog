// navmath.js — wind correction angle, headings, ground speed, ETE/fuel math.

const toRad = (d) => (d * Math.PI) / 180;
const toDeg = (r) => (r * 180) / Math.PI;

function norm360(deg) {
  let d = deg % 360;
  if (d < 0) d += 360;
  return d;
}

/**
 * Solve the wind triangle.
 * @param {number} tc  True course (deg)
 * @param {number} tas True airspeed (kt)
 * @param {number} wd  Wind direction, FROM (deg true)
 * @param {number} wv  Wind velocity (kt)
 * @returns {{wca:number, th:number, gs:number}}
 */
function windTriangle(tc, tas, wd, wv) {
  if (!tas || tas <= 0) return { wca: 0, th: norm360(tc), gs: 0 };
  const diff = toRad(wd - tc);
  const sinWca = (wv * Math.sin(diff)) / tas;
  // Clamp for safety (wind speed > TAS would otherwise produce NaN)
  const clamped = Math.max(-1, Math.min(1, sinWca));
  const wcaRad = Math.asin(clamped);
  const wca = toDeg(wcaRad);
  const th = norm360(tc + wca);
  const gs = tas * Math.cos(wcaRad) - wv * Math.cos(diff);
  return { wca, th, gs: Math.max(0, gs) };
}

/**
 * Apply magnetic variation to true heading.
 * Convention: enter West variation as POSITIVE, East variation as NEGATIVE
 * (matches "East is least, West is best": True + West(+) = Magnetic; True - East(-) = Magnetic
 * simplifies to MH = TH + var when var is signed this way).
 */
function applyVariation(th, varSigned) {
  return norm360(th + (varSigned || 0));
}

/** Minutes of flight time for a leg, given distance (NM) and ground speed (kt). */
function legTimeMinutes(distanceNm, gsKt) {
  if (!gsKt || gsKt <= 0) return 0;
  return (distanceNm / gsKt) * 60;
}

/** Fuel burned (gal or lb, whatever units the fuel flow is in) over a time span. */
function fuelBurned(fuelFlowPerHr, minutes) {
  return (fuelFlowPerHr * minutes) / 60;
}

function formatHHMM(totalMinutes) {
  if (!isFinite(totalMinutes) || totalMinutes < 0) totalMinutes = 0;
  const h = Math.floor(totalMinutes / 60);
  const m = Math.round(totalMinutes % 60);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Add minutes to a "HH:MM" clock string, returns "HH:MM". */
function addMinutesToClock(hhmm, minutesToAdd) {
  if (!hhmm) return "";
  const [h, m] = hhmm.split(":").map(Number);
  let total = h * 60 + m + minutesToAdd;
  total = ((total % 1440) + 1440) % 1440;
  return formatHHMM(total);
}

window.NavMath = {
  windTriangle,
  applyVariation,
  legTimeMinutes,
  fuelBurned,
  formatHHMM,
  addMinutesToClock,
  norm360,
  toRad,
  toDeg,
};
