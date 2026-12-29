// Mayank Vehicle Point — frontend (vanilla JS, no build step)
// Browsing and full vehicle details are open — no customer login.
// No prices are shown anywhere, by design.

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const state = {
  settings: { business_name: "Mayank Vehicle Point", whatsapp: "917880525654" },
  type: "",
};

const isVideo = (src) => /^data:video\//i.test(src) || /\.(mp4|webm)(\?|$)/i.test(src);

function esc(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

let toastTimer;
function toast(message) {
  const el = $("#toast");
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 3600);
}

async function api(path, { method = "GET", body, token } = {}) {
  const res = await fetch(path, {
    method,
    headers: {
      ...(body ? { "content-type": "application/json" } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = {};
  try { data = await res.json(); } catch { /* non-JSON */ }
  if (!res.ok || data.ok === false) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.code = data.code;
    err.status = res.status;
    throw err;
  }
  return data;
}

function formData(form) {
  return Object.fromEntries(new FormData(form).entries());
}

function setMsg(el, message, kind = "") {
  el.textContent = message || "";
  el.className = `form-msg ${kind}`.trim();
}

// ---------- WhatsApp contact ----------
function whatsappUrl(message) {
  const digits = String(state.settings.whatsapp || "").replace(/\D/g, "");
  if (!digits) return "";
  const number = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}

function contactUs(message) {
  const url = whatsappUrl(
    message || `Namaste ${state.settings.business_name}, mujhe cars/bikes ke baare mein jaankari chahiye.`
  );
  if (!url) {
    toast("WhatsApp number abhi set nahi hai. Kripya Sell / Exchange form bharein, hum call karenge.");
    document.querySelector("#sell")?.scrollIntoView({ behavior: "smooth" });
    return;
  }
  window.open(url, "_blank", "noopener");
}

$$("[data-contact]").forEach((btn) => btn.addEventListener("click", () => contactUs()));

// ---------- settings ----------
async function loadSettings() {
  try {
    const { settings } = await api("/api/settings");
    state.settings = { ...state.settings, ...settings };
  } catch { /* keep defaults */ }
  $("#footerName").textContent = state.settings.business_name || "Mayank Vehicle Point";
  const meta = [state.settings.address, state.settings.hours,
    state.settings.phone ? `Phone: ${state.settings.phone}` : ""].filter(Boolean);
  $("#footerMeta").textContent = meta.join("  •  ");
}

// ---------- vehicle listing ----------
function vehicleCard(v) {
  const title = `${v.brand} ${v.model}${v.variant ? " " + v.variant : ""}`;
  const meta = [v.year, v.fuel, v.km_driven ? `${Number(v.km_driven).toLocaleString("en-IN")} km` : "", v.color]
    .filter(Boolean).join(" • ");
  return `
    <button type="button" class="vehicle-card" data-vehicle-id="${v.id}">
      <span class="vehicle-photo">
        ${v.photo
          ? (isVideo(v.photo)
            ? `<video src="${esc(v.photo)}" muted preload="metadata" playsinline></video>`
            : `<img src="${esc(v.photo)}" alt="${esc(title)}" loading="lazy" />`)
          : `<span class="no-photo">MAYANK VEHICLE POINT</span>`}
      </span>
      <span class="vehicle-body">
        <span class="badge badge-${esc(v.type)}">${esc(v.type)}</span>
        <h3>${esc(title)}</h3>
        <p class="vehicle-meta">${esc(meta)}</p>
        <span class="vehicle-cta">View full details →</span>
      </span>
    </button>`;
}

async function loadVehicles() {
  const params = new URLSearchParams();
  if (state.type) params.set("type", state.type);
  const q = $("#searchInput").value.trim();
  if (q) params.set("q", q);
  const fuel = $("#fuelSelect").value;
  if (fuel) params.set("fuel", fuel);
  const grid = $("#vehicleGrid");
  try {
    const { vehicles } = await api(`/api/vehicles?${params}`);
    grid.innerHTML = vehicles.map(vehicleCard).join("");
    $("#vehicleEmpty").hidden = vehicles.length > 0;
    $$("[data-vehicle-id]", grid).forEach((card) =>
      card.addEventListener("click", () => openVehicle(Number(card.dataset.vehicleId)))
    );
  } catch (err) {
    grid.innerHTML = "";
    $("#vehicleEmpty").hidden = false;
    $("#vehicleEmpty").textContent = `Vehicles load nahi ho paye: ${err.message}`;
  }
}

$("#typeTabs").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-type]");
  if (!btn) return;
  state.type = btn.dataset.type;
  $$("#typeTabs button").forEach((b) => b.classList.toggle("active", b === btn));
  loadVehicles();
});
$$("[data-filter-link]").forEach((link) =>
  link.addEventListener("click", () => {
    const type = link.dataset.filterLink;
    state.type = type;
    $$("#typeTabs button").forEach((b) => b.classList.toggle("active", b.dataset.type === type));
    loadVehicles();
  })
);
let searchTimer;
$("#searchInput").addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(loadVehicles, 300);
});
$("#fuelSelect").addEventListener("change", loadVehicles);

// ---------- vehicle details (open, no login) ----------
async function openVehicle(id) {
  try {
    const { vehicle } = await api(`/api/vehicles/${id}`);
    showDetails(vehicle);
  } catch (err) {
    toast(err.message);
  }
}

function spec(label, value) {
  if (value === "" || value === null || value === undefined) return "";
  return `<div class="spec"><small>${esc(label)}</small><strong>${esc(value)}</strong></div>`;
}

function showDetails(v) {
  const title = `${v.brand} ${v.model}${v.variant ? " " + v.variant : ""}`;
  const photos = Array.isArray(v.photo_urls) ? v.photo_urls : [];
  const ownerLabel = v.owner_count ? `${v.owner_count}${v.owner_count === 1 ? "st" : v.owner_count === 2 ? "nd" : v.owner_count === 3 ? "rd" : "th"} owner` : "";
  $("#detailsBody").innerHTML = `
    <span class="badge badge-${esc(v.type)}">${esc(v.type)}</span>
    ${v.status === "sold" ? '<span class="badge badge-sold">Sold</span>' : ""}
    <h3 id="detailsTitle">${esc(title)}</h3>
    <p class="modal-sub">${esc(v.year)} model • ${esc(state.settings.business_name)}</p>
    <div class="details-gallery">
      ${photos.length
        ? photos.map((src) => isVideo(src) ? `<video src="${esc(src)}" controls preload="metadata" playsinline></video>` : `<img src="${esc(src)}" alt="${esc(title)}" loading="lazy" />`).join("")
        : ""}
    </div>
    <div class="spec-grid">
      ${spec("Year", v.year)}
      ${spec("Fuel", v.fuel)}
      ${spec("Transmission", v.transmission)}
      ${spec("KM Driven", v.km_driven ? `${Number(v.km_driven).toLocaleString("en-IN")} km` : "0 km")}
      ${spec("Owner", ownerLabel)}
      ${spec("Color", v.color)}
      ${spec("Registration", v.registration)}
      ${spec("Insurance", v.insurance)}
    </div>
    ${v.features ? `<p><strong>Features:</strong> ${esc(v.features)}</p>` : ""}
    ${v.description ? `<p>${esc(v.description)}</p>` : ""}
    <div class="details-actions">
      <button type="button" class="btn btn-whatsapp" id="detailsContactBtn">Contact Us on WhatsApp</button>
      <button type="button" class="btn btn-outline" data-close-details>Close</button>
    </div>`;
  $("#detailsContactBtn").addEventListener("click", () =>
    contactUs(
      `Namaste ${state.settings.business_name}, mujhe is ${v.type} mein interest hai: ` +
      `${title} (${v.year})${v.registration ? ", Reg: " + v.registration : ""}. Kripya details batayein.`
    )
  );
  $$("[data-close-details]", $("#detailsBody")).forEach((b) =>
    b.addEventListener("click", () => { $("#detailsModal").hidden = true; })
  );
  $("#detailsModal").hidden = false;
}
$$("[data-close-details]").forEach((b) =>
  b.addEventListener("click", () => { $("#detailsModal").hidden = true; })
);
$("#detailsModal").addEventListener("click", (e) => {
  if (e.target === e.currentTarget) e.currentTarget.hidden = true;
});

// ---------- sell / exchange form ----------
$("#sellForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  try {
    await api("/api/sell-requests", { method: "POST", body: formData(form) });
    form.reset();
    setMsg($("#sellMsg"), "Request mil gayi! Hum jald hi aapko call karenge.", "success");
  } catch (err) {
    setMsg($("#sellMsg"), err.message, "error");
  }
});

// ---------- init ----------
loadSettings();
loadVehicles();
