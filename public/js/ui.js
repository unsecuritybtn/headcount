export function renderKPIs(reports) {
  const safe = reports.filter((r) => r.status === "SAFE").length;
  const help = reports.filter((r) => r.status === "NEED_HELP").length;
  document.getElementById("kpiTotal").textContent = reports.length;
  document.getElementById("kpiSafe").textContent = safe;
  document.getElementById("kpiHelp").textContent = help;
}

export function renderReports(reports, containerEl) {
  containerEl.innerHTML = reports
    .map((r) => {
      const hasCoords = r.lat != null && r.lng != null;
      const mapsUrl = hasCoords
        ? `https://www.google.com/maps?q=${r.lat},${r.lng}`
        : null;

      const mediaHTML = r.mediaUrl
        ? r.mediaType?.startsWith("video/")
          ? `<video src="${r.mediaUrl}" controls class="mt-2 rounded-lg max-h-40 w-full bg-black"></video>`
          : `<img src="${r.mediaUrl}" alt="Report attachment" class="mt-2 rounded-lg max-h-40 object-cover border" />`
        : "";

      return `
      <div class="p-3 border-b text-sm">
        <div class="flex justify-between items-start gap-2">
          <div>
            <p class="font-semibold">${r.name} <span class="text-slate-500 font-normal">(${r.org})</span></p>
            <p class="text-xs text-slate-600">
              ${r.dzongkhag}
              ${hasCoords ? `• ${r.lat}, ${r.lng} (${r.locSource})` : "• No coordinates"}
            </p>
            <p class="text-xs text-slate-700 mt-1">${r.note || "No note"}</p>
            ${
              mapsUrl
                ? `<a href="${mapsUrl}" target="_blank" rel="noopener"
                     class="inline-flex items-center gap-1 mt-1.5 text-xs font-medium text-blue-600 hover:underline">
                     📍 View on Google Maps
                   </a>`
                : ""
            }
          </div>
          <span class="shrink-0 px-2 py-0.5 rounded text-xs font-medium ${
            r.status === "NEED_HELP" ? "bg-red-100 text-red-700" : "bg-emerald-100 text-emerald-700"
          }">${r.status === "NEED_HELP" ? "Need Help" : "Safe"}</span>
        </div>
        ${mediaHTML}
      </div>`;
    })
    .join("");
}

export function renderAnnouncementsBanner(announcements, bannerEl) {
  const active = announcements.filter((a) => a.active !== false);
  if (!active.length) { bannerEl.classList.add("hidden"); return; }
  bannerEl.classList.remove("hidden");
  bannerEl.innerHTML = active
    .map(
      (a) => `
      <div class="border-l-4 ${
        a.severity === "CRITICAL" ? "border-red-500 bg-red-50 text-red-900" : "border-amber-500 bg-amber-50 text-amber-900"
      } p-3 rounded-r-lg text-sm">
        <p class="font-bold">${a.title} <span class="text-xs font-normal opacity-75">• ${a.severity}</span></p>
        <p class="text-xs mt-0.5">${a.message}</p>
      </div>`
    )
    .join("");
}

export function renderAdminAnnouncements(announcements, containerEl, { onEdit, onDelete }) {
  containerEl.innerHTML = announcements
    .map(
      (a) => `
      <div class="p-3 border-b flex justify-between items-start gap-2 text-sm">
        <div>
          <p class="font-semibold">${a.title} <span class="text-xs px-1.5 py-0.5 rounded bg-slate-100">${a.severity}</span></p>
          <p class="text-xs text-slate-600 mt-0.5">${a.message}</p>
        </div>
        <div class="flex gap-2 shrink-0 text-xs">
          <button data-edit="${a.id}" class="text-blue-600 hover:underline">Edit</button>
          <button data-del="${a.id}" class="text-red-600 hover:underline">Delete</button>
        </div>
      </div>`
    )
    .join("");

  containerEl.querySelectorAll("[data-edit]").forEach((btn) =>
    btn.addEventListener("click", () => onEdit(announcements.find((x) => x.id === btn.dataset.edit)))
  );
  containerEl.querySelectorAll("[data-del]").forEach((btn) =>
    btn.addEventListener("click", () => onDelete(btn.dataset.del))
  );
}
