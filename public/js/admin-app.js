import {
  loginAdmin, logoutAdmin, watchAuth,
  addUser, updateUser, deleteUser, watchUsers, bulkImportUsers,
  watchReports, createEmergency, updateEmergency, deleteEmergencyWithReports, watchEmergencies,
} from "./firebase.js";
import { loadMap, updateMapColors } from "./map.js";

const SUPER_ADMIN_EMAILS = [
  "dr.adhikari19@gmail.com",
  "upshift@education.gov.bt",
  "karma.chogyal@undp.org",
];
const $ = (id) => document.getElementById(id);
function formatDate(ts) {
  if (!ts) return "Unknown date";
  const d = typeof ts.toDate === "function" ? ts.toDate() : new Date(ts);
  if (isNaN(d.getTime())) return "Unknown date";
  return d.toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

let allUsers = [];
let allReports = [];
let allEmergencies = [];
let currentUser = null;
let currentRole = null;
let wardenRegion = null;
let wardenOrg = null;
let activeDzongkhag = null;
let activeStatusFilter = "ALL";
let editingEmergencyId = null;
let editingUserId = null;
let activeDetailEmergencyId = null;
let detailMap = null;
let detailMarkersLayer = null;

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

function getScopedData() {
  const isSuper = currentRole === "SUPER_ADMIN";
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
  return { isSuper, scopedUsers, scopedReports };
}

// ── EMERGENCY DETAILS & MAP MODAL ──
function openEmergencyDetails(emergencyId) {
  activeDetailEmergencyId = emergencyId;
  $("emergencyDetailsModal")?.classList.remove("hidden");
  renderEmergencyDetailsModal();
}

function closeEmergencyDetails() {
  activeDetailEmergencyId = null;
  $("emergencyDetailsModal")?.classList.add("hidden");
}

$("closeEmDetailBtn")?.addEventListener("click", closeEmergencyDetails);
$("emergencyDetailsModal")?.addEventListener("click", (e) => {
  if (e.target.id === "emergencyDetailsModal") closeEmergencyDetails();
});
$("emDetailFilter")?.addEventListener("change", renderEmergencyDetailsModal);

function renderEmergencyDetailsModal() {
  if (!activeDetailEmergencyId) return;
  const em = allEmergencies.find((x) => x.id === activeDetailEmergencyId);
  if (!em) return closeEmergencyDetails();

  const { scopedUsers, scopedReports } = getScopedData();
  const emReports = scopedReports.filter((r) => r.emergencyId === em.id);

  // Deduplicate latest report per user for accurate Safe/Help/Pending counts
  const latestByUser = new Map();
  emReports.forEach((r) => {
    const key = r.userId || r.name;
    if (!latestByUser.has(key)) latestByUser.set(key, r);
  });
  const latest = [...latestByUser.values()];
  const safeCount = latest.filter((r) => r.status === "SAFE").length;
  const helpCount = latest.filter((r) => r.status === "NEED_HELP").length;
  const totalUsers = Math.max(scopedUsers.length, latest.length);
  const pendingCount = Math.max(totalUsers - latest.length, 0);
  const safePct = totalUsers ? Math.round((safeCount / totalUsers) * 100) : 0;
  const helpPct = totalUsers ? Math.round((helpCount / totalUsers) * 100) : 0;

  $("emDetailTitle").textContent = em.title;
  $("emDetailSeverity").textContent = em.severity;
  $("emDetailMessage").textContent = em.message || "";
  $("emDetailTotal").textContent = emReports.length;
  $("emDetailSafe").textContent = safeCount;
  $("emDetailHelp").textContent = helpCount;
  $("emDetailPending").textContent = pendingCount;
  $("emBarSafe").style.width = `${safePct}%`;
  $("emBarHelp").style.width = `${helpPct}%`;
  $("emDetailPctText").textContent = `${safePct + helpPct}% reported (${latest.length}/${totalUsers})`;

  // Filtered list
  const filterVal = $("emDetailFilter")?.value || "ALL";
  const visibleReports = filterVal === "ALL"
    ? emReports
    : emReports.filter((r) => r.status === filterVal);

  $("emDetailReportList").innerHTML = visibleReports.map((r) => {
    const mapsUrl = r.lat != null && r.lng != null ? `https://www.google.com/maps?q=${r.lat},${r.lng}` : null;
    const media = r.mediaUrl
      ? r.mediaType?.startsWith("video/")
        ? `<video src="${r.mediaUrl}" controls class="mt-2 rounded max-h-28 bg-black w-full"></video>`
        : `<img src="${r.mediaUrl}" class="mt-2 rounded max-h-28 border object-cover" />`
      : "";
    return `
      <div class="p-3 text-xs">
        <div class="flex justify-between gap-2">
          <div>
            <p class="font-semibold text-slate-900">${r.name} <span class="text-slate-500 font-normal">(${r.org})</span></p>
            <p class="text-slate-500">${r.region || r.dzongkhag}${r.lat != null ? ` • ${r.lat}, ${r.lng}` : ""}</p>
            <p class="mt-1 text-slate-700">${r.note || "No description"}</p>
            ${mapsUrl ? `<a href="${mapsUrl}" target="_blank" class="text-blue-600 font-medium hover:underline mt-1 inline-block">📍 Open in Google Maps</a>` : ""}
          </div>
          <span class="h-fit px-2 py-0.5 rounded font-medium shrink-0 ${r.status === "NEED_HELP" ? "bg-red-100 text-red-700" : "bg-emerald-100 text-emerald-700"}">${r.status === "NEED_HELP" ? "Need Help" : "Safe"}</span>
        </div>
        ${media}
      </div>`;
  }).join("") || `<p class="p-4 text-xs text-slate-400">No reports matching this filter.</p>`;

  // Render Leaflet Interactive Map with GPS pins
  if (window.L) {
    if (!detailMap) {
      detailMap = L.map("emDetailMap").setView([27.4728, 89.6393], 8);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "© OpenStreetMap",
      }).addTo(detailMap);
      detailMarkersLayer = L.layerGroup().addTo(detailMap);
    } else {
      detailMarkersLayer.clearLayers();
    }

    const pinned = visibleReports.filter((r) => r.lat != null && r.lng != null);
    $("emMapCount").textContent = `${pinned.length} pinned`;
    const bounds = [];

    pinned.forEach((r) => {
      const color = r.status === "NEED_HELP" ? "#dc2626" : "#059669";
      const marker = L.circleMarker([r.lat, r.lng], {
        radius: 9,
        fillColor: color,
        color: "#ffffff",
        weight: 2,
        opacity: 1,
        fillOpacity: 0.9,
      }).addTo(detailMarkersLayer);

      marker.bindPopup(`
        <div style="font-size:12px;line-height:1.4">
          <b>${r.name}</b> (${r.org})<br/>
          <span style="color:${color};font-weight:bold">${r.status === "NEED_HELP" ? "Need Help" : "Safe"}</span> • ${r.region || r.dzongkhag}<br/>
          ${r.note ? `<i>${r.note}</i><br/>` : ""}
          <a href="https://www.google.com/maps?q=${r.lat},${r.lng}" target="_blank">Open in Google Maps</a>
        </div>
      `);
      bounds.push([r.lat, r.lng]);
    });

    setTimeout(() => {
      detailMap.invalidateSize();
      if (bounds.length) detailMap.fitBounds(bounds, { padding: [30, 30], maxZoom: 15 });
      else detailMap.setView([27.4728, 89.6393], 8);
    }, 150);
  }
}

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
  const { isSuper, scopedUsers, scopedReports } = getScopedData();

  const regionFilteredReports = activeDzongkhag
    ? scopedReports.filter((r) => r.dzongkhag === activeDzongkhag)
    : scopedReports;

  if ($("filterCountAll")) $("filterCountAll").textContent = regionFilteredReports.length;
  if ($("filterCountSafe")) $("filterCountSafe").textContent = regionFilteredReports.filter((r) => r.status === "SAFE").length;
  if ($("filterCountHelp")) $("filterCountHelp").textContent = regionFilteredReports.filter((r) => r.status === "NEED_HELP").length;

  const filteredReports = activeStatusFilter === "ALL"
    ? regionFilteredReports
    : regionFilteredReports.filter((r) => r.status === activeStatusFilter);

  document.querySelectorAll("#reportStatusFilter button[data-status-filter]").forEach((btn) => {
    const val = btn.dataset.statusFilter;
    const isActive = val === activeStatusFilter;
    if (val === "ALL") {
      btn.className = isActive
        ? "px-2.5 py-1 rounded-full font-medium bg-slate-900 text-white"
        : "px-2.5 py-1 rounded-full font-medium bg-white border text-slate-700 hover:bg-slate-100";
    } else if (val === "SAFE") {
      btn.className = isActive
        ? "px-2.5 py-1 rounded-full font-medium bg-emerald-600 text-white"
        : "px-2.5 py-1 rounded-full font-medium bg-white border text-emerald-700 hover:bg-emerald-50";
    } else {
      btn.className = isActive
        ? "px-2.5 py-1 rounded-full font-medium bg-red-600 text-white"
        : "px-2.5 py-1 rounded-full font-medium bg-white border text-red-700 hover:bg-red-50";
    }
  });

  
  // Populate Latest Emergency Banner above KPIs
  const latestBanner = $("latestEmergencyBanner");
  if (latestBanner) {
    const activeEm = allEmergencies.find((em) => em.active) || allEmergencies[0];
    if (activeEm) {
      $("latestEmTitle").textContent = activeEm.title || "Untitled Emergency";
      $("latestEmSeverity").textContent = activeEm.severity || "INFO";
      $("latestEmMessage").textContent = activeEm.message || "";
      $("latestEmDate").textContent = formatDate(activeEm.createdAt || activeEm.timestamp || activeEm.date);
      latestBanner.classList.remove("hidden");
    } else {
      latestBanner.classList.add("hidden");
    }
  }

  $("kpiTotal").textContent = scopedReports.length;
  $("kpiSafe").textContent = scopedReports.filter((r) => r.status === "SAFE").length;
  $("kpiHelp").textContent = scopedReports.filter((r) => r.status === "NEED_HELP").length;

  renderOrgCards(scopedUsers, scopedReports);

  $("reportList").innerHTML = filteredReports.map((r) => {
    const em = allEmergencies.find((x) => x.id === r.emergencyId);
    const emTitle = em ? (em.title || "Untitled Emergency") : "Emergency";
    const emDate = em ? formatDate(em.createdAt || em.timestamp || em.date) : formatDate(r.createdAt || r.timestamp);
    const mapsUrl = r.lat != null && r.lng != null ? `https://www.google.com/maps?q=${r.lat},${r.lng}` : null;
    const media = r.mediaUrl
      ? r.mediaType?.startsWith("video/")
        ? `<video src="${r.mediaUrl}" controls class="mt-2 rounded max-h-36 bg-black w-full"></video>`
        : `<img src="${r.mediaUrl}" class="mt-2 rounded max-h-36 border object-cover" />`
      : "";
    return `
      <div class="p-3 border-b text-sm">
        <div class="flex flex-col sm:flex-row sm:justify-between gap-2">
          <div class="min-w-0">
            <p class="text-[11px] font-semibold text-blue-700 bg-blue-50 border border-blue-100 px-2 py-0.5 rounded inline-block mb-1">
              🚨 ${emTitle} • ${emDate}
            </p>
            <p class="font-semibold break-words">${r.name} <span class="text-slate-500 font-normal">(${r.org})</span></p>
            <p class="text-xs text-slate-600 break-words">${r.region || r.dzongkhag} ${r.lat ? `• ${r.lat}, ${r.lng} (${r.locSource})` : ""}</p>
            <p class="text-xs mt-1 break-words">${r.note || "No description"}</p>
            ${mapsUrl ? `<a href="${mapsUrl}" target="_blank" class="text-xs text-blue-600 font-medium hover:underline mt-1 inline-block">📍 View on Google Maps</a>` : ""}
          </div>
          <span class="h-fit w-fit px-2 py-0.5 rounded text-xs font-medium shrink-0 ${r.status === "NEED_HELP" ? "bg-red-100 text-red-700" : "bg-emerald-100 text-emerald-700"}">${r.status === "NEED_HELP" ? "Need Help" : "Safe"}</span>
        </div>
        ${media}
      </div>`;
  }).join("") || `<p class="p-4 text-xs text-slate-400">No reports yet.</p>`;

  $("adminEmergencyList").innerHTML = allEmergencies.map((em) => {
    const count = scopedReports.filter((r) => r.emergencyId === em.id).length;
    const createdText = formatDate(em.createdAt || em.timestamp || em.date);
    return `
    <div class="p-3 flex flex-col sm:flex-row sm:justify-between sm:items-start gap-2 text-sm border-b">
      <div class="min-w-0">
        <div class="flex flex-wrap items-center gap-1.5">
          <p class="font-semibold text-slate-900 break-words">${em.title || "Untitled Emergency"}</p>
          <span class="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">${em.severity || "INFO"}</span>
        </div>
        <p class="text-xs text-slate-600 mt-0.5 break-words">${em.message || ""}</p>
        <p class="text-[11px] text-slate-500 mt-1">📅 Created: ${createdText} • ${count} report${count === 1 ? "" : "s"}</p>
      </div>
      <div class="flex flex-wrap gap-2 text-xs shrink-0 items-center">
        <button data-view-em="${em.id}" class="bg-slate-900 hover:bg-slate-700 text-white px-2.5 py-1.5 rounded-md font-medium">View Details & Map</button>
        ${isSuper ? `
        <button data-edit-em="${em.id}" class="text-blue-600 hover:underline">Edit</button>
        <button data-del-em="${em.id}" class="text-red-600 hover:underline">Delete</button>` : ""}
      </div>
    </div>`;
  }).join("") || `<p class="p-4 text-xs text-slate-400">No emergencies created yet.</p>`;

  $("adminEmergencyList").querySelectorAll("[data-view-em]").forEach((b) => {
    b.addEventListener("click", () => {
      _selectedEmergencyId = b.dataset.viewEm;
      _syncValidReports();
      renderAdminDashboard();
    });
  });
  $("adminEmergencyList").querySelectorAll("[data-view-em]").forEach((b) =>
    b.onclick = () => openEmergencyDetails(b.dataset.viewEm)
  );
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
    renderUserDirectoryFilters();
    const filteredUsers = allUsers.filter((u) => {
      const q = userDirSearchTerm;
      const matchSearch = !q ||
        (u.name || "").toLowerCase().includes(q) ||
        (u.email || "").toLowerCase().includes(q) ||
        (u.phone || "").toLowerCase().includes(q) ||
        (u.org || "").toLowerCase().includes(q) ||
        (u.region || "").toLowerCase().includes(q);
      const matchOrg = userDirOrgValue === "ALL" || (u.org || "").trim() === userDirOrgValue;
      const matchReg = userDirRegionValue === "ALL" || (u.region || "").trim() === userDirRegionValue;
      const matchRole = userDirRoleValue === "ALL" || (u.role || "USER") === userDirRoleValue;
      return matchSearch && matchOrg && matchReg && matchRole;
    });
    if ($("userDirCount")) {
      $("userDirCount").textContent = `Showing ${filteredUsers.length} of ${allUsers.length}`;
    }
    $("usersTableBody").innerHTML = filteredUsers.map((u, idx) => `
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
  if (activeDetailEmergencyId) renderEmergencyDetailsModal();
}

loadMap($("bhutanMapContainer"), (dz) => { activeDzongkhag = activeDzongkhag === dz ? null : dz; renderAdminDashboard(); });
window.__dsDeleteUser = deleteUser;
window.__dsUpdateUser = updateUser;
watchUsers((u) => { allUsers = u; renderAdminDashboard(); });
let _rawReports = [];
let _selectedEmergencyId = null;
function _syncValidReports() {
  const validIds = new Set(allEmergencies.map((e) => e.id));
  if (!_selectedEmergencyId || !validIds.has(_selectedEmergencyId)) {
    _selectedEmergencyId = allEmergencies[0]?.id || null;
  }
  allReports = _selectedEmergencyId
    ? _rawReports.filter((rep) => rep.emergencyId === _selectedEmergencyId)
    : [];
}
watchEmergencies((em) => {
  allEmergencies = em;
  _syncValidReports();
  renderAdminDashboard();
});
watchReports((r) => {
  _rawReports = r;
  _syncValidReports();
  renderAdminDashboard();
});

document.querySelectorAll("#reportStatusFilter button[data-status-filter]").forEach((btn) => {
  btn.addEventListener("click", () => {
    activeStatusFilter = btn.dataset.statusFilter;
    renderAdminDashboard();
  });
});


let userDirSearchTerm = "";
let userDirOrgValue = "ALL";
let userDirRegionValue = "ALL";
let userDirRoleValue = "ALL";

function renderUserDirectoryFilters() {
  const orgSelect = $("userDirOrgFilter");
  const regSelect = $("userDirRegionFilter");
  if (orgSelect) {
    const orgs = [...new Set(allUsers.map((u) => (u.org || "").trim()).filter(Boolean))].sort();
    const prev = userDirOrgValue;
    orgSelect.innerHTML = `<option value="ALL">All Organizations</option>` +
      orgs.map((o) => `<option value="${o.replace(/"/g, "&quot;")}">${o}</option>`).join("");
    orgSelect.value = orgs.includes(prev) ? prev : "ALL";
    userDirOrgValue = orgSelect.value;
  }
  if (regSelect) {
    const regs = [...new Set(allUsers.map((u) => (u.region || "").trim()).filter(Boolean))].sort();
    const prev = userDirRegionValue;
    regSelect.innerHTML = `<option value="ALL">All Regions</option>` +
      regs.map((r) => `<option value="${r.replace(/"/g, "&quot;")}">${r}</option>`).join("");
    regSelect.value = regs.includes(prev) ? prev : "ALL";
    userDirRegionValue = regSelect.value;
  }
}

$("userDirSearch")?.addEventListener("input", (e) => {
  userDirSearchTerm = e.target.value.trim().toLowerCase();
  renderAdminDashboard();
});
$("userDirOrgFilter")?.addEventListener("change", (e) => {
  userDirOrgValue = e.target.value;
  renderAdminDashboard();
});
$("userDirRegionFilter")?.addEventListener("change", (e) => {
  userDirRegionValue = e.target.value;
  renderAdminDashboard();
});
$("userDirRoleFilter")?.addEventListener("change", (e) => {
  userDirRoleValue = e.target.value;
  renderAdminDashboard();
});
$("userDirClearBtn")?.addEventListener("click", () => {
  userDirSearchTerm = "";
  userDirOrgValue = "ALL";
  userDirRegionValue = "ALL";
  userDirRoleValue = "ALL";
  if ($("userDirSearch")) $("userDirSearch").value = "";
  if ($("userDirOrgFilter")) $("userDirOrgFilter").value = "ALL";
  if ($("userDirRegionFilter")) $("userDirRegionFilter").value = "ALL";
  if ($("userDirRoleFilter")) $("userDirRoleFilter").value = "ALL";
  renderAdminDashboard();
});

(function setupAdminSectionNav() {
  [
    ["sec-org-summary", "orgCardsGrid"],
    ["sec-create-emergency", "emergencyForm"],
    ["sec-recent-emergencies", "adminEmergencyList"],
    ["sec-user-management", "addUserForm"],
    ["sec-users-directory", "usersTableBody"],
  ].forEach(([secId, childId]) => {
    if (!document.getElementById(secId)) {
      const card = document.getElementById(childId)?.closest(".bg-white") || document.getElementById(childId)?.parentElement;
      if (card) { card.id = secId; card.classList.add("scroll-mt-20"); }
    }
  });
  document.querySelectorAll("#adminSectionNav a.admin-nav-link").forEach((link) => {
    link.addEventListener("click", (e) => {
      const target = document.getElementById(link.getAttribute("href").slice(1));
      if (target) { e.preventDefault(); target.scrollIntoView({ behavior: "smooth", block: "start" }); }
    });
  });
})();
