/* Namaz Anwesenheit – Lokal Amarat Hanau
   Lokal gespeichert in IndexedDB (keine Cloud)
*/

(() => {
  // =============================
  // 1) KONFIG (Hanau)
  // =============================
  const CONFIG = {
    halqas: [
      "Bait ul Wahid",
      "Bait ul Wahid West",
      "Bait ul Wahid Ost",
    ],
    tanzeem: [
      "Khadim",
      "Nasir",
      "Tifl",
      "Nanna Mujahid",
      "Guest",
    ],
    prayers: [
      { key: "Fajar",   label: "Fajar",   time: "06:00" },
      { key: "Sohar",   label: "Sohar",   time: "14:00" },
      { key: "Asar",    label: "Asar",    time: "14:00" },
      { key: "Maghrib", label: "Maghrib", time: "17:30" },
      { key: "Isha",    label: "Isha",    time: "19:15" },
    ],
    // Optional: falls du später PIN für Speichern willst:
    pinEnabled: false,
    pinCode: "1234",
  };

  // =============================
  // 2) INDEXEDDB
  // =============================
  const DB_NAME = "namaz_attendance_db";
  const DB_VERSION = 1;
  const STORE = "entries";

  /** entry object schema:
   * {
   *   id: string,
   *   date: "YYYY-MM-DD",
   *   prayer: "Fajar",
   *   prayerTime: "06:00",
   *   halqa: "Bait ul Wahid West",
   *   tanzeem: "Khadim",
   *   count: number,
   *   createdAt: number (ms epoch)
   * }
   */
  function openDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) {
          const store = db.createObjectStore(STORE, { keyPath: "id" });
          store.createIndex("byDate", "date", { unique: false });
          store.createIndex("byDatePrayer", ["date", "prayer"], { unique: false });
          store.createIndex("byDatePrayerHalqa", ["date", "prayer", "halqa"], { unique: false });
          store.createIndex("createdAt", "createdAt", { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function dbPut(entry) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(entry);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  async function dbDelete(id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).delete(id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  async function dbClearAll() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).clear();
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  async function dbGetAll() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const req = tx.objectStore(STORE).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  async function dbGetRecent(limit = 12) {
    const all = await dbGetAll();
    all.sort((a, b) => b.createdAt - a.createdAt);
    return all.slice(0, limit);
  }

  async function dbQueryFiltered({ date, prayer, halqa }) {
    const all = await dbGetAll();
    return all.filter(e => {
      if (date && e.date !== date) return false;
      if (prayer && e.prayer !== prayer) return false;
      if (halqa && halqa !== "ALL" && e.halqa !== halqa) return false;
      return true;
    }).sort((a, b) => b.createdAt - a.createdAt);
  }

  // =============================
  // 3) HELPERS
  // =============================
  const $ = (sel) => document.querySelector(sel);

  function uid() {
    // simple unique id (enough for local)
    return "e_" + Math.random().toString(16).slice(2) + "_" + Date.now().toString(16);
  }

  function todayISO() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function formatDateHuman(iso) {
    // iso = YYYY-MM-DD
    const [y, m, d] = iso.split("-").map(Number);
    return `${String(d).padStart(2,"0")}.${String(m).padStart(2,"0")}.${y}`;
  }

  function showToast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.classList.add("show");
    window.clearTimeout(showToast._timer);
    showToast._timer = window.setTimeout(() => t.classList.remove("show"), 2200);
  }

  function escapeCSV(v) {
    const s = String(v ?? "");
    if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  }

  function downloadText(filename, text, mime = "text/plain") {
    const blob = new Blob([text], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function prayerByKey(key) {
    return CONFIG.prayers.find(p => p.key === key) || null;
  }

  function getCurrentPrayerKey() {
    // Simple heuristic: picks prayer with nearest time <= now, otherwise first prayer.
    // You can refine later if needed.
    const now = new Date();
    const minutesNow = now.getHours() * 60 + now.getMinutes();

    const prayerMinutes = CONFIG.prayers.map(p => {
      const [hh, mm] = p.time.split(":").map(Number);
      return { key: p.key, minutes: hh * 60 + mm };
    }).sort((a, b) => a.minutes - b.minutes);

    let current = prayerMinutes[0].key;
    for (const p of prayerMinutes) {
      if (minutesNow >= p.minutes) current = p.key;
    }
    return current;
  }

  function sumBy(list, keyFn) {
    const map = new Map();
    for (const x of list) {
      const k = keyFn(x);
      map.set(k, (map.get(k) || 0) + (Number(x.count) || 0));
    }
    return map;
  }

  function groupBreakdownByTanzeem(list) {
    const m = sumBy(list, (e) => e.tanzeem);
    const out = CONFIG.tanzeem.map(t => ({ tanzeem: t, count: m.get(t) || 0 }));
    // add others if any
    for (const [t, c] of m.entries()) {
      if (!CONFIG.tanzeem.includes(t)) out.push({ tanzeem: t, count: c });
    }
    return out;
  }

  function ensureNonNegativeInt(n) {
    const x = Number(n);
    if (!Number.isFinite(x) || x < 0) return 0;
    return Math.floor(x);
  }

  async function maybeCheckPin() {
    if (!CONFIG.pinEnabled) return true;
    const entered = window.prompt("PIN eingeben:");
    return entered === CONFIG.pinCode;
  }

  // =============================
  // 4) UI INIT
  // =============================
  function initTabs() {
    const tabs = document.querySelectorAll(".tab");
    tabs.forEach(btn => {
      btn.addEventListener("click", () => {
        tabs.forEach(b => b.classList.remove("active"));
        btn.classList.add("active");

        const name = btn.dataset.tab;
        document.querySelectorAll(".tab-panel").forEach(p => p.classList.remove("active"));
        $(`#tab-${name}`).classList.add("active");

        tabs.forEach(b => b.setAttribute("aria-selected", b === btn ? "true" : "false"));

        if (name === "dashboard") {
          refreshDashboard();
        }
        if (name === "entry") {
          refreshEntrySummary();
          refreshRecent();
        }
      });
    });
  }

  function fillSelect(selectEl, items, { includeAll = false } = {}) {
    selectEl.innerHTML = "";
    if (includeAll) {
      const opt = document.createElement("option");
      opt.value = "ALL";
      opt.textContent = "Alle";
      selectEl.appendChild(opt);
    }
    for (const it of items) {
      const opt = document.createElement("option");
      opt.value = it.value ?? it;
      opt.textContent = it.label ?? it;
      selectEl.appendChild(opt);
    }
  }

  function initEntryForm() {
    $("#entry-date").value = todayISO();
    $("#dash-date").value = todayISO();

    fillSelect($("#entry-prayer"), CONFIG.prayers.map(p => ({ value: p.key, label: p.label })));
    fillSelect($("#dash-prayer"), CONFIG.prayers.map(p => ({ value: p.key, label: p.label })));
    fillSelect($("#entry-halqa"), CONFIG.halqas);
    fillSelect($("#dash-halqa"), CONFIG.halqas, { includeAll: true });
    fillSelect($("#entry-tanzeem"), CONFIG.tanzeem);

    // default prayer = current
    const currentPrayer = getCurrentPrayerKey();
    $("#entry-prayer").value = currentPrayer;
    $("#dash-prayer").value = currentPrayer;

    updatePrayerHints();

    $("#entry-prayer").addEventListener("change", updatePrayerHints);
    $("#dash-prayer").addEventListener("change", updatePrayerHints);

    $("#count-inc").addEventListener("click", () => {
      const x = ensureNonNegativeInt($("#entry-count").value);
      $("#entry-count").value = x + 1;
    });
    $("#count-dec").addEventListener("click", () => {
      const x = ensureNonNegativeInt($("#entry-count").value);
      $("#entry-count").value = Math.max(0, x - 1);
    });

    $("#btn-today").addEventListener("click", () => {
      $("#entry-date").value = todayISO();
      showToast("Datum auf Heute gesetzt.");
      refreshEntrySummary();
    });

    $("#btn-now").addEventListener("click", () => {
      const p = getCurrentPrayerKey();
      $("#entry-prayer").value = p;
      updatePrayerHints();
      showToast(`Aktuelles Gebet: ${p}`);
      refreshEntrySummary();
    });

    $("#btn-save").addEventListener("click", saveEntry);
    $("#btn-undo").addEventListener("click", undoLast);
  }

  function updatePrayerHints() {
    const p1 = prayerByKey($("#entry-prayer").value);
    $("#prayer-time-hint").textContent = p1 ? `Zeit: ${p1.time} Uhr` : "";

    const p2 = prayerByKey($("#dash-prayer").value);
    $("#dash-prayer-time-hint").textContent = p2 ? `Zeit: ${p2.time} Uhr` : "";
  }

  function initSettingsView() {
    const h = $("#settings-halqa");
    h.innerHTML = "";
    CONFIG.halqas.forEach(x => {
      const li = document.createElement("li");
      li.textContent = x;
      h.appendChild(li);
    });

    const t = $("#settings-tanzeem");
    t.innerHTML = "";
    CONFIG.tanzeem.forEach(x => {
      const li = document.createElement("li");
      li.textContent = x;
      t.appendChild(li);
    });

    const p = $("#settings-prayers");
    p.innerHTML = "";
    CONFIG.prayers.forEach(x => {
      const div = document.createElement("div");
      div.className = "tile";
      div.innerHTML = `<div class="tile-top">
        <h3>${x.label}</h3><span class="badge">${x.time}</span>
      </div>
      <div class="muted">Fixe Zeit (Konfiguration)</div>`;
      p.appendChild(div);
    });

    $("#btn-reload").addEventListener("click", () => location.reload());
  }

  function initDashboardActions() {
    $("#btn-refresh").addEventListener("click", refreshDashboard);
    $("#btn-clear-filters").addEventListener("click", () => {
      $("#dash-date").value = todayISO();
      $("#dash-prayer").value = getCurrentPrayerKey();
      $("#dash-halqa").value = "ALL";
      updatePrayerHints();
      refreshDashboard();
      showToast("Filter zurückgesetzt.");
    });
  }

  function initExportActions() {
    $("#btn-export-all").addEventListener("click", async () => {
      const all = await dbGetAll();
      exportCSV(all, "alle");
    });

    $("#btn-export-filtered").addEventListener("click", async () => {
      const filtered = await getDashboardFilteredEntries();
      exportCSV(filtered, "gefiltert");
    });

    $("#btn-backup").addEventListener("click", async () => {
      const all = await dbGetAll();
      const payload = {
        app: "Namaz Anwesenheit – Hanau",
        version: 1,
        exportedAt: new Date().toISOString(),
        config: CONFIG,
        entries: all
      };
      downloadText(`backup_namaz_hanau_${todayISO()}.json`, JSON.stringify(payload, null, 2), "application/json");
      showToast("Backup exportiert.");
    });

    $("#backup-file").addEventListener("change", async (ev) => {
      const file = ev.target.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const payload = JSON.parse(text);
        if (!payload || !Array.isArray(payload.entries)) {
          alert("Ungültiges Backup-Format.");
          return;
        }
        // Merge import (keine Duplikat-Prüfung außer id)
        for (const e of payload.entries) {
          if (!e.id) e.id = uid();
          if (!e.createdAt) e.createdAt = Date.now();
          // minimal sanitize
          e.count = ensureNonNegativeInt(e.count);
          await dbPut(e);
        }
        showToast(`Backup importiert: ${payload.entries.length} Einträge`);
        ev.target.value = "";
        refreshEntrySummary();
        refreshRecent();
        refreshDashboard();
      } catch (err) {
        console.error(err);
        alert("Import fehlgeschlagen: " + (err?.message || err));
      }
    });

    $("#btn-delete-all").addEventListener("click", async () => {
      const ok = confirm("Wirklich ALLE Daten löschen? Das kann man nicht rückgängig machen.");
      if (!ok) return;
      const ok2 = confirm("Letzte Warnung: ALLE Einträge werden gelöscht. Fortfahren?");
      if (!ok2) return;
      await dbClearAll();
      showToast("Alle Daten gelöscht.");
      refreshEntrySummary();
      refreshRecent();
      refreshDashboard();
    });
  }

  // =============================
  // 5) ENTRY LOGIK
  // =============================
  let lastSavedId = null;

  async function saveEntry() {
    const pinOK = await maybeCheckPin();
    if (!pinOK) {
      showToast("Falscher PIN.");
      return;
    }

    const date = $("#entry-date").value || todayISO();
    const prayer = $("#entry-prayer").value;
    const halqa = $("#entry-halqa").value;
    const tanzeem = $("#entry-tanzeem").value;
    const count = ensureNonNegativeInt($("#entry-count").value);

    if (!date || !prayer || !halqa || !tanzeem) {
      alert("Bitte Datum, Gebet, Halqa und Tanzeem auswählen.");
      return;
    }
    if (count <= 0) {
      alert("Anzahl muss mindestens 1 sein (oder nutze 0 nicht).");
      return;
    }

    const p = prayerByKey(prayer);
    const entry = {
      id: uid(),
      date,
      prayer,
      prayerTime: p?.time || "",
      halqa,
      tanzeem,
      count,
      createdAt: Date.now(),
    };

    await dbPut(entry);
    lastSavedId = entry.id;

    showToast("Gespeichert ✅");

    // reset count back to 1 for faster input
    $("#entry-count").value = 1;

    // refresh UI
    refreshEntrySummary();
    refreshRecent();
  }

  async function undoLast() {
    if (!lastSavedId) {
      showToast("Nichts zum Undo.");
      return;
    }
    const ok = confirm("Letzte Speicherung löschen?");
    if (!ok) return;
    await dbDelete(lastSavedId);
    showToast("Letzter Eintrag gelöscht.");
    lastSavedId = null;
    refreshEntrySummary();
    refreshRecent();
    refreshDashboard();
  }

  async function refreshEntrySummary() {
    const date = $("#entry-date").value || todayISO();
    const prayer = $("#entry-prayer").value;

    const entries = await dbQueryFiltered({ date, prayer, halqa: null });
    const byHalqa = sumBy(entries, e => e.halqa);

    const container = $("#today-summary");
    container.innerHTML = "";

    for (const h of CONFIG.halqas) {
      const total = byHalqa.get(h) || 0;
      const tile = document.createElement("div");
      tile.className = "tile";
      tile.innerHTML = `
        <div class="tile-top">
          <h3>${h}</h3>
          <span class="badge">${total}</span>
        </div>
        <div class="muted">${formatDateHuman(date)} · ${prayer}</div>
      `;
      tile.addEventListener("click", () => {
        // jump to dashboard with same filters + this halqa
        document.querySelector('[data-tab="dashboard"]').click();
        $("#dash-date").value = date;
        $("#dash-prayer").value = prayer;
        $("#dash-halqa").value = h;
        updatePrayerHints();
        refreshDashboard();
      });
      container.appendChild(tile);
    }
  }

  async function refreshRecent() {
    const list = await dbGetRecent(12);
    const el = $("#recent-list");
    el.innerHTML = "";

    if (!list.length) {
      el.innerHTML = `<div class="muted">Noch keine Einträge.</div>`;
      return;
    }

    list.forEach(e => {
      const item = document.createElement("div");
      item.className = "item";
      item.innerHTML = `
        <div class="left">
          <strong>${e.prayer}</strong>
          <span class="pill">${e.halqa}</span>
          <span class="pill">${e.tanzeem}</span>
          <div class="meta">${formatDateHuman(e.date)} · Zeit ${e.prayerTime || "—"} · ${new Date(e.createdAt).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'})}</div>
        </div>
        <div class="right">
          <div class="badge">${e.count}</div>
          <div class="meta">Anzahl</div>
        </div>
      `;
      el.appendChild(item);
    });
  }

  // =============================
  // 6) DASHBOARD
  // =============================
  async function getDashboardFilteredEntries() {
    const date = $("#dash-date").value || null;
    const prayer = $("#dash-prayer").value || null;
    const halqa = $("#dash-halqa").value || null;
    return dbQueryFiltered({ date, prayer, halqa });
  }

  async function refreshDashboard() {
    const entries = await getDashboardFilteredEntries();

    // Summary by Halqa (even if filtered by halqa we still show all; but highlight)
    const date = $("#dash-date").value || "";
    const prayer = $("#dash-prayer").value || "";
    const selectedHalqa = $("#dash-halqa").value || "ALL";

    const container = $("#dash-summary");
    container.innerHTML = "";

    // If a specific halqa filter is set, still show all halqas totals for context
    const entriesNoHalqaFilter = await dbQueryFiltered({ date, prayer, halqa: null });
    const byHalqa = sumBy(entriesNoHalqaFilter, e => e.halqa);

    for (const h of CONFIG.halqas) {
      const total = byHalqa.get(h) || 0;
      const tile = document.createElement("div");
      tile.className = "tile";
      tile.innerHTML = `
        <div class="tile-top">
          <h3>${h}</h3>
          <span class="badge">${total}</span>
        </div>
        <div class="muted">${formatDateHuman(date)} · ${prayer} · Klick für Breakdown</div>
      `;
      tile.style.outline = (selectedHalqa === h) ? "2px solid rgba(36,193,122,0.6)" : "none";
      tile.addEventListener("click", async () => {
        $("#dash-halqa").value = h;
        await renderBreakdownForHalqa(h);
        await renderEntriesList(await getDashboardFilteredEntries(), "#dash-entries");
      });
      container.appendChild(tile);
    }

    // If halqa selected, render breakdown; else empty
    if (selectedHalqa && selectedHalqa !== "ALL") {
      await renderBreakdownForHalqa(selectedHalqa);
    } else {
      $("#dash-breakdown").classList.add("empty");
      $("#dash-breakdown").innerHTML = `<div class="muted">Noch keine Halqa ausgewählt.</div>`;
    }

    await renderEntriesList(entries, "#dash-entries");
  }

  async function renderBreakdownForHalqa(halqa) {
    const date = $("#dash-date").value || null;
    const prayer = $("#dash-prayer").value || null;
    const entries = await dbQueryFiltered({ date, prayer, halqa });

    const total = entries.reduce((s, e) => s + (Number(e.count) || 0), 0);
    const breakdown = groupBreakdownByTanzeem(entries);

    const box = $("#dash-breakdown");
    box.classList.remove("empty");

    const rows = breakdown.map(b => `
      <div class="item" style="margin-top:10px">
        <div class="left">
          <strong>${b.tanzeem}</strong>
          <div class="meta">${formatDateHuman(date)} · ${prayer} · ${halqa}</div>
        </div>
        <div class="right">
          <div class="badge">${b.count}</div>
          <div class="meta">Anzahl</div>
        </div>
      </div>
    `).join("");

    box.innerHTML = `
      <div class="tile" style="cursor:default">
        <div class="tile-top">
          <h3>Breakdown: ${halqa}</h3>
          <span class="badge">${total}</span>
        </div>
        <div class="muted">Summe (alle Tanzeem) · Klick auf Summen oben wechselt Halqa</div>
      </div>
      ${rows || `<div class="muted">Keine Einträge für diese Auswahl.</div>`}
    `;
  }

  async function renderEntriesList(entries, targetSel) {
    const el = $(targetSel);
    el.innerHTML = "";

    if (!entries.length) {
      el.innerHTML = `<div class="muted">Keine Einträge für diese Filter.</div>`;
      return;
    }

    entries.slice(0, 200).forEach(e => {
      const item = document.createElement("div");
      item.className = "item";
      item.innerHTML = `
        <div class="left">
          <strong>${e.prayer}</strong>
          <span class="pill">${e.halqa}</span>
          <span class="pill">${e.tanzeem}</span>
          <div class="meta">${formatDateHuman(e.date)} · Zeit ${e.prayerTime || "—"} · ${new Date(e.createdAt).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'})}</div>
        </div>
        <div class="right">
          <div class="badge">${e.count}</div>
          <div class="meta">Anzahl</div>
        </div>
      `;
      el.appendChild(item);
    });

    if (entries.length > 200) {
      const more = document.createElement("div");
      more.className = "muted";
      more.textContent = `Hinweis: Es werden nur die ersten 200 Einträge angezeigt (${entries.length} vorhanden). CSV Export enthält alle.`;
      el.appendChild(more);
    }
  }

  // =============================
  // 7) EXPORT (CSV)
  // =============================
  function exportCSV(entries, suffix) {
    const header = [
      "id","date","prayer","prayerTime","halqa","tanzeem","count","createdAt","createdAtISO"
    ];

    const rows = entries
      .slice()
      .sort((a,b) => a.createdAt - b.createdAt)
      .map(e => ([
        e.id,
        e.date,
        e.prayer,
        e.prayerTime || "",
        e.halqa,
        e.tanzeem,
        ensureNonNegativeInt(e.count),
        e.createdAt,
        new Date(e.createdAt).toISOString()
      ]));

    const csv = [
      header.join(","),
      ...rows.map(r => r.map(escapeCSV).join(","))
    ].join("\n");

    downloadText(`namaz_hanau_${suffix}_${todayISO()}.csv`, csv, "text/csv");
    showToast("CSV exportiert.");
  }

  // =============================
  // 8) PWA SERVICE WORKER
  // =============================
  function initServiceWorker() {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("./sw.js").catch(() => {
      // ignore
    });
  }

  // =============================
  // 9) BOOT
  // =============================
  async function boot() {
    initTabs();
    initEntryForm();
    initDashboardActions();
    initExportActions();
    initSettingsView();
    initServiceWorker();

    await refreshEntrySummary();
    await refreshRecent();
  }

  boot();
})();