import {
  loginAdmin, logoutAdmin, watchAuth,
  addUser, updateUserRole, deleteUser, watchUsers, bulkImportUsers,
  submitReport, watchReports, uploadMedia,
  createEmergency, updateEmergency, deleteEmergencyWithReports, watchEmergencies,
} from "./firebase.js";
import { loadMap, updateMapColors } from "./map.js";
import { detectLocation } from "./location.js";

// Change this to the exact email you created in Firebase Authentication
const SUPER_ADMIN_EMAILS = ["admin@education.gov.bt", "upshift@education.gov.bt"];

let allUsers = [];
let allReports = [];
let allEmergencies = [];
let currentUser = null;        // Firebase Auth user (Admin / Warden)
let currentRole = null;        // "SUPER_ADMIN" | "WARDEN" | null
let detectedLoc = { source: "Manual", lat: null, lng: null, dzongkhag: "Thimphu" };
let activeDzongkhag = null;
let editingEmergencyId = null;

// Elements
const $ = (id) => document.getElementById(id);

// View Switching
function showView(viewId) {
  ["viewUser", "viewLogin", "viewAdmin"].forEach((id) => $(id)?.classList.add("hidden"));
  $(viewId)?.classList.remove("hidden");
}
$("btnUserView").onclick = () => showView("viewUser");
$("btnAdminView").onclick = () => showView(currentUser ? "viewAdmin" : "viewLogin");

// ── AUTO LOCATION ──
detectLocation().then((loc) => {
  detectedLoc = loc;
  $("locStatus").textContent = loc.lat
    ? `GPS/IP Ready: ${loc.dzongkhag} (${loc.lat}, ${loc.lng} • ${loc.source})`
    : `Default region: ${loc.dzongkhag}`;
});

// ── EXCEL / CSV UPLOAD (Super Admin) ──
$("excelInput")?.addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const data = await file.arrayBuffer();
  const wb = XLSX.read(data);
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]);
  await bulkImportUsers(rows);
  alert(`Imported ${rows.length} users successfully!`);
  e.target.value = "";
});

// ── MANUAL ADD USER ──
$("addUserForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  await addUser({
    name: fd.get("name").trim(),
    org: fd.get("org").trim(),
    region: fd.get("region").trim(),
    email: fd.get("email").trim().toLowerCase(),
    role: fd.get("role"),
    wardenEmail: fd.get("wardenEmail").trim().toLowerCase(),
  });
  e.target.reset();
});

// ── USER MOBILE REGISTRATION (Dropdowns from uploaded users) ──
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

  // Restore saved mobile registration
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

// ── SUBMIT CHECK-IN (Safe / Need Help + Media) ──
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

// ── ADMIN / WARDEN LOGIN ──
$("loginForm").onsubmit = async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  try {
    await loginAdmin(fd.get("email"), fd.get("password"));
  } catch (err) {
    $("loginError").textContent = "Invalid email or password.";
  }
};
$("btnLogout").onclick = () => logoutAdmin();

watchAuth((user) => {
  currentUser = user;
  if (!user) {
    currentRole = null;
    $("adminRoleBadge").textContent = "";
    return;
  }
  const email = user.email.toLowerCase();
  const isSuper = SUPER_ADMIN_EMAILS.includes(email);
  const matchingUser = allUsers.find((u) => u.email === email && u.role === "WARDEN");
  currentRole = isSuper ? "SUPER_ADMIN" : matchingUser ? "WARDEN" : "WARDEN";
  $("adminRoleBadge").textContent = `${currentRole === "SUPER_ADMIN" ? "Super Admin" : "Warden"} (${email})`;
  $("superAdminTools").classList.toggle("hidden", currentRole !== "SUPER_ADMIN");
  showView("viewAdmin");
  renderAdminDashboard();
});

// ── EMERGENCY CRUD ──
$("emergencyForm").onsubmit = async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const payload = {
    title: fd.get("title"),
    severity: fd.get("severity"),
    message: fd.get("message"),
  };
  if (editingEmergencyId) {
    await updateEmergency(editingEmergencyId, payload);
    editingEmergencyId = null;
    $("emSubmitBtn").textContent = "Announce Emergency";
  } else {
    await createEmergency(payload);
  }
  e.target.reset();
};

// ── RENDERING ──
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

function renderAdminDashboard() {
  // Scope data for Wardens vs Super Admin
  const email = currentUser?.email?.toLowerCase() || "";
  const isSuper = currentRole === "SUPER_ADMIN";
  const scopedReports = isSuper
    ? allReports
    : allReports.filter((r) => r.wardenEmail === email);
  const filteredReports = activeDzongkhag
    ? scopedReports.filter((r) => r.dzongkhag === activeDzongkhag)
    : scopedReports;

  // KPIs
  $("kpiTotal").textContent = scopedReports.length;
  $("kpiSafe").textContent = scopedReports.filter((r) => r.status === "SAFE").length;
  $("kpiHelp").textContent = scopedReports.filter((r) => r.status === "NEED_HELP").length;

  // Reports with Google Maps pin
  $("reportList").innerHTML = filteredReports.map((r) => {
    const mapsUrl = r.lat != null && r.lng != null ? `https://www.google.com/maps?q=${r.lat},${r.lng}` : null;
    const media = r.mediaUrl
      ? r.mediaType?.startsWith("video/")
        ? `<video src="${r.mediaUrl}" controls class="mt-2 rounded max-h-36 bg-black w-full"></video>`
        : `<img src="${r.mediaUrl}" class="mt-2 rounded max-h-36 border object-cover" />`
      : "";
    return `
      <div class="p-3 border-b text-sm">
        <div class="flex justify-between gap-2">
          <div>
            <p class="font-semibold">${r.name} <span class="text-slate-500 font-normal">(${r.org})</span></p>
            <p class="text-xs text-slate-600">${r.dzongkhag} ${r.lat ? `• ${r.lat}, ${r.lng} (${r.locSource})` : ""}</p>
            <p class="text-xs mt-1">${r.note || "No description"}</p>
            ${mapsUrl ? `<a href="${mapsUrl}" target="_blank" class="text-xs text-blue-600 font-medium hover:underline mt-1 inline-block">📍 View on Google Maps</a>` : ""}
          </div>
          <span class="h-fit px-2 py-0.5 rounded text-xs font-medium ${r.status === "NEED_HELP" ? "bg-red-100 text-red-700" : "bg-emerald-100 text-emerald-700"}">${r.status === "NEED_HELP" ? "Need Help" : "Safe"}</span>
        </div>
        ${media}
      </div>`;
  }).join("") || `<p class="p-4 text-xs text-slate-400">No reports yet.</p>`;

  // Emergencies list (CRUD + Cascade Delete)
  $("adminEmergencyList").innerHTML = allEmergencies.map((em) => `
    <div class="p-3 flex justify-between items-start gap-2 text-sm border-b">
      <div>
        <p class="font-semibold">${em.title} <span class="text-xs px-1.5 py-0.5 rounded bg-slate-100">${em.severity}</span></p>
        <p class="text-xs text-slate-600">${em.message}</p>
      </div>
      ${isSuper ? `
      <div class="flex gap-2 text-xs shrink-0">
        <button data-edit-em="${em.id}" class="text-blue-600 hover:underline">Edit</button>
        <button data-del-em="${em.id}" class="text-red-600 hover:underline">Delete + Wipe Data</button>
      </div>` : ""}
    </div>`).join("");

  $("adminEmergencyList").querySelectorAll("[data-edit-em]").forEach((b) =>
    b.onclick = () => {
      const em = allEmergencies.find((x) => x.id === b.dataset.editEm);
      editingEmergencyId = em.id;
      const f = $("emergencyForm");
      f.title.value = em.title; f.severity.value = em.severity; f.message.value = em.message;
      $("emSubmitBtn").textContent = "Update Emergency";
    }
  );
  $("adminEmergencyList").querySelectorAll("[data-del-em]").forEach((b) =>
    b.onclick = async () => {
      if (confirm("Delete this emergency AND permanently wipe all associated Safe/Need Help reports and uploaded media?")) {
        await deleteEmergencyWithReports(b.dataset.delEm);
      }
    }
  );

  // Users directory (Super Admin)
  if (isSuper) {
    $("usersTableBody").innerHTML = allUsers.map((u) => `
      <tr class="border-b text-xs">
        <td class="p-2 font-medium">${u.name}</td>
        <td class="p-2">${u.org}</td>
        <td class="p-2">${u.region}</td>
        <td class="p-2">${u.role}</td>
        <td class="p-2 flex gap-2">
          <button data-toggle-role="${u.id}" class="text-blue-600 hover:underline">${u.role === "WARDEN" ? "Make User" : "Make Warden"}</button>
          <button data-del-user="${u.id}" class="text-red-600 hover:underline">Remove</button>
        </td>
      </tr>`).join("");

    $("usersTableBody").querySelectorAll("[data-toggle-role]").forEach((b) =>
      b.onclick = () => {
        const u = allUsers.find((x) => x.id === b.dataset.toggleRole);
        updateUserRole(u.id, { role: u.role === "WARDEN" ? "USER" : "WARDEN" });
      }
    );
    $("usersTableBody").querySelectorAll("[data-del-user]").forEach((b) =>
      b.onclick = () => deleteUser(b.dataset.delUser)
    );
  }

  updateMapColors(scopedReports);
}

// Live listeners
loadMap($("bhutanMapContainer"), (dz) => { activeDzongkhag = activeDzongkhag === dz ? null : dz; renderAdminDashboard(); });
watchUsers((u) => { allUsers = u; populateRegistrationDropdowns(); renderAdminDashboard(); });
watchEmergencies((em) => { allEmergencies = em; renderEmergencyBanner(); renderAdminDashboard(); });
watchReports((r) => { allReports = r; renderAdminDashboard(); });
