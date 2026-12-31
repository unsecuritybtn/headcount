import { db, submitReport, uploadMedia, watchEmergencies, watchReports } from "./firebase.js";
import { collection, onSnapshot } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { detectLocation } from "./location.js";

const $ = (id) => document.getElementById(id);
let allUsers = [];
let allEmergencies = [];
let selectedUser = null;
let detectedLoc = { source: "Manual", lat: null, lng: null, dzongkhag: "Thimphu" };

// Auto-detect GPS / IP location
detectLocation().then((loc) => {
  detectedLoc = loc;
  if ($("locStatus")) if ($("locStatus")) $("locStatus").textContent = loc.lat
    ? `Location ready: ${loc.dzongkhag} (${loc.lat}, ${loc.lng} • ${loc.source})`
    : `Default region: ${loc.dzongkhag}`;
});


// ── LIVE WARDEN NAVIGATION ──
function syncWardenNav() {
  const btn = document.getElementById("btnWardenPortal");
  if (!btn) return;
  const saved = JSON.parse(localStorage.getItem("druksafe_profile") || "null");
  if (!saved) {
    btn.classList.add("hidden");
    return;
  }
  const liveUser = allUsers.find((u) => u.id === saved.id) || saved;
  if (liveUser.role === "WARDEN") {
    btn.classList.remove("hidden");
    localStorage.setItem("druksafe_profile", JSON.stringify(liveUser));
  } else {
    btn.classList.add("hidden");
  }
}

function restoreProfile() {
  const saved = JSON.parse(localStorage.getItem("druksafe_profile") || "null");
  if (saved) {
    if ($("regCard")) $("regCard").classList.add("hidden");
    if ($("checkInCard")) $("checkInCard").classList.remove("hidden");
    if ($("profileBadge")) $("profileBadge").textContent = `${saved.name} • ${saved.org} (${saved.region})`;
  }
}
restoreProfile();
syncWardenNav();

function showOrgSuggestions() {
  const q = $("regOrgInput").value.trim().toLowerCase();
  const orgs = [...new Set(allUsers.map((u) => u.org).filter(Boolean))].sort();
  const matches = q ? orgs.filter((o) => o.toLowerCase().includes(q)) : orgs;
  const ul = $("orgSuggestions");

  if (!matches.length) {
    ul.innerHTML = `<li class="p-2.5 text-xs text-slate-400">No matching organization</li>`;
    ul.classList.remove("hidden");
    return;
  }
  ul.innerHTML = matches.map((o) =>
    `<li class="p-2.5 hover:bg-slate-100 cursor-pointer" data-org="${o.replace(/"/g, "&quot;")}">${o}</li>`
  ).join("");
  ul.classList.remove("hidden");

  ul.querySelectorAll("li[data-org]").forEach((li) => {
    li.onmousedown = (e) => {
      e.preventDefault();
      $("regOrgInput").value = li.dataset.org;
      ul.classList.add("hidden");
      selectedUser = null;
      if ($("selectedUserId")) $("selectedUserId").value = "";
      $("selectedUserPreview")?.classList.add("hidden");
      $("regNameInput").value = "";
      showNameSuggestions();
    };
  });
}

function showNameSuggestions() {
  const orgFilter = $("regOrgInput").value.trim().toLowerCase();
  const q = $("regNameInput").value.trim().toLowerCase();

  let pool = allUsers;
  if (orgFilter) {
    const exactOrg = pool.filter((u) => (u.org || "").toLowerCase() === orgFilter);
    pool = exactOrg.length ? exactOrg : pool.filter((u) => (u.org || "").toLowerCase().includes(orgFilter));
  }

  const matches = q
    ? pool.filter((u) =>
        (u.name || "").toLowerCase().includes(q) ||
        (u.org || "").toLowerCase().includes(q) ||
        (u.region || "").toLowerCase().includes(q)
      )
    : pool;

  const ul = $("nameSuggestions");
  if (!matches.length) {
    ul.innerHTML = `<li class="p-2.5 text-xs text-slate-400">${allUsers.length ? "No matching user found" : "Directory is empty — contact Admin"}</li>`;
    ul.classList.remove("hidden");
    return;
  }
  ul.innerHTML = matches.slice(0, 30).map((u) => `
    <li class="p-2.5 hover:bg-slate-100 cursor-pointer" data-uid="${u.id}">
      <p class="font-medium text-sm">${u.name}</p>
      <p class="text-xs text-slate-500">${u.org} • ${u.region}</p>
    </li>`).join("");
  ul.classList.remove("hidden");

  ul.querySelectorAll("li[data-uid]").forEach((li) => {
    li.onmousedown = (e) => {
      e.preventDefault();
      const u = allUsers.find((x) => x.id === li.dataset.uid);
      if (!u) return;
      selectedUser = u;
      $("selectedUserId").value = u.id;
      $("regOrgInput").value = u.org;
      $("regNameInput").value = u.name;
      $("selectedUserPreview").textContent = `Selected: ${u.name} (${u.org} • ${u.region})`;
      $("selectedUserPreview")?.classList.remove("hidden");
      ul.classList.add("hidden");
    };
  });
}

$("regOrgInput")?.addEventListener("focus", showOrgSuggestions);
$("regOrgInput")?.addEventListener("input", showOrgSuggestions);
$("regOrgInput")?.addEventListener("blur", () => setTimeout(() => $("orgSuggestions")?.classList.add("hidden"), 150));

$("regNameInput")?.addEventListener("focus", showNameSuggestions);
$("regNameInput")?.addEventListener("input", () => {
  selectedUser = null;
  if ($("selectedUserId")) if ($("selectedUserId")) $("selectedUserId").value = "";
  $("selectedUserPreview")?.classList.add("hidden");
  showNameSuggestions();
});
$("regNameInput")?.addEventListener("blur", () => setTimeout(() => $("nameSuggestions").classList.add("hidden"), 150));

$("regForm").onsubmit = (e) => {
  e.preventDefault();
  if (!selectedUser) {
    const typed = $("regNameInput").value.trim().toLowerCase();
    selectedUser = allUsers.find((u) => (u.name || "").toLowerCase() === typed) || null;
  }
  if (!selectedUser) return alert("Please select your name from the suggestions list.");
  localStorage.setItem("druksafe_profile", JSON.stringify(selectedUser));
  restoreProfile();
};

$("btnChangeProfile").onclick = () => {
  localStorage.removeItem("druksafe_profile");
  selectedUser = null;
  $("regCard").classList.remove("hidden");
  if ($("checkInCard")) $("checkInCard").classList.add("hidden");
};

let selectedEmergencyId = null;

function getMyResponseForEmergency(emergencyId) {
  if (!selectedUser || typeof allReports === "undefined") return null;
  const uid = selectedUser.id || selectedUser.empId || selectedUser.email || "";
  return allReports.find(
    (r) => r.emergencyId === emergencyId && (r.userId === uid || r.email === selectedUser.email || r.name === selectedUser.name)
  ) || null;
}

function updateBadgeFromUnreported(active) {
  if (typeof window.updateAppBadge !== "function") return;
  const unreported = active.filter((e) => !getMyResponseForEmergency(e.id)).length;
  window.updateAppBadge(unreported);
}

function renderEmergencyBanner() {
  const active = allEmergencies.filter((e) => e.active !== false);
  const el = $("emergencyBanner");
  const card = $("checkInCard");
  const form = $("checkInForm");

  // Update app badge to ONLY count UNREPORTED active emergencies
  updateBadgeFromUnreported(active);

  if (!active.length) {
    selectedEmergencyId = null;
    if (card) card.classList.add("hidden");
    if (form) form.classList.add("hidden");
    if (el) {
      el.innerHTML = `<div class="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-center">
        <p class="text-sm font-bold">No active emergencies</p>
        <p class="text-xs mt-1">You're all clear. Any new alerts will appear here.</p>
      </div>`;
    }
    return;
  }

  if (!selectedEmergencyId || !active.some((e) => e.id === selectedEmergencyId)) {
    selectedEmergencyId = active[0].id;
  }
  const current = active.find((e) => e.id === selectedEmergencyId);
  const myCurrentResp = getMyResponseForEmergency(current.id);

  if (card && selectedUser) card.classList.remove("hidden");
  if (form) form.classList.remove("hidden");

  // Render clickable list of active emergencies
  const listHtml = active.map((a) => {
    const isSelected = a.id === selectedEmergencyId;
    const resp = getMyResponseForEmergency(a.id);
    const badge = resp
      ? `<span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">Responded: ${resp.status || "SAFE"}</span>`
      : `<span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-800">Needs Response</span>`;
    const borderCls = isSelected
      ? "border-2 border-blue-600 bg-blue-50/40"
      : "border border-slate-200 bg-white hover:bg-slate-50";

    return `<button type="button" data-emerg-id="${a.id}" class="emerg-item-btn w-full text-left p-3 rounded-xl ${borderCls} transition mb-2">
      <div class="flex items-center justify-between gap-2">
        <p class="font-bold text-sm text-slate-900">${a.title || "UN Safety Alert"} <span class="text-xs font-normal text-slate-500">(${a.severity || "ALERT"})</span></p>
        ${badge}
      </div>
      <p class="text-xs text-slate-600 mt-1">${a.message || ""}</p>
    </button>`;
  }).join("");

  const colorCls = current.severity === "CRITICAL"
    ? "border-red-600 bg-red-50 text-red-900"
    : "border-amber-500 bg-amber-50 text-amber-900";

  const existingRespBanner = myCurrentResp
    ? `<div class="mt-2 p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs">
         <strong>Your current response:</strong> ${myCurrentResp.status || "Submitted"}${myCurrentResp.location ? " — " + myCurrentResp.location : ""}
       </div>`
    : `<div class="mt-2 p-2 rounded-lg bg-white/70 border border-dashed border-slate-300 text-slate-700 text-xs">
         You have not responded to this emergency yet.
       </div>`;

  if (el) {
    el.innerHTML = `
      <div class="mb-3">
        <p class="text-xs font-bold uppercase tracking-wide text-slate-500 mb-2">Active Emergencies (${active.length}) — tap one to respond</p>
        ${listHtml}
      </div>
      <div class="border-l-4 ${colorCls} p-3 rounded-r-lg text-sm">
        <p class="text-[11px] uppercase tracking-wide font-semibold opacity-75">Responding to:</p>
        <p class="font-bold">${current.title} (${current.severity || "ALERT"})</p>
        ${existingRespBanner}
      </div>`;

    el.querySelectorAll(".emerg-item-btn").forEach((btn) => {
      btn.onclick = () => {
        selectedEmergencyId = btn.getAttribute("data-emerg-id");
        renderEmergencyBanner();
      };
    });
  }
}

$("checkInForm").onsubmit = async (e) => {
  e.preventDefault();
  const profile = JSON.parse(localStorage.getItem("druksafe_profile") || "null");
  const activeEm = allEmergencies.find((em) => em.active);
  if (!profile) return alert("Please register your name first.");
  if (!activeEm) return alert("No active emergency right now.");

  const btn = e.target.querySelector("button[type='submit']");
  btn.disabled = true; btn.textContent = "Submitting...";
  try {
    const fd = new FormData(e.target);
    const media = null; // Image upload disabled

    try {
      await submitReport({
      emergencyId: activeEm.id,
      userId: profile.id,
      name: profile.name,
      org: profile.org,
      dzongkhag: detectedLoc.dzongkhag || profile.region,
      region: profile.region,
      status: fd.get("status"),
      note: fd.get("note"),
      lat: detectedLoc.lat,
      lng: detectedLoc.lng,
      locSource: detectedLoc.source,
      mediaUrl: media?.url || null,
      mediaType: media?.type || null,
      mediaPath: media?.path || null,
    });
    } finally {
      
    }
    e.target.reset();
    alert("Status submitted successfully!");
  } finally {
    btn.disabled = false; btn.textContent = "Submit Status";
  }
};

// Fetch ALL users without orderBy so no documents are silently dropped
onSnapshot(
  collection(db, "users"),
  (snap) => {
    allUsers = snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ...data,
          name: String(data.name || data["Full Name"] || data.Name || data.fullName || "").trim(),
          org: String(data.org || data.Organization || data.organization || "").trim(),
          region: String(data.region || data.Region || data.Dzongkhag || "").trim(),
        };
      })
      .filter((u) => u.name)
      .sort((a, b) => a.name.localeCompare(b.name));

    const statusEl = $("dirStatus");
    if (!allUsers.length) {
      statusEl.textContent = "No users found in Firestore 'users' collection yet. Add users in /admin first.";
      statusEl.classList.remove("hidden");
    } else {
      statusEl.classList.add("hidden");
    }
  },
  (err) => {
    const statusEl = $("dirStatus");
    statusEl.textContent = `Firestore error (${err.code}): Check Firestore Rules for public read on 'users'.`;
    statusEl.classList.remove("hidden");
  }
);

watchEmergencies((em) => {
  allEmergencies = em;
  renderEmergencyBanner();
  const activeCount = em.filter((e) => e.active !== false).length;
  if (typeof window.updateAppBadge === "function") {
    window.updateAppBadge(activeCount);
  }
});

// ── EXPLICIT EXACT LOCATION PERMISSION ──
async function requestExactLocation() {
  const statusEl = document.getElementById("locStatus");
  const btn = document.getElementById("btnEnableLocation");
  if (!statusEl) return;

  statusEl.textContent = "Requesting high-accuracy GPS permission...";
  if (btn) btn.textContent = "Locating...";

  // Check current permission state if supported
  if (navigator.permissions?.query) {
    try {
      const perm = await navigator.permissions.query({ name: "geolocation" });
      if (perm.state === "denied") {
        statusEl.textContent = "Location blocked. Tap the lock icon in your address bar → Location → Allow.";
        if (btn) btn.textContent = "Retry GPS";
        return;
      }
    } catch {}
  }

  const loc = await detectLocation();
  detectedLoc = loc;

  if (loc.lat && loc.source.startsWith("GPS")) {
    statusEl.textContent = `Exact GPS: ${loc.place ? loc.place + ", " : ""}${loc.dzongkhag} (${loc.lat}, ${loc.lng} • ${loc.source})`;
    if (btn) btn.textContent = "Refresh GPS";
  } else if (loc.lat) {
    statusEl.textContent = `Approximate location (${loc.source}): ${loc.dzongkhag}. Tap "Allow Exact GPS" for precise pin.`;
    if (btn) btn.textContent = "Allow Exact GPS";
  } else {
    statusEl.textContent = "Could not detect location. Please enable GPS in device settings.";
    if (btn) btn.textContent = "Allow Exact GPS";
  }
}

document.getElementById("btnEnableLocation")?.addEventListener("click", requestExactLocation);

// ── IMPROVED iPhone & Android INSTALL BANNER ──
(function setupInstallBanner() {
  const isStandalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    window.navigator.standalone === true;
  if (isStandalone) return; // Already installed as an app

  const ua = navigator.userAgent.toLowerCase();
  const isIOS = /iphone|ipad|ipod/.test(ua);
  const isCriOS = ua.includes("crios"); // Chrome on iPhone
  const banner = document.getElementById("installBanner");
  const installBtn = document.getElementById("btnInstallApp");
  const closeBtn = document.getElementById("btnCloseInstall");
  const hintEl = document.getElementById("installHint");
  if (!banner) return;

  if (isIOS) {
    installBtn.classList.add("hidden");
    hintEl.innerHTML = isCriOS
      ? `To install on iPhone: open this link in <b>Safari</b>, tap <b>Share (↑)</b>, then <b>Add to Home Screen</b>.`
      : `On iPhone: tap the <b>Share (↑)</b> icon at the bottom of Safari, then tap <b>Add to Home Screen</b>.`;
    banner.classList.remove("hidden");
  }

  let deferredPrompt = null;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPrompt = e;
    banner.classList.remove("hidden");
  });

  installBtn?.addEventListener("click", async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    deferredPrompt = null;
    if (outcome === "accepted") banner.classList.add("hidden");
  });

  closeBtn?.addEventListener("click", () => banner.classList.add("hidden"));
})();

// ── LIVE EMERGENCY NOTIFICATIONS (when Admin creates a new emergency) ──
const notifBtn = document.getElementById("btnEnableNotif");
let seenEmergencyIds = new Set(JSON.parse(localStorage.getItem("druksafe_seen_emergencies") || "[]"));
let isFirstEmergencyLoad = true;

function updateNotifButton() {
  if (!notifBtn) return;
  if (!("Notification" in window)) {
    notifBtn.textContent = "Alerts Unavailable";
    notifBtn.className = "text-[11px] bg-slate-700 text-slate-300 px-2.5 py-1 rounded-full";
    return;
  }
  if (Notification.permission === "granted") {
    notifBtn.textContent = "🔔 Alerts On";
    notifBtn.className = "text-[11px] bg-emerald-500/20 text-emerald-300 px-2.5 py-1 rounded-full";
  } else if (Notification.permission === "denied") {
    notifBtn.textContent = "Alerts Blocked";
    notifBtn.className = "text-[11px] bg-red-500/20 text-red-300 px-2.5 py-1 rounded-full";
  }
}
updateNotifButton();

notifBtn?.addEventListener("click", async () => {
  if (!("Notification" in window)) {
    alert("On iPhone, add DrukSafe to your Home Screen first (Share → Add to Home Screen), then open it from your home screen to enable alerts.");
    return;
  }
  const perm = await Notification.requestPermission();
  updateNotifButton();
  if (perm === "granted") {
    new Notification("DrukSafe Alerts Enabled", {
      body: "You will be notified immediately whenever a new emergency is declared.",
    });
  } else if (perm === "denied") {
    alert("Notifications are blocked. Please allow them in your browser/site settings.");
  }
});

function playAlertTone() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.35);
  } catch {}
}

// Watch for newly created emergencies and notify immediately
watchEmergencies((list) => {
  if (isFirstEmergencyLoad) {
    list.forEach((em) => seenEmergencyIds.add(em.id));
    localStorage.setItem("druksafe_seen_emergencies", JSON.stringify([...seenEmergencyIds]));
    isFirstEmergencyLoad = false;
    return;
  }
  const newOnes = list.filter((em) => em.active && !seenEmergencyIds.has(em.id));
  for (const em of newOnes) {
    seenEmergencyIds.add(em.id);
    playAlertTone();
    if ("Notification" in window && Notification.permission === "granted") {
      if (navigator.serviceWorker?.controller) {
        navigator.serviceWorker.ready.then((reg) => {
          reg.showNotification(`🚨 EMERGENCY: ${em.title} (${em.severity})`, {
            body: em.message || "Please open DrukSafe and submit your Safe / Need Help status.",
            tag: em.id,
            requireInteraction: true,
          });
        });
      } else {
        new Notification(`🚨 EMERGENCY: ${em.title} (${em.severity})`, {
          body: em.message || "Please open DrukSafe and submit your Safe / Need Help status.",
        });
      }
    }
  }
  if (newOnes.length) {
    localStorage.setItem("druksafe_seen_emergencies", JSON.stringify([...seenEmergencyIds]));
  }
});


// ── INLINE WARDEN VIEW (NO LOGIN REQUIRED) ──
let allReportsLive = [];
let wardenFilter = "ALL";
let isWardenTabActive = false;

function formatWardenDate(ts) {
  if (!ts) return "";
  const d = typeof ts.toDate === "function" ? ts.toDate() : (ts.seconds ? new Date(ts.seconds * 1000) : new Date(ts));
  if (isNaN(d.getTime())) return "";
  return d.toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function setWardenTab(showWarden) {
  isWardenTabActive = showWarden;
  const checkInCard = $("checkInCard");
  const wardenView = $("wardenDashboardView");
  const tabUser = $("tabUserView");
  const tabWarden = $("tabWardenView");

  if (checkInCard) checkInCard.classList.toggle("hidden", showWarden);
  if (wardenView) wardenView.classList.toggle("hidden", !showWarden);

  if (tabUser && tabWarden) {
    tabUser.className = showWarden
      ? "flex-1 text-xs font-bold py-2 rounded-lg text-slate-300 hover:text-white transition"
      : "flex-1 text-xs font-bold py-2 rounded-lg bg-white text-slate-900 transition";
    tabWarden.className = showWarden
      ? "flex-1 text-xs font-bold py-2 rounded-lg bg-amber-500 text-slate-950 transition"
      : "flex-1 text-xs font-bold py-2 rounded-lg text-slate-300 hover:text-white transition";
  }
  if (showWarden) {
    renderInlineWardenDashboard();
    setTimeout(() => wardenMap?.invalidateSize(), 250);
  }
}

$("tabUserView")?.addEventListener("click", () => setWardenTab(false));
$("tabWardenView")?.addEventListener("click", () => setWardenTab(true));

document.querySelectorAll("#wardenStatusFilter button[data-wfilter]").forEach((btn) => {
  btn.addEventListener("click", () => {
    wardenFilter = btn.dataset.wfilter;
    document.querySelectorAll("#wardenStatusFilter button[data-wfilter]").forEach((b) => {
      const val = b.dataset.wfilter;
      const active = val === wardenFilter;
      b.className = active
        ? (val === "SAFE" ? "px-3 py-1 rounded-full font-medium bg-emerald-600 text-white"
          : val === "NEED_HELP" ? "px-3 py-1 rounded-full font-medium bg-red-600 text-white"
          : "px-3 py-1 rounded-full font-medium bg-slate-900 text-white")
        : "px-3 py-1 rounded-full font-medium bg-white border text-slate-700";
    });
    renderInlineWardenDashboard();
  });
});

function syncInlineWardenAccess() {
  const nav = $("wardenToggleNav");
  if (!nav) return;
  const saved = JSON.parse(localStorage.getItem("druksafe_profile") || "null");
  if (!saved) {
    nav.classList.add("hidden");
    $("wardenDashboardView")?.classList.add("hidden");
    return;
  }

  // Match live Firestore user by id, email, or name so updates reflect instantly
  const savedId = (saved.id || "").trim();
  const savedEmail = (saved.email || "").trim().toLowerCase();
  const savedName = (saved.name || "").trim().toLowerCase();

  const liveUser = allUsers.find((u) =>
    (savedId && u.id === savedId) ||
    (savedEmail && (u.email || "").trim().toLowerCase() === savedEmail) ||
    (savedName && (u.name || "").trim().toLowerCase() === savedName)
  ) || saved;

  localStorage.setItem("druksafe_profile", JSON.stringify(liveUser));

  const isWarden = (liveUser.role || "").trim().toUpperCase() === "WARDEN";
  if (isWarden) {
    nav.classList.remove("hidden");
    $("btnWardenPortal")?.classList.add("hidden");
    if (isWardenTabActive) renderInlineWardenDashboard();
  } else {
    nav.classList.add("hidden");
    $("wardenDashboardView")?.classList.add("hidden");
    if (isWardenTabActive) setWardenTab(false);
  }
}


let wardenMap = null;
let wardenMarkersLayer = null;

function renderWardenMap(visibleRows) {
  const mapEl = document.getElementById("wardenMap");
  const countEl = document.getElementById("wMapCount");
  if (!mapEl || !window.L) return;

  if (!wardenMap) {
    wardenMap = L.map("wardenMap", { zoomControl: true }).setView([27.4728, 89.6393], 8);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "© OpenStreetMap",
    }).addTo(wardenMap);
    wardenMarkersLayer = L.layerGroup().addTo(wardenMap);
  } else {
    wardenMarkersLayer.clearLayers();
  }

  const pinned = visibleRows.filter((x) => x.report?.lat != null && x.report?.lng != null);
  if (countEl) countEl.textContent = `${pinned.length} pinned`;

  const bounds = [];
  pinned.forEach(({ user, report, status }) => {
    const color = status === "NEED_HELP" ? "#dc2626" : "#059669";
    const marker = L.circleMarker([report.lat, report.lng], {
      radius: 9,
      fillColor: color,
      color: "#ffffff",
      weight: 2,
      opacity: 1,
      fillOpacity: 0.9,
    }).addTo(wardenMarkersLayer);

    marker.bindPopup(`
      <div style="font-size:12px;line-height:1.4">
        <b>${user.name}</b><br/>
        <span style="color:${color};font-weight:bold">${status === "NEED_HELP" ? "Need Help" : "Safe"}</span> • ${user.region}<br/>
        ${report.note ? `<i>${report.note}</i><br/>` : ""}
        <a href="https://www.google.com/maps?q=${report.lat},${report.lng}" target="_blank">Open in Google Maps</a>
      </div>
    `);
    bounds.push([report.lat, report.lng]);
  });

  // Critical for mobile & hidden tabs: force Leaflet to recalculate size after showing
  setTimeout(() => {
    wardenMap.invalidateSize();
    if (bounds.length) {
      wardenMap.fitBounds(bounds, { padding: [24, 24], maxZoom: 15 });
    } else {
      wardenMap.setView([27.4728, 89.6393], 8);
    }
  }, 200);
}

function renderInlineWardenDashboard() {
  const saved = JSON.parse(localStorage.getItem("druksafe_profile") || "null");
  if (!saved || saved.role !== "WARDEN") return;

  const myOrg = (saved.org || "").toLowerCase();
  const myRegion = (saved.region || "").toLowerCase();

  $("wardenScopeBadge").textContent = `${saved.org || "All Orgs"} • ${saved.region || "All Regions"}`;

  const activeEm = allEmergencies.find((em) => em.active) || allEmergencies[0];
  $("wardenEmTitle").textContent = activeEm ? `${activeEm.title} (${activeEm.severity})` : "No active emergency";
  $("wardenEmDate").textContent = activeEm ? `Created: ${formatWardenDate(activeEm.createdAt || activeEm.timestamp)}` : "";

  const scopedUsers = allUsers.filter((u) =>
    (!myOrg || (u.org || "").toLowerCase() === myOrg) &&
    (!myRegion || (u.region || "").toLowerCase() === myRegion)
  );

  const emReports = activeEm
    ? allReportsLive.filter((r) => r.emergencyId === activeEm.id)
    : [];

  const latestByUser = new Map();
  emReports.forEach((r) => {
    const key = r.userId || r.name;
    if (!latestByUser.has(key)) latestByUser.set(key, r);
  });

  const rows = scopedUsers.map((u) => {
    const rep = latestByUser.get(u.id) || latestByUser.get(u.name) || null;
    const status = rep ? rep.status : "PENDING";
    return { user: u, report: rep, status };
  });

  const safeCount = rows.filter((x) => x.status === "SAFE").length;
  const helpCount = rows.filter((x) => x.status === "NEED_HELP").length;
  const pendingCount = rows.filter((x) => x.status === "PENDING").length;

  $("wKpiSafe").textContent = safeCount;
  $("wKpiHelp").textContent = helpCount;
  $("wKpiPending").textContent = pendingCount;
  $("wTotalMembers").textContent = `${rows.length} member${rows.length === 1 ? "" : "s"}`;

  const visible = wardenFilter === "ALL" ? rows : rows.filter((x) => x.status === wardenFilter);
  const listEl = $("wardenReportList");
  if (!listEl) return;

  listEl.innerHTML = visible.map(({ user, report, status }) => {
    const badgeClass = status === "SAFE"
      ? "bg-emerald-100 text-emerald-700"
      : status === "NEED_HELP"
        ? "bg-red-100 text-red-700"
        : "bg-slate-100 text-slate-600";
    const badgeLabel = status === "SAFE" ? "Safe" : status === "NEED_HELP" ? "Need Help" : "Pending";
    const mapsUrl = report?.lat != null && report?.lng != null
      ? `https://www.google.com/maps?q=${report.lat},${report.lng}`
      : null;

    return `
      <div class="p-3 text-xs">
        <div class="flex justify-between items-start gap-2">
          <div class="min-w-0">
            <p class="font-semibold text-slate-900 break-words">${user.name}</p>
            <p class="text-slate-500">${user.phone || "No phone"} • ${user.region}</p>
            ${report?.note ? `<p class="text-slate-700 mt-1 break-words">${report.note}</p>` : ""}
            ${mapsUrl ? `<a href="${mapsUrl}" target="_blank" class="text-blue-600 font-medium hover:underline mt-1 inline-block">📍 View GPS Pin</a>` : ""}
          </div>
          <span class="px-2 py-0.5 rounded font-semibold shrink-0 ${badgeClass}">${badgeLabel}</span>
        </div>
      </div>`;
  }).join("") || `<p class="p-4 text-xs text-slate-400">No members matching this filter.</p>`;
  renderWardenMap(visible);
}
// Keep Warden Dashboard updated in real time
watchReports((reps) => {
  allReportsLive = reps;
  if (isWardenTabActive) renderInlineWardenDashboard();
});

// Hook into existing user snapshot updates
const _origSync = typeof syncWardenNav === "function" ? syncWardenNav : () => {};
setInterval(syncInlineWardenAccess, 1500);
syncInlineWardenAccess();


// ── VIEW & EDIT SUBMITTED REPORT ──
(function initEditableUserReport() {
  const styleId = "editableReportCardStyle";
  if (!document.getElementById(styleId)) {
    const s = document.createElement("style");
    s.id = styleId;
    s.textContent = ".hidden-edit-mode { display: none !important; }";
    document.head.appendChild(s);
  }

  let isEditing = false;

  function renderMyReportCard() {
    const form = document.getElementById("checkInForm");
    const activeEm = (typeof allEmergencies !== "undefined" ? allEmergencies : []).find((em) => em.active);
  const profile = JSON.parse(localStorage.getItem("druksafe_profile") || "null");
  if (!form || !activeEm || !profile) return;

    const myReport = allReportsLive.find(
      (r) => r.emergencyId === activeEm.id && r.userId === profile.id
    );

    let card = document.getElementById("mySubmittedReportCard");
    const submitBtn = form.querySelector('button[type="submit"]');

    if (!myReport) {
      if (card) card.remove();
      form.classList.remove("hidden-edit-mode");
      if (submitBtn && submitBtn.dataset.origLabel) {
        submitBtn.textContent = submitBtn.dataset.origLabel;
      }
      isEditing = false;
      return;
    }

    if (!card) {
      card = document.createElement("div");
      card.id = "mySubmittedReportCard";
      card.className = "mb-4 p-4 rounded-xl border border-emerald-200 bg-emerald-50 space-y-2 text-xs";
      form.parentNode.insertBefore(card, form);
    }

    const statusBadge = myReport.status === "SAFE"
      ? '<span class="px-2 py-0.5 rounded-full bg-emerald-600 text-white font-semibold">SAFE</span>'
      : `<span class="px-2 py-0.5 rounded-full bg-red-600 text-white font-semibold">${myReport.status || "SUBMITTED"}</span>`;
    const timeStr = new Date(myReport.updatedAt || myReport.createdAt).toLocaleString();

    card.innerHTML = `
      <div class="flex items-center justify-between gap-2">
        <span class="font-semibold text-sm text-slate-800">Your Submitted Report</span>
        ${statusBadge}
      </div>
      ${myReport.note || myReport.notes ? `<p class="text-slate-700"><b>Note:</b> ${myReport.note || myReport.notes}</p>` : ""}
      ${myReport.locationText || myReport.dzongkhag ? `<p class="text-slate-600"><b>Location:</b> ${myReport.locationText || myReport.dzongkhag}</p>` : ""}
      <p class="text-[11px] text-slate-500">Last saved: ${timeStr}</p>
      <div class="pt-1">
        <button id="editMyReportBtn" type="button" class="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white font-medium">
          ${isEditing ? "Cancel Edit" : "Edit Response"}
        </button>
      </div>
    `;

    document.getElementById("editMyReportBtn").onclick = () => {
      isEditing = !isEditing;
      if (isEditing) {
        // Pre-fill form fields if present
        if (form.status && myReport.status) form.status.value = myReport.status;
        if (form.note && myReport.note) form.note.value = myReport.note;
        if (form.notes && myReport.notes) form.notes.value = myReport.notes;
        if (submitBtn) {
          if (!submitBtn.dataset.origLabel) submitBtn.dataset.origLabel = submitBtn.textContent;
          submitBtn.textContent = "Update Report";
        }
        form.classList.remove("hidden-edit-mode");
      } else {
        form.classList.add("hidden-edit-mode");
      }
      renderMyReportCard();
    };

    if (!isEditing) {
      form.classList.add("hidden-edit-mode");
    } else if (submitBtn) {
      if (!submitBtn.dataset.origLabel) submitBtn.dataset.origLabel = submitBtn.textContent;
      submitBtn.textContent = "Update Report";
      form.classList.remove("hidden-edit-mode");
    }
  }

  // Re-render card whenever reports update or form submits
  const origWatch = window.requestAnimationFrame;
  setInterval(renderMyReportCard, 1200);
})();

// --- App Icon Badge & Push Notification Helpers ---
import { getMessaging as _getMessaging, getToken as _getToken } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging.js';
import { doc as _fcmDoc, setDoc as _fcmSetDoc } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

const VAPID_KEY = 'BBP75BzZ7TdanRg1NNPaEhK9E9Ej62iyvLtHn4hUn-JwfNAv4oZiuDZZT-ssqiGupu-OZzP3rBKs2bJ2XjAMt78';

export async function updateAppBadge(unreportedCount) {
  if ('setAppBadge' in navigator) {
    try {
      if (unreportedCount > 0) {
        await navigator.setAppBadge(unreportedCount);
      } else {
        await navigator.clearAppBadge();
      }
    } catch (err) {
      console.warn('Badge update failed:', err);
    }
  }
}

export async function enablePushNotifications(userId, db, app) {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    alert('Please allow notifications to receive UN Safety alerts.');
    return null;
  }

  const reg = await navigator.serviceWorker.register('/firebase-messaging-sw.js');
  const messaging = _getMessaging(app);
  const token = await _getToken(messaging, {
    vapidKey: VAPID_KEY,
    serviceWorkerRegistration: reg
  });

  if (token && userId) {
    await _fcmSetDoc(_fcmDoc(db, 'fcmTokens', userId), { token, updatedAt: Date.now() }, { merge: true });
  }
  return token;
}

window.updateAppBadge = updateAppBadge;
window.enablePushNotifications = enablePushNotifications;
