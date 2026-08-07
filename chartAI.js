// chartAI.js — sends a photographed POH performance chart to Claude's vision API
// and asks it to digitize the chart into a structured JSON data table that the
// interpolation engine can use. Requires the user's own Anthropic API key
// (Settings panel), stored only in localStorage, sent only to api.anthropic.com.

const CHART_SCHEMAS = {
  cruise: {
    axes: ["altitude", "powerPct", "tempC"],
    outputs: ["tas", "fuelFlow"],
    description:
      "a cruise performance table showing, for combinations of pressure altitude, " +
      "percent power, and temperature (often 'standard temp' or ISA +/- offsets), " +
      "the resulting true airspeed (TAS, knots) and fuel flow (gal/hr or lb/hr).",
  },
  climb: {
    axes: ["altitude", "weight", "tempC"],
    outputs: ["timeMin", "fuelUsed", "distanceNm"],
    description:
      "a climb performance table showing, for pressure altitude, aircraft weight, " +
      "and temperature, the cumulative time (minutes), fuel used, and distance " +
      "covered from sea level (or a stated baseline) to that altitude.",
  },
  takeoff: {
    axes: ["weight", "altitude", "tempC"],
    outputs: ["groundRoll", "distOver50ft"],
    description:
      "a takeoff distance table showing, for aircraft weight, pressure altitude, " +
      "and temperature, the ground roll and total distance to clear a 50 ft obstacle.",
  },
  landing: {
    axes: ["weight", "altitude", "tempC"],
    outputs: ["groundRoll", "distOver50ft"],
    description:
      "a landing distance table showing, for aircraft weight, pressure altitude, " +
      "and temperature, the ground roll and total distance to clear a 50 ft obstacle.",
  },
  deviation: {
    axes: ["mh"],
    outputs: ["dev"],
    description:
      "a compass deviation card — typically a small table or placard near a magnetic " +
      "compass listing headings (N, 030, 060, E, 120, 150, S, 210, 240, W, 300, 330, " +
      "or similar) and the compass deviation correction in degrees for each, often " +
      "with a For/Steer format (For 030 Steer 032, meaning a +2 deviation).",
  },
};

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result.split(",")[1]);
    r.onerror = () => reject(new Error("Could not read image file"));
    r.readAsDataURL(file);
  });
}

/**
 * Digitize a POH chart image into a structured data table.
 * @param {File} imageFile
 * @param {'cruise'|'climb'|'takeoff'|'landing'} chartType
 * @param {string} apiKey
 * @returns {Promise<{rows: object[], notes: string}>}
 */
async function digitizeChart(imageFile, chartType, apiKey) {
  if (!apiKey) throw new Error("No Anthropic API key set. Add one in Settings.");
  const schema = CHART_SCHEMAS[chartType];
  if (!schema) throw new Error(`Unknown chart type: ${chartType}`);

  const base64 = await fileToBase64(imageFile);
  const mediaType = imageFile.type || "image/jpeg";

  const prompt =
    `This image is ${schema.description}\n\n` +
    `Read every data point you can find in the chart/table and return ONLY a JSON object ` +
    `(no markdown fences, no commentary) with this exact shape:\n` +
    `{"rows": [{ ${schema.axes.map((a) => `"${a}": number`).join(", ")}, ` +
    `${schema.outputs.map((o) => `"${o}": number`).join(", ")} }, ...], ` +
    `"notes": "any caveats, assumed units, or illegible sections"}\n\n` +
    `Units: infer from labels on the chart (e.g. gal/hr vs lb/hr, ft vs m) and note the ` +
    `assumed units in "notes". If the chart uses interpolation lines/grids rather than a ` +
    `discrete table, sample enough grid intersections (at least 3 per axis) to reconstruct ` +
    `it faithfully. Return every row you can read — more rows gives better interpolation.`;

  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true",
    },
    body: JSON.stringify({
      model: "claude-sonnet-4-6",
      max_tokens: 4000,
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: mediaType, data: base64 } },
            { type: "text", text: prompt },
          ],
        },
      ],
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    throw new Error(`Anthropic API error (${response.status}): ${errText.slice(0, 300)}`);
  }

  const data = await response.json();
  const textBlock = (data.content || []).find((b) => b.type === "text");
  if (!textBlock) throw new Error("No text response from model.");

  let cleaned = textBlock.text.trim().replace(/^```json/i, "").replace(/^```/, "").replace(/```$/, "");
  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch (e) {
    throw new Error("Model response wasn't valid JSON. Try a clearer photo, or edit the table manually.");
  }
  if (!Array.isArray(parsed.rows)) throw new Error("Model response missing 'rows' array.");
  return parsed;
}

window.ChartAI = { digitizeChart, CHART_SCHEMAS };
