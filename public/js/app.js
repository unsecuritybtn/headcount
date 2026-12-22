import { submitReport, watchReports } from "./firebase.js";
import { loadMap, updateMapColors } from "./map.js";
import { renderKPIs, renderReports } from "./ui.js";

let allReports = [];
let activeDzongkhag = null;

const mapEl = document.getElementById("bhutanMapContainer");
const listEl = document.getElementById("reportList");

const refresh = () => {
  const filtered = activeDzongkhag
    ? allReports.filter((r) => r.dzongkhag === activeDzongkhag)
    : allReports;
  renderKPIs(allReports);
  renderReports(filtered, listEl);
  updateMapColors(allReports);
};

loadMap(mapEl, (dz) => {
  activeDzongkhag = activeDzongkhag === dz ? null : dz;
  refresh();
});

watchReports((reports) => {
  allReports = reports;
  refresh();
});

document.getElementById("checkInForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  await submitReport({
    name: fd.get("name"),
    org: fd.get("org"),
    dzongkhag: fd.get("dzongkhag"),
    status: fd.get("status"),
    note: fd.get("note"),
  });
  e.target.reset();
});
