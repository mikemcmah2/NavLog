// storage.js — thin wrapper around localStorage for profiles, navlogs, and settings.
// Everything lives in the browser only (no server). Data does not sync across devices.

const KEYS = {
  PROFILES: "navlog:profiles",       // array of aircraft/POH profiles
  NAVLOGS: "navlog:navlogs",         // array of saved navlogs
  SETTINGS: "navlog:settings",       // { anthropicApiKey, units, ... }
};

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) {
    console.error("Storage read error", key, e);
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (e) {
    console.error("Storage write error", key, e);
    return false;
  }
}

const Store = {
  // ---- Profiles ----
  getProfiles() {
    return readJson(KEYS.PROFILES, []);
  },
  saveProfile(profile) {
    const profiles = Store.getProfiles();
    const idx = profiles.findIndex((p) => p.id === profile.id);
    if (idx >= 0) profiles[idx] = profile;
    else profiles.push(profile);
    writeJson(KEYS.PROFILES, profiles);
    return profile;
  },
  deleteProfile(id) {
    const profiles = Store.getProfiles().filter((p) => p.id !== id);
    writeJson(KEYS.PROFILES, profiles);
  },
  getProfile(id) {
    return Store.getProfiles().find((p) => p.id === id) || null;
  },

  // ---- Navlogs ----
  getNavlogs() {
    return readJson(KEYS.NAVLOGS, []);
  },
  saveNavlog(navlog) {
    const logs = Store.getNavlogs();
    const idx = logs.findIndex((l) => l.id === navlog.id);
    navlog.updatedAt = new Date().toISOString();
    if (idx >= 0) logs[idx] = navlog;
    else logs.push(navlog);
    writeJson(KEYS.NAVLOGS, logs);
    return navlog;
  },
  deleteNavlog(id) {
    const logs = Store.getNavlogs().filter((l) => l.id !== id);
    writeJson(KEYS.NAVLOGS, logs);
  },
  getNavlog(id) {
    return Store.getNavlogs().find((l) => l.id === id) || null;
  },

  // ---- Settings ----
  getSettings() {
    return readJson(KEYS.SETTINGS, { anthropicApiKey: "", units: "gal" });
  },
  saveSettings(settings) {
    writeJson(KEYS.SETTINGS, settings);
  },
};

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

window.Store = Store;
window.uid = uid;
