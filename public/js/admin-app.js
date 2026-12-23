import {
  loginAdmin, logoutAdmin, watchAuth,
  addUser, updateUser, deleteUser, watchUsers, bulkImportUsers,
  watchReports, createEmergency, updateEmergency, deleteEmergencyWithReports, watchEmergencies,
} from "./firebase.js";
import { loadMap, updateMapColors } from "./map.js";

const SUPER_ADMIN_EMAILS = [
  "dr.adhikari19@gmail.com",
  "upshift@education.gov.bt",
  "admin@education.gov.bt",
];
const $ = (id) => document.getElementById(id);

let allUsers = [];
let allReports = [];
let allEmergencies = [];
let currentUser = null;
let currentRole = null;
let wardenRegion = null;
let wardenOrg = null;
let activeDzongkhag = null;
let editingEmergencyId = null;
let editingUserId = null;

if (window.location.search.includes("password=")) {
  window.history.replaceState({}, document.title, window.location.pathname);
}

// Auth
$("loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  try {
    await loginAdmin(fd.get("email"), fd.get("password"));
    $("loginError").textContent = "";
    e.target.reset();
  } catch {
    $("loginError").textContent = "Invalid email or password.";
  }
});
$("btnLogout").onclick = () => logoutAdmin();

function applyRole() {
  if (!currentUser) return;
  const email = currentUser.email.toLowerCase();
  const isSuper = SUPER_ADMIN_EMAILS.includes(email);
  const userRecord = allUsers.find((u) => (u.email || "").toLowerCase() === email && u.role === "WARDEN");

  currentRole = isSuper ? "SUPER_ADMIN" : "WARDEN";
  wardenRegion = userRecord?.region || null;
  wardenOrg = userRecord?.org || null;

  $("adminRoleBadge").textContent = isSuper
    ? `Super Admin (${email})`
    : `Warden (${email})${wardenOrg || wardenRegion ? ` — ${wardenOrg || "All Orgs"} • ${wardenRegion || "All Regions"}` : ""}`;
  $("superAdminTools").classList.toggle("hidden", !isSuper);
}

watchAuth((user) => {
  currentUser = user;
  if (!user) {
    currentRole = null;
    wardenRegion = null;
    wardenOrg = null;
    $("viewLogin").classList.remove("hidden");
    $("viewAdmin").classList.add("hidden");
    $("btnLogout").classList.add("hidden");
    return;
  }
  applyRole();
  $("viewLogin").classList.add("hidden");
  $("viewAdmin").classList.remove("hidden");
  $("btnLogout").classList.remove("hidden");
  renderAdminDashboard();
});

// Excel Upload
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

// Add / Update User
$("addUserForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const payload = {
    name: fd.get("name").trim(),
    email: fd.get("email").trim().toLowerCase(),
    phone: fd.get("phone").trim(),
    org: fd.get("org").trim(),
    region: fd.get("region").trim(),
    role: fd.get("role"),
  };
  if (editingUserId) {
    await updateUser(editingUserId, payload);
    editingUserId = null;
    $("userSubmitBtn").textContent = "Add User";
  } else {
    await addUser(payload);
  }
  e.target.reset();
});

// Emergency CRUD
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

function renderOrgCards(scopedUsers, scopedReports) {
  const grid = $("orgCardsGrid");
  if (!grid) return;

  const orgNames = [...new Set([
    ...scopedUsers.map((u) => (u.org || "").trim()),
    ...scopedReports.map((r) => (r.org || "").trim()),
  ].filter(Boolean))].sort();

  if (!orgNames.length) {
    grid.innerHTML = `<div class="col-span-full bg-white p-4 rounded-xl border text-xs text-slate-400">No organizations yet. Add or import users to generate organization cards automatically.</div>`;
    return;
  }

  grid.innerHTML = orgNames.map((orgName) => {
    const orgUsers = scopedUsers.filter((u) => (u.org || "").trim().toLowerCase() === orgName.toLowerCase());
    const orgReports = scopedReports.filter((r) => (r.org || "").trim().toLowerCase() === orgName.toLowerCase());

    // Keep only the latest report per user for accurate counts
    const latestByUser = new Map();
    orgReports.forEach((r) => {
      const key = r.userId || r.name;
      if (!latestByUser.has(key)) latestByUser.set(key, r);
    });
    const latest = [...latestByUser.values()];
    const safeCount = latest.filter((r) => r.status === "SAFE").length;
    const helpCount = latest.filter((r) => r.status === "NEED_HELP").length;
    const unreported = Math.max(orgUsers.length - latest.length, 0);

    const wardens = orgUsers.filter((u) => u.role === "WARDEN");
    const regions = [...new Set(orgUsers.map((u) => u.region).filter(Boolean))];

    return `
      <div class="bg-white p-4 rounded-xl border shadow-sm space-y-3">
        <div class="flex justify-between items-start gap-2">
          <div>
            <h3 class="font-semibold text-sm text-slate-900">${orgName}</h3>
            <p class="text-[11px] text-slate-500">${regions.length ? regions.join(", ") : "No regions"}</p>
          </div>
          <span class="text-xs font-semibold bg-slate-100 text-slate-700 px-2 py-0.5 rounded-full shrink-0">
            ${orgUsers.length} user${orgUsers.length === 1 ? "" : "s"}
          </span>
        </div>

        <div class="grid grid-cols-3 gap-2 text-center">
          <div class="bg-emerald-50 border border-emerald-100 rounded-lg py-1.5">
            <p class="text-[10px] text-emerald-700 font-medium">Safe</p>
            <p class="text-base font-bold text-emerald-700">${safeCount}</p>
          </div>
          <div class="bg-red-50 border border-red-100 rounded-lg py-1.5">
            <p class="text-[10px] text-red-700 font-medium">Need Help</p>
            <p class="text-base font-bold text-red-700">${helpCount}</p>
          </div>
          <div class="bg-slate-50 border border-slate-200 rounded-lg py-1.5">
            <p class="text-[10px] text-slate-600 font-medium">Pending</p>
            <p class="text-base font-bold text-slate-700">${unreported}</p>
          </div>
        </div>

        <div class="pt-2 border-t text-[11px] text-slate-600">
          <span class="font-medium text-slate-700">Wardens:</span>
          ${wardens.length
            ? wardens.map((w) => `${w.name} (${w.region})`).join(", ")
            : `<span class="text-slate-400">Unassigned</span>`}
        </div>
      </div>`;
  }).join("");
}

function renderAdminDashboard() {
  if (!currentUser) return;
  applyRole();
  const isSuper = currentRole === "SUPER_ADMIN";

  // Wardens are scoped to their specific Organization + Region
  const scopedUsers = isSuper
    ? allUsers
    : allUsers.filter((u) => {
        const matchOrg = wardenOrg ? (u.org || "").toLowerCase() === wardenOrg.toLowerCase() : true;
        const matchReg = wardenRegion ? (u.region || "").toLowerCase() === wardenRegion.toLowerCase() : true;
        return (wardenOrg || wardenRegion) && matchOrg && matchReg;
      });

  const scopedReports = isSuper
    ? allReports
    : allReports.filter((r) => {
        const matchOrg = wardenOrg ? (r.org || "").toLowerCase() === wardenOrg.toLowerCase() : true;
        const matchReg = wardenRegion ? (r.region || r.dzongkhag || "").toLowerCase() === wardenRegion.toLowerCase() : true;
        return (wardenOrg || wardenRegion) && matchOrg && matchReg;
      });

  const filteredReports = activeDzongkhag
    ? scopedReports.filter((r) => r.dzongkhag === activeDzongkhag)
    : scopedReports;

  $("kpiTotal").textContent = scopedReports.length;
  $("kpiSafe").textContent = scopedReports.filter((r) => r.status === "SAFE").length;
  $("kpiHelp").textContent = scopedReports.filter((r) => r.status === "NEED_HELP").length;

  renderOrgCards(scopedUsers, scopedReports);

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
            <p class="text-xs text-slate-600">${r.region || r.dzongkhag} ${r.lat ? `• ${r.lat}, ${r.lng} (${r.locSource})` : ""}</p>
            <p class="text-xs mt-1">${r.note || "No description"}</p>
            ${mapsUrl ? `<a href="${mapsUrl}" target="_blank" class="text-xs text-blue-600 font-medium hover:underline mt-1 inline-block">📍 View on Google Maps</a>` : ""}
          </div>
          <span class="h-fit px-2 py-0.5 rounded text-xs font-medium ${r.status === "NEED_HELP" ? "bg-red-100 text-red-700" : "bg-emerald-100 text-emerald-700"}">${r.status === "NEED_HELP" ? "Need Help" : "Safe"}</span>
        </div>
        ${media}
      </div>`;
  }).join("") || `<p class="p-4 text-xs text-slate-400">No reports yet.</p>`;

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

  if (isSuper) {
    $("usersTableBody").innerHTML = allUsers.map((u, idx) => `
      <tr class="border-b text-xs">
        <td class="p-3 text-slate-500 font-medium">${idx + 1}</td>
        <td class="p-3 font-medium">${u.name}</td>
        <td class="p-3">${u.email || "-"}</td>
        <td class="p-3">${u.phone || "-"}</td>
        <td class="p-3">${u.org}</td>
        <td class="p-3">${u.region}</td>
        <td class="p-3 font-semibold ${u.role === "WARDEN" ? "text-amber-700" : ""}">${u.role}</td>
        <td class="p-3 flex gap-2 whitespace-nowrap">
          <button data-edit-user="${u.id}" class="text-blue-600 hover:underline">Edit</button>
          <button data-toggle-role="${u.id}" class="text-amber-700 hover:underline">${u.role === "WARDEN" ? "Make User" : "Make Warden"}</button>
          <button data-del-user="${u.id}" class="text-red-600 hover:underline">Delete</button>
        </td>
      </tr>`).join("");

    $("usersTableBody").querySelectorAll("[data-edit-user]").forEach((b) =>
      b.onclick = () => {
        const u = allUsers.find((x) => x.id === b.dataset.editUser);
        editingUserId = u.id;
        const f = $("addUserForm");
        f.name.value = u.name || "";
        f.email.value = u.email || "";
        f.phone.value = u.phone || "";
        f.org.value = u.org || "";
        f.region.value = u.region || "";
        f.role.value = u.role || "USER";
        $("userSubmitBtn").textContent = "Update User";
      }
    );
    $("usersTableBody").querySelectorAll("[data-toggle-role]").forEach((b) =>
      b.onclick = () => {
        const u = allUsers.find((x) => x.id === b.dataset.toggleRole);
        updateUser(u.id, { role: u.role === "WARDEN" ? "USER" : "WARDEN" });
      }
    );
    $("usersTableBody").querySelectorAll("[data-del-user]").forEach((b) =>
      b.onclick = () => {
        if (confirm("Delete this user?")) deleteUser(b.dataset.delUser);
      }
    );
  }

  updateMapColors(scopedReports);
}

loadMap($("bhutanMapContainer"), (dz) => { activeDzongkhag = activeDzongkhag === dz ? null : dz; renderAdminDashboard(); });
watchUsers((u) => { allUsers = u; renderAdminDashboard(); });
watchEmergencies((em) => { allEmergencies = em; renderAdminDashboard(); });
watchReports((r) => { allReports = r; renderAdminDashboard(); });
