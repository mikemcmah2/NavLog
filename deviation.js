// deviation.js — compass deviation card support.
// A deviation card lists, for a handful of magnetic headings (traditionally
// N, 030, 060, E, 120, 150, S, 210, 240, W, 300, 330), the compass deviation
// correction in degrees. We interpolate between the two nearest entries to
// get a correction for any magnetic heading, then CH = MH + deviation.

const STANDARD_HEADINGS = [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330];

function blankDeviationRows() {
  return STANDARD_HEADINGS.map((h) => ({ mh: h, dev: "" }));
}

/**
 * Interpolate deviation for a given magnetic heading, handling the 360/0 wrap.
 * rows: [{ mh: number, dev: number }, ...] (need not be exactly the 12 standard
 * headings — works with however many points were entered/digitized).
 */
function interpolateDeviation(rows, mh) {
  const clean = (rows || []).filter((r) => r.mh !== "" && r.dev !== "" && !isNaN(Number(r.mh)) && !isNaN(Number(r.dev)))
    .map((r) => ({ mh: Number(r.mh), dev: Number(r.dev) }));
  if (clean.length < 2) return 0;

  const sorted = [...clean].sort((a, b) => a.mh - b.mh);
  const target = NavMath.norm360(mh);

  // find bracketing pair, wrapping around 360 -> 0
  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i];
    const b = sorted[(i + 1) % sorted.length];
    const aMh = a.mh;
    let bMh = b.mh;
    if (bMh <= aMh) bMh += 360; // wrap
    let t = target;
    if (t < aMh) t += 360;
    if (t >= aMh && t <= bMh) {
      if (bMh === aMh) return a.dev;
      const frac = (t - aMh) / (bMh - aMh);
      return a.dev + frac * (b.dev - a.dev);
    }
  }
  return sorted[0].dev;
}

window.DeviationUtil = { STANDARD_HEADINGS, blankDeviationRows, interpolateDeviation };
