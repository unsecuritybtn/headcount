let mapContainer = null;

export async function loadMap(containerEl, onSelectDzongkhag) {
  mapContainer = containerEl;
  const res = await fetch("./assets/bhutan.svg");
  mapContainer.innerHTML = await res.text();

  mapContainer.querySelectorAll("path[data-id]").forEach((path) => {
    path.style.cursor = "pointer";
    path.addEventListener("click", () =>
      onSelectDzongkhag(path.dataset.name || path.dataset.id)
    );
  });
}

export function updateMapColors(reports) {
  if (!mapContainer) return;

  const stats = {};
  for (const r of reports) {
    const key = r.dzongkhag.toLowerCase().replace(/\s+/g, "");
    stats[key] ??= { safe: 0, help: 0 };
    r.status === "NEED_HELP" ? stats[key].help++ : stats[key].safe++;
  }

  mapContainer.querySelectorAll("path[data-id]").forEach((path) => {
    const id = path.dataset.id.toLowerCase().replace(/\s+/g, "");
    const s = stats[id] || { safe: 0, help: 0 };
    path.style.fill = s.help > 0 ? "#ef4444" : s.safe > 0 ? "#10b981" : "#f1f5f9";
    path.style.stroke = "#ffffff";
    path.style.strokeWidth = "1.2";
    path.setAttribute(
      "title",
      `${path.dataset.name}: ${s.safe} Safe • ${s.help} Need Help`
    );
  });
}
