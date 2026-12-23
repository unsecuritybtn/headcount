import { db, submitReport, uploadMedia, watchEmergencies } from "./firebase.js";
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
  $("locStatus").textContent = loc.lat
    ? `Location ready: ${loc.dzongkhag} (${loc.lat}, ${loc.lng} • ${loc.source})`
    : `Default region: ${loc.dzongkhag}`;
});

function restoreProfile() {
  const saved = JSON.parse(localStorage.getItem("druksafe_profile") || "null");
  if (saved) {
    $("regCard").classList.add("hidden");
    $("checkInCard").classList.remove("hidden");
    $("profileBadge").textContent = `${saved.name} • ${saved.org} (${saved.region})`;
  }
}
restoreProfile();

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
      $("selectedUserId").value = "";
      $("selectedUserPreview").classList.add("hidden");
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
      $("selectedUserPreview").classList.remove("hidden");
      ul.classList.add("hidden");
    };
  });
}

$("regOrgInput").addEventListener("focus", showOrgSuggestions);
$("regOrgInput").addEventListener("input", showOrgSuggestions);
$("regOrgInput").addEventListener("blur", () => setTimeout(() => $("orgSuggestions").classList.add("hidden"), 150));

$("regNameInput").addEventListener("focus", showNameSuggestions);
$("regNameInput").addEventListener("input", () => {
  selectedUser = null;
  $("selectedUserId").value = "";
  $("selectedUserPreview").classList.add("hidden");
  showNameSuggestions();
});
$("regNameInput").addEventListener("blur", () => setTimeout(() => $("nameSuggestions").classList.add("hidden"), 150));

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
  $("checkInCard").classList.add("hidden");
};

function renderEmergencyBanner() {
  const active = allEmergencies.filter((e) => e.active);
  const el = $("emergencyBanner");
  if (!active.length) {
    el.innerHTML = `<div class="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium">No active emergency. You're all clear.</div>`;
    return;
  }
  el.innerHTML = active.map((a) => `
    <div class="border-l-4 ${a.severity === "CRITICAL" ? "border-red-600 bg-red-50 text-red-900" : "border-amber-500 bg-amber-50 text-amber-900"} p-3 rounded-r-lg text-sm">
      <p class="font-bold">ACTIVE EMERGENCY: ${a.title} (${a.severity})</p>
      <p class="text-xs mt-0.5">${a.message}</p>
    </div>`).join("");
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
    const file = e.target.media?.files?.[0];
    const media = await uploadMedia(file);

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

watchEmergencies((em) => { allEmergencies = em; renderEmergencyBanner(); });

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
