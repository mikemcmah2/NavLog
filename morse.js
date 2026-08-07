// morse.js — converts VOR/NDB identifiers to Morse code (visual dot/dash + timing pattern)

const MORSE_MAP = {
  A: ".-", B: "-...", C: "-.-.", D: "-..", E: ".", F: "..-.",
  G: "--.", H: "....", I: "..", J: ".---", K: "-.-", L: ".-..",
  M: "--", N: "-.", O: "---", P: ".--.", Q: "--.-", R: ".-.",
  S: "...", T: "-", U: "..-", V: "...-", W: ".--", X: "-..-",
  Y: "-.--", Z: "--..",
  0: "-----", 1: ".----", 2: "..---", 3: "...--", 4: "....-",
  5: ".....", 6: "-....", 7: "--...", 8: "---..", 9: "----.",
};

/**
 * Convert an identifier string (e.g. "OKK") into Morse code.
 * Returns { text, pattern } where pattern is an array of
 * { symbol: '.'|'-', letter: 'O' } for rendering, plus a flat string.
 */
function toMorse(identifier) {
  if (!identifier) return { text: "", letters: [] };
  const clean = identifier.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  const letters = clean.split("").map((ch) => ({
    letter: ch,
    code: MORSE_MAP[ch] || "",
  }));
  const text = letters.map((l) => l.code).join("  ");
  return { text, letters };
}

// Simple audible playback using the Web Audio API — handy for identifier practice.
function playMorse(identifier, wpm = 20) {
  const { letters } = toMorse(identifier);
  if (!letters.length) return;

  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const ditMs = 1200 / wpm; // standard PARIS timing
  let t = ctx.currentTime + 0.1;

  const beep = (durationMs) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = 700;
    osc.connect(gain);
    gain.connect(ctx.destination);
    gain.gain.setValueAtTime(0.2, t);
    osc.start(t);
    osc.stop(t + durationMs / 1000);
    t += durationMs / 1000 + ditMs / 1000; // inter-symbol gap
  };

  letters.forEach((l, li) => {
    l.code.split("").forEach((sym) => {
      beep(sym === "." ? ditMs : ditMs * 3);
    });
    if (li < letters.length - 1) t += (ditMs * 2) / 1000; // inter-letter gap
  });
}

window.MorseUtil = { toMorse, playMorse };
