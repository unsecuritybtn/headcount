export function renderKPIs(reports) {
  const safe = reports.filter((r) => r.status === "SAFE").length;
  const help = reports.filter((r) => r.status === "NEED_HELP").length;
  document.getElementById("kpiTotal").textContent = reports.length;
  document.getElementById("kpiSafe").textContent = safe;
  document.getElementById("kpiHelp").textContent = help;
}

export function renderReports(reports, containerEl) {
  containerEl.innerHTML = reports
    .map(
      (r) => `
      <div class="p-3 border-b flex justify-between items-center text-sm">
        <div>
          <p class="font-semibold">${r.name} <span class="text-slate-500">(${r.org})</span></p>
          <p class="text-xs text-slate-600">${r.dzongkhag} — ${r.note || "No note"}</p>
        </div>
        <span class="px-2 py-0.5 rounded text-xs font-medium ${
          r.status === "NEED_HELP"
            ? "bg-red-100 text-red-700"
            : "bg-emerald-100 text-emerald-700"
        }">${r.status === "NEED_HELP" ? "Need Help" : "Safe"}</span>
      </div>`
    )
    .join("");
}
