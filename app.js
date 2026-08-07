// app.js — application state, rendering, and event wiring for the NAVLOG tool.
// No framework: plain DOM + event delegation, keeping the project dependency-free
// so it deploys straight to GitHub Pages with no build step.

(function () {
  "use strict";

  // ---------------------------------------------------------------------
  // STATE
  // ---------------------------------------------------------------------
  let navlog = blankNavlog();
  let activeChartType = null; // for the chart-import modal
  let activeProfileId = null; // profile currently open in the profile editor
  let lastDigitizedRows = null;

  function blankNavlog() {
    return {
      id: uid(),
      tailNumber: "",
      date: new Date().toISOString().slice(0, 10),
      flightRules: "VFR",
      profileId: "",
      timeOff: "",
      blockOut: "",
      blockIn: "",
      payload: 0,
      startFuel: 0,
      legs: [blankLeg(true), blankLeg()],
      radioContacts: [
        { label: "Flight Service", freq: "122.2" },
        { label: "Flight Watch", freq: "122.0" },
        { label: "ATIS", freq: "" },
        { label: "Apch", freq: "" },
        { label: "TWR", freq: "" },
        { label: "GND", freq: "" },
        { label: "Clear", freq: "" },
        { label: "UNI", freq: "" },
        { label: "FSS", freq: "" },
      ],
      toPerf: { weight: "", alt: "", temp: "", groundRoll: null, dist50: null },
      ldgPerf: { weight: "", alt: "", temp: "", groundRoll: null, dist50: null },
    };
  }

  function blankLeg(isOrigin) {
    return {
      id: uid(),
      windDir: "", windVel: "", tempC: "",
      powerPct: "", tas: "",
      tc: "", varSigned: "",
      altitude: "",
      checkpoint: "", ident: "", freq: "",
      route: "",
      dist: "",
      ate: "", ata: "",
      isClimbLeg: false,
      isOrigin: !!isOrigin,
    };
  }

  // ---------------------------------------------------------------------
  // DOM HELPERS
  // ---------------------------------------------------------------------
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $all = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  function toast(msg, isError) {
    const el = $("#toast");
    el.textContent = msg;
    el.style.borderColor = isError ? "var(--red)" : "var(--amber-dim)";
    el.classList.add("show");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove("show"), 3200);
  }

  function openModal(id) { $("#" + id).classList.add("open"); }
  function closeModal(id) { $("#" + id).classList.remove("open"); }

  // ---------------------------------------------------------------------
  // CALCULATIONS
  // ---------------------------------------------------------------------

  function getProfile() {
    return navlog.profileId ? Store.getProfile(navlog.profileId) : null;
  }

  function cruiseTasFuelFlow(leg, profile) {
    if (!profile || !profile.charts?.cruise?.rows?.length) return { tas: Number(leg.tas) || 0, fuelFlow: null };
    const alt = Number(leg.altitude) || 0;
    const pwr = Number(leg.powerPct) || 65;
    const temp = leg.tempC !== "" ? Number(leg.tempC) : 15;
    try {
      const res = Interp.interpolate3D(
        profile.charts.cruise.rows, "altitude", "powerPct", "tempC",
        alt, pwr, temp, ["tas", "fuelFlow"]
      );
      return res;
    } catch (e) {
      return { tas: Number(leg.tas) || 0, fuelFlow: null };
    }
  }

  function climbPerf(profile, weight, altitude, tempC) {
    if (!profile || !profile.charts?.climb?.rows?.length) return null;
    try {
      return Interp.interpolate3D(
        profile.charts.climb.rows, "altitude", "weight", "tempC",
        altitude, weight, tempC, ["timeMin", "fuelUsed", "distanceNm"]
      );
    } catch (e) {
      return null;
    }
  }

  function toLdgPerf(profile, chartKey, weight, altitude, tempC) {
    if (!profile || !profile.charts?.[chartKey]?.rows?.length) return null;
    try {
      return Interp.interpolate3D(
        profile.charts[chartKey].rows, "weight", "altitude", "tempC",
        weight, altitude, tempC, ["groundRoll", "distOver50ft"]
      );
    } catch (e) {
      return null;
    }
  }

  /** Recompute every derived value for the whole navlog. Pure function of state -> view. */
  function computeAll() {
    const profile = getProfile();
    let cumMinutes = 0;
    let fuelRemaining = Number(navlog.startFuel) || 0;
    let totalDist = 0;
    let totalFuel = 0;

    const results = navlog.legs.map((leg, idx) => {
      const tc = Number(leg.tc) || 0;
      const wd = Number(leg.windDir) || 0;
      const wv = Number(leg.windVel) || 0;
      const dist = Number(leg.dist) || 0;

      // TAS: profile-driven if a cruise chart exists and no manual override typed differently
      const cf = cruiseTasFuelFlow(leg, profile);
      const tas = leg.tas !== "" ? Number(leg.tas) : cf.tas;

      const { wca, th, gs } = NavMath.windTriangle(tc, tas, wd, wv);
      const mh = NavMath.applyVariation(th, Number(leg.varSigned) || 0);
      const devRows = profile?.deviationCard?.rows;
      const devCorrection = devRows && devRows.length >= 2 ? DeviationUtil.interpolateDeviation(devRows, mh) : 0;
      const ch = NavMath.norm360(mh + devCorrection);

      let ete = NavMath.legTimeMinutes(dist, gs);
      let fuelFlow = cf.fuelFlow;
      let legFuel = fuelFlow != null ? NavMath.fuelBurned(fuelFlow, ete) : null;
      let climbInfo = null;

      // Climb leg: blend climb-chart time/fuel/distance for the climb portion.
      if (leg.isClimbLeg && profile) {
        const tow = Number($("#calcTOW")?.dataset.value) || Number(navlog.startFuel) + (Number($("#fldEmptyWt")?.value) || 0);
        climbInfo = climbPerf(profile, tow, Number(leg.altitude) || 0, Number(leg.tempC) || 15);
        if (climbInfo) {
          const climbDist = Math.min(climbInfo.distanceNm, dist);
          const cruiseDist = Math.max(0, dist - climbDist);
          const cruiseTime = NavMath.legTimeMinutes(cruiseDist, gs);
          const cruiseFuel = fuelFlow != null ? NavMath.fuelBurned(fuelFlow, cruiseTime) : 0;
          ete = climbInfo.timeMin + cruiseTime;
          legFuel = climbInfo.fuelUsed + cruiseFuel;
        }
      }

      cumMinutes += ete;
      if (legFuel != null) {
        fuelRemaining -= legFuel;
        totalFuel += legFuel;
      }
      totalDist += dist;

      const eta = navlog.timeOff ? NavMath.addMinutesToClock(navlog.timeOff, cumMinutes) : "";

      return {
        leg, tas, wca, th, mh, ch, gs, ete, legFuel, fuelRemaining,
        eta, climbInfo, cumMinutes,
      };
    });

    return { results, totalDist, totalMinutes: cumMinutes, totalFuel, fuelRemaining, profile };
  }

  function computeWeights(computed) {
    const emptyWt = Number($("#fldEmptyWt").value) || 0;
    const payload = Number(navlog.payload) || 0;
    const startFuel = Number(navlog.startFuel) || 0;
    const fuelWeightPerGal = 6; // avgas ~6 lb/gal, used only if profile is in lb mode elsewhere; kept simple here
    const zfw = emptyWt + payload;
    const tow = zfw + startFuel * fuelWeightPerGal;
    const fuelBurnedTotal = computed.totalFuel || 0;
    const landingWt = tow - fuelBurnedTotal * fuelWeightPerGal;
    return { zfw, tow, fuelBurnedTotal, landingWt };
  }

  // ---------------------------------------------------------------------
  // RENDERING
  // ---------------------------------------------------------------------

  function render() {
    renderHeader();
    renderLegs();
    renderRadioContacts();
    renderWeights();
  }

  function renderHeader() {
    $("#fldTailNumber").value = navlog.tailNumber;
    $("#fldDate").value = navlog.date;
    $("#fldTimeOff").value = navlog.timeOff;
    $("#fldBlockOut").value = navlog.blockOut;
    $("#fldBlockIn").value = navlog.blockIn;
    $("#fldPayload").value = navlog.payload;
    $("#fldStartFuel").value = navlog.startFuel;

    $all("#fldFlightRules .toggle").forEach((b) =>
      b.classList.toggle("active", b.dataset.val === navlog.flightRules)
    );

    const sel = $("#fldProfile");
    const profiles = Store.getProfiles();
    sel.innerHTML = '<option value="">— none selected —</option>' +
      profiles.map((p) => `<option value="${p.id}">${escapeHtml(p.name)}</option>`).join("");
    sel.value = navlog.profileId || "";

    const profile = getProfile();
    $("#fldEmptyWt").value = profile ? profile.emptyWeight || "" : "";
  }

  function renderLegs() {
    const { results, totalDist, totalMinutes, totalFuel } = computeAll();
    const tbody = $("#legsBody");
    tbody.innerHTML = results.map((r, i) => legRowHtml(r, i)).join("");
    $("#totDist").textContent = totalDist.toFixed(1);
    $("#totTime").textContent = NavMath.formatHHMM(totalMinutes);
    $("#totFuel").textContent = totalFuel.toFixed(1);

    // Morse displays
    results.forEach((r) => {
      const el = $(`.morse-line[data-leg="${r.leg.id}"]`);
      if (el) {
        const m = MorseUtil.toMorse(r.leg.ident);
        el.textContent = m.text;
      }
    });
  }

  function legRowHtml(r, index) {
    const l = r.leg;
    const fmt = (n, d) => (n == null || isNaN(n) ? "—" : n.toFixed(d ?? 1));
    return `
    <tr data-id="${l.id}" class="${l.isClimbLeg ? "climb-leg" : ""} ${l.isOrigin ? "origin-leg" : ""}">
      <td><input data-f="windDir" value="${l.windDir}" placeholder="Dir°" inputmode="numeric" /></td>
      <td><input data-f="windVel" value="${l.windVel}" placeholder="Kt" inputmode="numeric" /></td>
      <td><input data-f="tempC" value="${l.tempC}" placeholder="°C" inputmode="numeric" /></td>
      <td>
        <input data-f="powerPct" value="${l.powerPct}" placeholder="%pwr" inputmode="numeric" style="margin-bottom:2px" />
        <input data-f="tas" value="${l.tas}" placeholder="${fmt(r.tas, 0)}" title="Leave blank to use chart-interpolated TAS" />
      </td>
      <td><input data-f="tc" value="${l.tc}" placeholder="TC°" inputmode="numeric" /></td>
      <td class="computed">${fmt(r.wca, 1)}</td>
      <td class="computed">${fmt(r.th, 0)}</td>
      <td><input data-f="varSigned" value="${l.varSigned}" placeholder="±Var" inputmode="numeric" title="West = positive, East = negative" /></td>
      <td class="computed">${fmt(r.mh, 0)}</td>
      <td class="computed" title="Compass heading (MH + deviation from profile's deviation card)">${fmt(r.ch, 0)}</td>
      <td><input data-f="altitude" value="${l.altitude}" placeholder="ft" inputmode="numeric" /></td>
      <td class="checkpoint-cell">
        ${l.isOrigin ? '<span class="origin-tag">ORIGIN</span>' : ""}
        <input data-f="checkpoint" value="${escapeAttr(l.checkpoint)}" placeholder="${l.isOrigin ? "Departure airport" : "Checkpoint / waypoint"}" />
      </td>
      <td>
        <input data-f="ident" value="${escapeAttr(l.ident)}" placeholder="Ident" />
        <div class="morse-line" data-leg="${l.id}"></div>
      </td>
      <td><input data-f="freq" value="${escapeAttr(l.freq)}" placeholder="Freq" /></td>
      <td class="route-cell"><input data-f="route" value="${escapeAttr(l.route)}" placeholder="Route" /></td>
      <td><input data-f="dist" value="${l.dist}" placeholder="NM" inputmode="numeric" /></td>
      <td class="computed">${fmt(r.gs, 0)}</td>
      <td class="computed">${NavMath.formatHHMM(r.ete)}</td>
      <td class="computed">${r.eta || "—"}</td>
      <td><input data-f="ate" value="${l.ate}" placeholder="HH:MM" /></td>
      <td><input data-f="ata" value="${l.ata}" placeholder="HH:MM" /></td>
      <td class="computed">${fmt(r.legFuel, 1)}</td>
      <td class="computed">${fmt(r.fuelRemaining, 1)}</td>
      <td>
        <div class="leg-actions">
          <button data-act="wx" title="Look up wind/temp for this checkpoint">Wx</button>
          <button data-act="climb" title="Toggle climb leg">${l.isClimbLeg ? "✓Climb" : "Climb"}</button>
          <button data-act="del" title="Delete leg">✕</button>
        </div>
      </td>
    </tr>`;
  }

  function renderRadioContacts() {
    const el = $("#radioContacts");
    el.innerHTML = navlog.radioContacts.map((c, i) => `
      <div class="radio-row" data-idx="${i}">
        <input data-rf="label" value="${escapeAttr(c.label)}" placeholder="Contact" />
        <input data-rf="freq" value="${escapeAttr(c.freq)}" placeholder="Freq" />
        <button data-ract="del" title="Remove">✕</button>
      </div>`).join("");
  }

  function renderWeights() {
    const computed = computeAll();
    const w = computeWeights(computed);
    $("#calcZFW").textContent = w.zfw ? w.zfw.toFixed(0) + " lb" : "—";
    $("#calcTOW").textContent = w.tow ? w.tow.toFixed(0) + " lb" : "—";
    $("#calcTOW").dataset.value = w.tow || 0;
    $("#calcFuelBurned").textContent = w.fuelBurnedTotal ? w.fuelBurnedTotal.toFixed(1) + " gal" : "—";
    $("#calcLW").textContent = w.landingWt ? w.landingWt.toFixed(0) + " lb" : "—";
  }

  function escapeHtml(s) { return String(s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
  function escapeAttr(s) { return escapeHtml(s); }

  // ---------------------------------------------------------------------
  // EVENT WIRING — header
  // ---------------------------------------------------------------------

  $("#fldTailNumber").addEventListener("input", (e) => (navlog.tailNumber = e.target.value));
  $("#fldDate").addEventListener("input", (e) => (navlog.date = e.target.value));
  $("#fldTimeOff").addEventListener("input", (e) => { navlog.timeOff = e.target.value; renderLegs(); });
  $("#fldBlockOut").addEventListener("input", (e) => (navlog.blockOut = e.target.value));
  $("#fldBlockIn").addEventListener("input", (e) => (navlog.blockIn = e.target.value));
  $("#fldPayload").addEventListener("input", (e) => { navlog.payload = e.target.value; renderWeights(); });
  $("#fldStartFuel").addEventListener("input", (e) => { navlog.startFuel = e.target.value; renderLegs(); renderWeights(); });
  $("#fldProfile").addEventListener("change", (e) => { navlog.profileId = e.target.value; render(); });

  $("#fldFlightRules").addEventListener("click", (e) => {
    const btn = e.target.closest(".toggle");
    if (!btn) return;
    navlog.flightRules = btn.dataset.val;
    renderHeader();
  });

  // ---------------------------------------------------------------------
  // EVENT WIRING — legs table (delegated)
  // ---------------------------------------------------------------------

  $("#legsBody").addEventListener("input", (e) => {
    const tr = e.target.closest("tr");
    const leg = navlog.legs.find((l) => l.id === tr.dataset.id);
    const f = e.target.dataset.f;
    if (!leg || !f) return;
    leg[f] = e.target.value;
    // Recompute + rerender, but preserve focus by only re-rendering computed cells is complex;
    // simplest robust approach: full re-render but restore focus/selection.
    const active = document.activeElement;
    const focusInfo = active && active.dataset.f ? { id: tr.dataset.id, f: active.dataset.f, sel: [active.selectionStart, active.selectionEnd] } : null;
    renderLegs();
    renderWeights();
    if (focusInfo) {
      const newEl = document.querySelector(`tr[data-id="${focusInfo.id}"] input[data-f="${focusInfo.f}"]`);
      if (newEl) {
        newEl.focus();
        try { newEl.setSelectionRange(focusInfo.sel[0], focusInfo.sel[1]); } catch (_) {}
      }
    }
  });

  $("#legsBody").addEventListener("click", async (e) => {
    const btn = e.target.closest("button[data-act]");
    if (!btn) return;
    const tr = btn.closest("tr");
    const leg = navlog.legs.find((l) => l.id === tr.dataset.id);
    if (!leg) return;

    if (btn.dataset.act === "del") {
      navlog.legs = navlog.legs.filter((l) => l.id !== leg.id);
      if (!navlog.legs.length) navlog.legs.push(blankLeg(true));
      renderLegs(); renderWeights();
    } else if (btn.dataset.act === "climb") {
      leg.isClimbLeg = !leg.isClimbLeg;
      renderLegs(); renderWeights();
    } else if (btn.dataset.act === "wx") {
      btn.textContent = "…";
      const wx = await WxUtil.lookupLegWeather(leg.ident || leg.checkpoint, Number(leg.altitude) || 3000);
      if (wx.ok) {
        leg.windDir = Math.round(wx.windDir);
        leg.windVel = Math.round(wx.windSpeed);
        leg.tempC = Math.round(wx.tempC);
        toast(`Wind/temp filled from ${wx.source} — review before use.`);
      } else {
        toast(wx.message, true);
      }
      renderLegs(); renderWeights();
    }
  });

  $("#btnAddLeg").addEventListener("click", () => {
    navlog.legs.push(blankLeg());
    renderLegs();
  });

  // ---------------------------------------------------------------------
  // EVENT WIRING — radio contacts
  // ---------------------------------------------------------------------

  $("#radioContacts").addEventListener("input", (e) => {
    const row = e.target.closest(".radio-row");
    const idx = Number(row.dataset.idx);
    navlog.radioContacts[idx][e.target.dataset.rf] = e.target.value;
  });
  $("#radioContacts").addEventListener("click", (e) => {
    if (e.target.dataset.ract !== "del") return;
    const row = e.target.closest(".radio-row");
    navlog.radioContacts.splice(Number(row.dataset.idx), 1);
    renderRadioContacts();
  });
  $("#btnAddRadio").addEventListener("click", () => {
    navlog.radioContacts.push({ label: "", freq: "" });
    renderRadioContacts();
  });

  // ---------------------------------------------------------------------
  // EVENT WIRING — takeoff / landing performance
  // ---------------------------------------------------------------------

  $("#btnCalcTO").addEventListener("click", () => {
    const profile = getProfile();
    const weight = Number($("#toWeight").value);
    const alt = Number($("#toAlt").value);
    const temp = Number($("#toTemp").value);
    const res = toLdgPerf(profile, "takeoff", weight, alt, temp);
    if (!res) { toast("No takeoff chart loaded for this profile.", true); return; }
    $("#toGroundRoll").textContent = res.groundRoll.toFixed(0) + " ft";
    $("#toDist50").textContent = res.distOver50ft.toFixed(0) + " ft";
  });
  $("#btnCalcLdg").addEventListener("click", () => {
    const profile = getProfile();
    const weight = Number($("#ldgWeight").value);
    const alt = Number($("#ldgAlt").value);
    const temp = Number($("#ldgTemp").value);
    const res = toLdgPerf(profile, "landing", weight, alt, temp);
    if (!res) { toast("No landing chart loaded for this profile.", true); return; }
    $("#ldgGroundRoll").textContent = res.groundRoll.toFixed(0) + " ft";
    $("#ldgDist50").textContent = res.distOver50ft.toFixed(0) + " ft";
  });

  // ---------------------------------------------------------------------
  // NAVLOG save / open / new
  // ---------------------------------------------------------------------

  $("#btnNewLog").addEventListener("click", () => {
    if (!confirm("Start a new navlog? Unsaved changes will be lost.")) return;
    navlog = blankNavlog();
    render();
  });

  $("#btnSaveLog").addEventListener("click", () => {
    Store.saveNavlog(navlog);
    toast("Navlog saved.");
  });

  $("#btnOpenLog").addEventListener("click", () => {
    const list = Store.getNavlogs();
    $("#navlogListItems").innerHTML = list.length
      ? list.map((l) => `
        <div class="navlog-list-item">
          <span>${escapeHtml(l.tailNumber || "Untitled")} — ${escapeHtml(l.date || "")}</span>
          <span>
            <button class="btn btn-small btn-primary" data-open="${l.id}">Open</button>
            <button class="btn btn-small btn-ghost" data-del="${l.id}">Delete</button>
          </span>
        </div>`).join("")
      : `<p class="muted">No saved navlogs yet.</p>`;
    openModal("modalOpen");
  });

  $("#navlogListItems").addEventListener("click", (e) => {
    const openId = e.target.dataset.open;
    const delId = e.target.dataset.del;
    if (openId) {
      const l = Store.getNavlog(openId);
      if (l) { navlog = l; render(); closeModal("modalOpen"); toast("Navlog loaded."); }
    } else if (delId) {
      if (confirm("Delete this navlog?")) {
        Store.deleteNavlog(delId);
        $("#btnOpenLog").click();
      }
    }
  });

  // ---------------------------------------------------------------------
  // PROFILE MANAGER
  // ---------------------------------------------------------------------

  const CHART_LABELS = {
    cruise: "Cruise Performance",
    climb: "Climb Performance",
    takeoff: "Takeoff Distance",
    landing: "Landing Distance",
  };

  $("#btnProfiles").addEventListener("click", () => { renderProfileList(); openModal("modalProfiles"); });

  function renderProfileList() {
    const profiles = Store.getProfiles();
    $("#profileListItems").innerHTML = profiles.map((p) => `
      <div class="profile-item ${p.id === activeProfileId ? "active" : ""}" data-id="${p.id}">
        ${escapeHtml(p.name || "Unnamed")}
      </div>`).join("") || `<p class="muted small">No profiles yet.</p>`;
    if (activeProfileId) renderProfileEditor(activeProfileId);
  }

  $("#profileListItems").addEventListener("click", (e) => {
    const item = e.target.closest(".profile-item");
    if (!item) return;
    activeProfileId = item.dataset.id;
    renderProfileList();
  });

  $("#btnNewProfile").addEventListener("click", () => {
    const name = prompt("Profile name (e.g. \"N12345 – C172S\"):");
    if (!name) return;
    const profile = {
      id: uid(), name, tailNumber: "", emptyWeight: 0,
      charts: { cruise: { rows: [] }, climb: { rows: [] }, takeoff: { rows: [] }, landing: { rows: [] } },
    };
    Store.saveProfile(profile);
    activeProfileId = profile.id;
    renderProfileList();
  });

  function renderProfileEditor(id) {
    const p = Store.getProfile(id);
    if (!p) return;
    $("#profileEditor").innerHTML = `
      <div class="field"><label>Profile Name</label><input id="peName" value="${escapeAttr(p.name)}" /></div>
      <div class="field"><label>Empty Weight (lb)</label><input id="peEmptyWt" type="number" value="${p.emptyWeight || ""}" /></div>
      <div style="display:flex; gap:8px; margin:10px 0;">
        <button id="peSave" class="btn btn-primary btn-small">Save</button>
        <button id="peDelete" class="btn btn-ghost btn-small">Delete Profile</button>
      </div>
      <hr/>
      <div id="chartSlots">
        ${Object.keys(CHART_LABELS).map((key) => {
          const rows = p.charts?.[key]?.rows || [];
          return `
          <div class="chart-slot">
            <div>
              <strong>${CHART_LABELS[key]}</strong><br/>
              <span class="chart-status ${rows.length ? "ready" : ""}">${rows.length ? rows.length + " data points loaded" : "Not imported"}</span>
            </div>
            <button class="btn btn-ghost btn-small" data-chart="${key}">Import / Edit</button>
          </div>`;
        }).join("")}
        <div class="chart-slot">
          <div>
            <strong>Compass Deviation Card</strong><br/>
            <span class="chart-status ${(p.deviationCard?.rows || []).filter(r=>r.dev!=="" && r.dev!=null).length ? "ready" : ""}">
              ${(p.deviationCard?.rows || []).filter(r=>r.dev!=="" && r.dev!=null).length
                ? (p.deviationCard.rows.filter(r=>r.dev!=="" && r.dev!=null).length) + " headings entered"
                : "Not entered"}
            </span>
          </div>
          <button class="btn btn-ghost btn-small" id="btnEditDeviation">Enter / Import</button>
        </div>
      </div>`;

    $("#btnEditDeviation").addEventListener("click", () => openDeviationModal(p.id));

    $("#peSave").addEventListener("click", () => {
      p.name = $("#peName").value;
      p.emptyWeight = Number($("#peEmptyWt").value) || 0;
      Store.saveProfile(p);
      toast("Profile saved.");
      render();
      renderProfileList();
    });
    $("#peDelete").addEventListener("click", () => {
      if (!confirm("Delete this profile and its charts?")) return;
      Store.deleteProfile(p.id);
      activeProfileId = null;
      renderProfileList();
      render();
    });
    $all("[data-chart]", $("#chartSlots")).forEach((btn) => {
      btn.addEventListener("click", () => openChartModal(p.id, btn.dataset.chart));
    });
  }

  // ---------------------------------------------------------------------
  // CHART IMPORT / AI DIGITIZE
  // ---------------------------------------------------------------------

  function openChartModal(profileId, chartType) {
    activeProfileId = profileId;
    activeChartType = chartType;
    lastDigitizedRows = null;
    $("#chartModalTitle").textContent = "Import: " + CHART_LABELS[chartType];
    $("#chartModalDesc").textContent = "Description: " + ChartAI.CHART_SCHEMAS[chartType].description;
    $("#chartFileInput").value = "";
    $("#chartImgPreview").innerHTML = "";
    $("#chartDigitizeStatus").textContent = "";

    const profile = Store.getProfile(profileId);
    const existingRows = profile?.charts?.[chartType]?.rows || [];
    renderChartTableEditor(existingRows, chartType);
    openModal("modalChart");
  }

  $("#chartFileInput").addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    $("#chartImgPreview").innerHTML = `<img src="${url}" alt="Chart preview" />`;
  });

  $("#btnDigitize").addEventListener("click", async () => {
    const file = $("#chartFileInput").files[0];
    if (!file) { toast("Choose a chart image first.", true); return; }
    const settings = Store.getSettings();
    if (!settings.anthropicApiKey) { toast("Add your Anthropic API key in Settings first.", true); openModal("modalSettings"); return; }

    $("#chartDigitizeStatus").textContent = "Reading chart with Claude…";
    try {
      const result = await ChartAI.digitizeChart(file, activeChartType, settings.anthropicApiKey);
      lastDigitizedRows = result.rows;
      $("#chartDigitizeStatus").textContent = `Read ${result.rows.length} data points. ${result.notes || ""} Review below, then Save.`;
      renderChartTableEditor(result.rows, activeChartType);
    } catch (err) {
      $("#chartDigitizeStatus").textContent = "";
      toast(err.message, true);
    }
  });

  function renderChartTableEditor(rows, chartType) {
    const schema = ChartAI.CHART_SCHEMAS[chartType];
    const cols = [...schema.axes, ...schema.outputs];
    const container = $("#chartTableEditor");
    if (!rows.length) {
      container.innerHTML = `<p class="muted small">No data yet. Import a photo above, or add rows manually.</p>
        <button id="btnAddRow" class="btn btn-ghost btn-small">+ Add Row Manually</button>
        <button id="btnSaveChart" class="btn btn-primary btn-small">Save Table</button>`;
    } else {
      container.innerHTML = `
        <table class="chart-table-preview">
          <thead><tr>${cols.map((c) => `<th>${c}</th>`).join("")}<th></th></tr></thead>
          <tbody>
            ${rows.map((r, i) => `<tr data-i="${i}">${cols.map((c) => `<td><input data-c="${c}" value="${r[c] ?? ""}" /></td>`).join("")}<td><button data-delrow="${i}">✕</button></td></tr>`).join("")}
          </tbody>
        </table>
        <div style="margin-top:10px; display:flex; gap:8px;">
          <button id="btnAddRow" class="btn btn-ghost btn-small">+ Add Row</button>
          <button id="btnSaveChart" class="btn btn-primary btn-small">Save Table (${rows.length} rows)</button>
        </div>`;
    }
    lastDigitizedRows = rows;

    container.querySelector("#btnAddRow").addEventListener("click", () => {
      const blank = {};
      cols.forEach((c) => (blank[c] = ""));
      lastDigitizedRows = [...(lastDigitizedRows || []), blank];
      renderChartTableEditor(lastDigitizedRows, chartType);
    });
    container.querySelector("#btnSaveChart").addEventListener("click", () => {
      const profile = Store.getProfile(activeProfileId);
      if (!profile) return;
      // pull current input values before saving
      const table = container.querySelector(".chart-table-preview");
      if (table) {
        const newRows = $all("tbody tr", table).map((tr) => {
          const row = {};
          $all("input", tr).forEach((inp) => (row[inp.dataset.c] = Number(inp.value)));
          return row;
        });
        lastDigitizedRows = newRows;
      }
      profile.charts[chartType] = { rows: lastDigitizedRows || [] };
      Store.saveProfile(profile);
      toast("Chart saved to profile.");
      renderProfileEditor(activeProfileId);
      closeModal("modalChart");
      render();
    });
    container.querySelectorAll("[data-delrow]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const i = Number(btn.dataset.delrow);
        lastDigitizedRows.splice(i, 1);
        renderChartTableEditor(lastDigitizedRows, chartType);
      });
    });
  }

  // ---------------------------------------------------------------------
  // COMPASS DEVIATION CARD
  // ---------------------------------------------------------------------

  let devRowsWorking = null;
  let devTargetProfileId = null;

  function openDeviationModal(profileId) {
    devTargetProfileId = profileId;
    const p = Store.getProfile(profileId);
    const existing = p?.deviationCard?.rows;
    devRowsWorking = existing && existing.length ? existing : DeviationUtil.blankDeviationRows();

    $all("#devEntryMode .toggle").forEach((b) => b.classList.toggle("active", b.dataset.val === "manual"));
    $("#devPhotoSection").style.display = "none";
    $("#devFileInput").value = "";
    $("#devImgPreview").innerHTML = "";
    $("#devDigitizeStatus").textContent = "";
    renderDeviationTable();
    openModal("modalDeviation");
  }

  function renderDeviationTable() {
    const container = $("#devTableEditor");
    container.innerHTML = `
      <table class="chart-table-preview">
        <thead><tr><th>Magnetic Heading</th><th>Deviation (±°)</th><th></th></tr></thead>
        <tbody>
          ${devRowsWorking.map((r, i) => `
            <tr data-i="${i}">
              <td><input data-dc="mh" value="${r.mh}" /></td>
              <td><input data-dc="dev" value="${r.dev}" placeholder="e.g. +2" /></td>
              <td><button data-devdel="${i}">✕</button></td>
            </tr>`).join("")}
        </tbody>
      </table>
      <button id="btnAddDevRow" class="btn btn-ghost btn-small" style="margin-top:8px">+ Add Heading</button>`;

    container.querySelectorAll("input[data-dc]").forEach((inp) => {
      inp.addEventListener("input", () => {
        const tr = inp.closest("tr");
        const i = Number(tr.dataset.i);
        devRowsWorking[i][inp.dataset.dc] = inp.value;
      });
    });
    container.querySelectorAll("[data-devdel]").forEach((btn) => {
      btn.addEventListener("click", () => {
        devRowsWorking.splice(Number(btn.dataset.devdel), 1);
        renderDeviationTable();
      });
    });
    container.querySelector("#btnAddDevRow").addEventListener("click", () => {
      devRowsWorking.push({ mh: "", dev: "" });
      renderDeviationTable();
    });
  }

  $("#devEntryMode").addEventListener("click", (e) => {
    const btn = e.target.closest(".toggle");
    if (!btn) return;
    $all("#devEntryMode .toggle").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    $("#devPhotoSection").style.display = btn.dataset.val === "photo" ? "block" : "none";
  });

  $("#devFileInput").addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    $("#devImgPreview").innerHTML = `<img src="${URL.createObjectURL(file)}" alt="Deviation card preview" />`;
  });

  $("#btnDigitizeDev").addEventListener("click", async () => {
    const file = $("#devFileInput").files[0];
    if (!file) { toast("Choose a photo of the deviation card first.", true); return; }
    const settings = Store.getSettings();
    if (!settings.anthropicApiKey) { toast("Add your Anthropic API key in Settings first.", true); openModal("modalSettings"); return; }
    $("#devDigitizeStatus").textContent = "Reading deviation card with Claude…";
    try {
      const result = await ChartAI.digitizeChart(file, "deviation", settings.anthropicApiKey);
      devRowsWorking = result.rows.map((r) => ({ mh: r.mh, dev: r.dev }));
      $("#devDigitizeStatus").textContent = `Read ${devRowsWorking.length} headings. ${result.notes || ""} Review below, then Save.`;
      renderDeviationTable();
    } catch (err) {
      $("#devDigitizeStatus").textContent = "";
      toast(err.message, true);
    }
  });

  $("#btnSaveDeviation").addEventListener("click", () => {
    const p = Store.getProfile(devTargetProfileId);
    if (!p) return;
    p.deviationCard = { rows: devRowsWorking.filter((r) => r.mh !== "") };
    Store.saveProfile(p);
    toast("Deviation card saved for this aircraft.");
    renderProfileEditor(devTargetProfileId);
    closeModal("modalDeviation");
    render();
  });

  // ---------------------------------------------------------------------
  // PRINT
  // ---------------------------------------------------------------------

  $("#btnPrintLog").addEventListener("click", () => {
    window.print();
  });

  // ---------------------------------------------------------------------
  // SETTINGS
  // ---------------------------------------------------------------------

  $("#btnSettings").addEventListener("click", () => {
    const s = Store.getSettings();
    $("#fldApiKey").value = s.anthropicApiKey || "";
    $all("#fldFuelUnits .toggle").forEach((b) => b.classList.toggle("active", b.dataset.val === (s.units || "gal")));
    openModal("modalSettings");
  });
  $("#fldFuelUnits").addEventListener("click", (e) => {
    const btn = e.target.closest(".toggle");
    if (!btn) return;
    $all("#fldFuelUnits .toggle").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
  });
  $("#btnSaveSettings").addEventListener("click", () => {
    const units = $("#fldFuelUnits .toggle.active").dataset.val;
    Store.saveSettings({ anthropicApiKey: $("#fldApiKey").value.trim(), units });
    toast("Settings saved.");
    closeModal("modalSettings");
  });

  // ---------------------------------------------------------------------
  // MODAL CLOSE (shared)
  // ---------------------------------------------------------------------
  $all(".modal-close").forEach((btn) => btn.addEventListener("click", () => closeModal(btn.dataset.close)));
  $all(".modal-backdrop").forEach((bd) => bd.addEventListener("click", (e) => { if (e.target === bd) bd.classList.remove("open"); }));

  // ---------------------------------------------------------------------
  // INIT
  // ---------------------------------------------------------------------
  render();
})();
