// interpolate.js — linear / bilinear / trilinear interpolation over POH chart data.
//
// Chart data is stored as an array of "rows", each row a plain object whose keys
// are the axis names (e.g. "altitude", "temp", "weight") plus one or more
// output value names (e.g. "tas", "fuelFlow", "distance", "time"). This mirrors
// how a digitized POH table naturally comes out of the AI chart reader.
//
// Example row: { altitude: 6000, powerPct: 65, tas: 122, fuelFlow: 8.9 }

/** Clamp a value between the min/max present in a sorted list of axis values. */
function clamp(v, arr) {
  const min = Math.min(...arr);
  const max = Math.max(...arr);
  return Math.max(min, Math.min(max, v));
}

/** Find the two bracketing values in a sorted numeric array for target x. */
function bracket(sortedVals, x) {
  if (x <= sortedVals[0]) return [sortedVals[0], sortedVals[0]];
  if (x >= sortedVals[sortedVals.length - 1]) {
    const last = sortedVals[sortedVals.length - 1];
    return [last, last];
  }
  for (let i = 0; i < sortedVals.length - 1; i++) {
    if (x >= sortedVals[i] && x <= sortedVals[i + 1]) {
      return [sortedVals[i], sortedVals[i + 1]];
    }
  }
  return [sortedVals[0], sortedVals[sortedVals.length - 1]];
}

function lerp(x0, x1, y0, y1, x) {
  if (x1 === x0) return y0;
  return y0 + ((x - x0) * (y1 - y0)) / (x1 - x0);
}

/**
 * Linear interpolation on a single axis.
 * rows: [{ [axis]: number, ...outputs }]
 * Returns an object with each output field interpolated at `target`.
 */
function interpolate1D(rows, axis, target, outputFields) {
  const sorted = [...rows].sort((a, b) => a[axis] - b[axis]);
  const vals = sorted.map((r) => r[axis]);
  const t = clamp(target, vals);
  const [lo, hi] = bracket(vals, t);
  const rowLo = sorted.find((r) => r[axis] === lo);
  const rowHi = sorted.find((r) => r[axis] === hi);
  const result = {};
  for (const f of outputFields) {
    result[f] = lerp(lo, hi, rowLo[f], rowHi[f], t);
  }
  return result;
}

/**
 * Bilinear interpolation over two axes (e.g. altitude + temperature).
 * Requires the table to have (approximately) a full grid across axisA/axisB.
 * Falls back gracefully by nearest-available-row matching when the grid is
 * ragged (common with hand-digitized charts).
 */
function interpolate2D(rows, axisA, axisB, targetA, targetB, outputFields) {
  const aVals = [...new Set(rows.map((r) => r[axisA]))].sort((x, y) => x - y);
  const bVals = [...new Set(rows.map((r) => r[axisB]))].sort((x, y) => x - y);
  const ta = clamp(targetA, aVals);
  const tb = clamp(targetB, bVals);
  const [aLo, aHi] = bracket(aVals, ta);
  const [bLo, bHi] = bracket(bVals, tb);

  const findRow = (a, b) => {
    // exact match first
    let row = rows.find((r) => r[axisA] === a && r[axisB] === b);
    if (row) return row;
    // nearest neighbor fallback for ragged tables
    let best = null;
    let bestDist = Infinity;
    for (const r of rows) {
      const d = Math.abs(r[axisA] - a) + Math.abs(r[axisB] - b);
      if (d < bestDist) {
        bestDist = d;
        best = r;
      }
    }
    return best;
  };

  const r00 = findRow(aLo, bLo);
  const r10 = findRow(aHi, bLo);
  const r01 = findRow(aLo, bHi);
  const r11 = findRow(aHi, bHi);

  const result = {};
  for (const f of outputFields) {
    const top = lerp(aLo, aHi, r00[f], r10[f], ta);
    const bottom = lerp(aLo, aHi, r01[f], r11[f], ta);
    result[f] = lerp(bLo, bHi, top, bottom, tb);
  }
  return result;
}

/**
 * Trilinear interpolation over three axes (e.g. weight + pressure altitude + temp).
 * Used for takeoff / landing / climb charts.
 */
function interpolate3D(rows, axisA, axisB, axisC, targetA, targetB, targetC, outputFields) {
  const cVals = [...new Set(rows.map((r) => r[axisC]))].sort((x, y) => x - y);
  const tc = clamp(targetC, cVals);
  const [cLo, cHi] = bracket(cVals, tc);

  const rowsLo = rows.filter((r) => r[axisC] === cLo);
  const rowsHi = rows.filter((r) => r[axisC] === cHi);

  const resLo = interpolate2D(rowsLo.length ? rowsLo : rows, axisA, axisB, targetA, targetB, outputFields);
  const resHi = interpolate2D(rowsHi.length ? rowsHi : rows, axisA, axisB, targetA, targetB, outputFields);

  const result = {};
  for (const f of outputFields) {
    result[f] = lerp(cLo, cHi, resLo[f], resHi[f], tc);
  }
  return result;
}

window.Interp = { interpolate1D, interpolate2D, interpolate3D, clamp, bracket, lerp };
