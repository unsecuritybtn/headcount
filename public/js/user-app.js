import { db, submitReport, uploadMedia, watchEmergencies } from "./firebase.js";
import { collection, onSnapshot, query, orderBy } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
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

// Restore saved profile on load
function restoreProfile() {
  const saved = JSON.parse(localStorage.getItem("druksafe_profile") || "null");
  if (saved) {
    $("regCard").classList.add("hidden");
    $("checkInCard").classList.remove("hidden");
    $("profileBadge").textContent = `${saved.name} • ${saved.org} (${saved.region})`;
  }
}
restoreProfile();

// Render Organization suggestions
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
      // Reset selected user if org changed
      selectedUser = null;
      $("selectedUserId").value = "";
      $("selectedUserPreview").classList.add("hidden");
      $("regNameInput").value = "";
      showNameSuggestions();
    };
  });
}

// Render Name suggestions (filtered by org if typed, and by name/region/email)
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

// Input event listeners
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

// Save registration
$("regForm").onsubmit = (e) => {
  e.preventDefault();
  if (!selectedUser) {
    // Allow exact-match fallback if user typed full name without clicking suggestion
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

// Emergency banner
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

// Submit Safe / Need Help report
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

// Live users listener WITH error handling (catches Firestore permission issues)
onSnapshot(
  query(collection(db, "users"), orderBy("name")),
  (snap) => {
    allUsers = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const statusEl = $("dirStatus");
    if (!allUsers.length) {
      statusEl.textContent = "No users found in the directory yet. Please ask your Admin to add or upload users.";
      statusEl.classList.remove("hidden");
    } else {
      statusEl.classList.add("hidden");
    }
  },
  (err) => {
    const statusEl = $("dirStatus");
    statusEl.textContent = `Could not load user directory (${err.code}). Please allow public read on the 'users' collection in Firestore Rules.`;
    statusEl.classList.remove("hidden");
  }
);

watchEmergencies((em) => { allEmergencies = em; renderEmergencyBanner(); });
