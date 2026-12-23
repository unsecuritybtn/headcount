import { watchUsers, submitReport, uploadMedia, watchEmergencies } from "./firebase.js";
import { detectLocation } from "./location.js";

const $ = (id) => document.getElementById(id);
let allUsers = [];
let allEmergencies = [];
let detectedLoc = { source: "Manual", lat: null, lng: null, dzongkhag: "Thimphu" };

// Auto-detect GPS / IP location
detectLocation().then((loc) => {
  detectedLoc = loc;
  $("locStatus").textContent = loc.lat
    ? `Location ready: ${loc.dzongkhag} (${loc.lat}, ${loc.lng} • ${loc.source})`
    : `Default region: ${loc.dzongkhag}`;
});

// Registration dropdowns
function populateRegistrationDropdowns() {
  const orgSelect = $("regOrg");
  const nameSelect = $("regName");
  const orgs = [...new Set(allUsers.map((u) => u.org).filter(Boolean))].sort();
  const prevOrg = orgSelect.value;

  orgSelect.innerHTML = `<option value="">Select Organization</option>` +
    orgs.map((o) => `<option value="${o}">${o}</option>`).join("");
  if (orgs.includes(prevOrg)) orgSelect.value = prevOrg;

  const filtered = orgSelect.value
    ? allUsers.filter((u) => u.org === orgSelect.value)
    : allUsers;
  nameSelect.innerHTML = `<option value="">Select Your Name</option>` +
    filtered.map((u) => `<option value="${u.id}">${u.name} (${u.region})</option>`).join("");

  const saved = JSON.parse(localStorage.getItem("druksafe_profile") || "null");
  if (saved) {
    $("regCard").classList.add("hidden");
    $("checkInCard").classList.remove("hidden");
    $("profileBadge").textContent = `${saved.name} • ${saved.org} (${saved.region})`;
  }
}

$("regOrg").onchange = populateRegistrationDropdowns;
$("regForm").onsubmit = (e) => {
  e.preventDefault();
  const user = allUsers.find((u) => u.id === $("regName").value);
  if (!user) return;
  localStorage.setItem("druksafe_profile", JSON.stringify(user));
  populateRegistrationDropdowns();
};
$("btnChangeProfile").onclick = () => {
  localStorage.removeItem("druksafe_profile");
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
      wardenEmail: profile.wardenEmail || "",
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

watchUsers((u) => { allUsers = u; populateRegistrationDropdowns(); });
watchEmergencies((em) => { allEmergencies = em; renderEmergencyBanner(); });
