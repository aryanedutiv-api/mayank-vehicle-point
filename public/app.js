// Mayank Vehicle Point — frontend (vanilla JS, no build step)
// Browsing is open. Full vehicle details require customer login.
// No prices are shown anywhere, by design.

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const state = {
  settings: { business_name: "Mayank Vehicle Point", whatsapp: "917880525654" },
  type: "",
  customer: null, // { id, name, mobile }
  pendingVehicleId: null,
  adminVehicles: [],
};

const customerToken = () => localStorage.getItem("mvp_customer_token") || "";
const adminToken = () => localStorage.getItem("mvp_admin_token") || "";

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
          ? `<img src="${esc(v.photo)}" alt="${esc(title)}" loading="lazy" />`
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

// ---------- vehicle details (login-gated) ----------
async function openVehicle(id) {
  if (!customerToken()) {
    state.pendingVehicleId = id;
    openAuthModal();
    return;
  }
  try {
    const { vehicle } = await api(`/api/vehicles/${id}`, { token: customerToken() });
    showDetails(vehicle);
  } catch (err) {
    if (err.code === "LOGIN_REQUIRED") {
      localStorage.removeItem("mvp_customer_token");
      state.customer = null;
      renderCustomerButton();
      state.pendingVehicleId = id;
      openAuthModal();
    } else {
      toast(err.message);
    }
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
        ? photos.map((src) => `<img src="${esc(src)}" alt="${esc(title)}" loading="lazy" />`).join("")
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

// ---------- customer auth ----------
function renderCustomerButton() {
  const btn = $("#customerAuthBtn");
  btn.textContent = state.customer ? `Hi, ${state.customer.name.split(" ")[0]} (Logout)` : "Customer Login";
}

async function refreshCustomer() {
  if (!customerToken()) { state.customer = null; renderCustomerButton(); return; }
  try {
    const me = await api("/api/auth/me", { token: customerToken() });
    state.customer = me.customer;
  } catch {
    localStorage.removeItem("mvp_customer_token");
    state.customer = null;
  }
  renderCustomerButton();
}

function openAuthModal() {
  setMsg($("#authMsg"), "");
  $("#authModal").hidden = false;
}
function closeAuthModal() { $("#authModal").hidden = true; }
$$("[data-close-auth]").forEach((b) => b.addEventListener("click", closeAuthModal));
$("#authModal").addEventListener("click", (e) => {
  if (e.target === e.currentTarget) closeAuthModal();
});

$("#authTabs").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-auth-tab]");
  if (!btn) return;
  $$("#authTabs button").forEach((b) => b.classList.toggle("active", b === btn));
  const register = btn.dataset.authTab === "register";
  $("#loginForm").hidden = register;
  $("#registerForm").hidden = !register;
  $("#authTitle").textContent = register ? "New Customer Registration" : "Customer Login";
});

$("#customerAuthBtn").addEventListener("click", async () => {
  if (state.customer) {
    try { await api("/api/auth/logout", { method: "POST", token: customerToken() }); } catch { /* ignore */ }
    localStorage.removeItem("mvp_customer_token");
    state.customer = null;
    renderCustomerButton();
    toast("Logout ho gaya.");
  } else {
    openAuthModal();
  }
});

async function afterCustomerAuth(data) {
  localStorage.setItem("mvp_customer_token", data.token);
  state.customer = data.customer;
  renderCustomerButton();
  closeAuthModal();
  toast(`Welcome, ${data.customer.name}!`);
  if (state.pendingVehicleId) {
    const id = state.pendingVehicleId;
    state.pendingVehicleId = null;
    openVehicle(id);
  }
}

$("#loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    const data = await api("/api/auth/login", { method: "POST", body: formData(e.currentTarget) });
    afterCustomerAuth(data);
  } catch (err) { setMsg($("#authMsg"), err.message, "error"); }
});

$("#registerForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    const data = await api("/api/auth/register", { method: "POST", body: formData(e.currentTarget) });
    afterCustomerAuth(data);
  } catch (err) { setMsg($("#authMsg"), err.message, "error"); }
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

// ---------- admin ----------
$("#adminBtn").addEventListener("click", () => {
  const section = $("#admin");
  section.hidden = !section.hidden;
  if (!section.hidden) {
    section.scrollIntoView({ behavior: "smooth" });
    if (adminToken()) showAdminPanel();
  }
});

async function showAdminPanel() {
  try {
    await api("/api/admin/settings", { token: adminToken() });
  } catch {
    localStorage.removeItem("mvp_admin_token");
    $("#adminPanel").hidden = true;
    $("#adminLoginForm").hidden = false;
    return;
  }
  $("#adminLoginForm").hidden = true;
  $("#adminPanel").hidden = false;
  loadAdminVehicles();
  loadAdminRequests();
  loadAdminCustomers();
  loadAdminSettings();
}

$("#adminLoginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    const data = await api("/api/admin/login", { method: "POST", body: formData(e.currentTarget) });
    localStorage.setItem("mvp_admin_token", data.token);
    e.currentTarget.reset();
    setMsg($("#adminLoginMsg"), "");
    showAdminPanel();
  } catch (err) { setMsg($("#adminLoginMsg"), err.message, "error"); }
});

$("#adminLogoutBtn").addEventListener("click", async () => {
  try { await api("/api/auth/logout", { method: "POST", token: adminToken() }); } catch { /* ignore */ }
  localStorage.removeItem("mvp_admin_token");
  $("#adminPanel").hidden = true;
  $("#adminLoginForm").hidden = false;
});

$("#adminTabs").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-tab]");
  if (!btn) return;
  $$("#adminTabs button").forEach((b) => b.classList.toggle("active", b === btn));
  $$("[data-admin-pane]").forEach((pane) => { pane.hidden = pane.dataset.adminPane !== btn.dataset.tab; });
});

function adminMsg(message, kind = "success") { setMsg($("#adminMsg"), message, kind); }

async function loadAdminVehicles() {
  try {
    const { vehicles } = await api("/api/admin/vehicles", { token: adminToken() });
    state.adminVehicles = vehicles;
    $("#adminVehicleList").innerHTML = vehicles.length
      ? vehicles.map((v) => `
        <div class="admin-row">
          <div>
            <h4>${esc(v.brand)} ${esc(v.model)} ${esc(v.variant)}
              <span class="badge badge-${esc(v.type)}">${esc(v.type)}</span>
              <span class="badge badge-${esc(v.status)}">${esc(v.status)}</span></h4>
            <p>${esc(v.year)} • ${esc(v.fuel)} • ${Number(v.km_driven || 0).toLocaleString("en-IN")} km • ${esc(v.registration)}</p>
          </div>
          <div class="admin-actions">
            <button type="button" class="btn btn-outline btn-small" data-edit="${v.id}">Edit</button>
            ${v.status !== "sold"
              ? `<button type="button" class="btn btn-outline btn-small" data-sold="${v.id}">Mark Sold</button>`
              : `<button type="button" class="btn btn-outline btn-small" data-available="${v.id}">Mark Available</button>`}
            <button type="button" class="btn btn-danger btn-small" data-delete="${v.id}">Delete</button>
          </div>
        </div>`).join("")
      : '<p class="empty">Abhi koi vehicle add nahi hai. "Add Vehicle" tab se pehli gaadi add karein.</p>';

    $$("[data-edit]").forEach((b) => b.addEventListener("click", () => editVehicle(Number(b.dataset.edit))));
    $$("[data-delete]").forEach((b) => b.addEventListener("click", () => deleteVehicle(Number(b.dataset.delete))));
    $$("[data-sold]").forEach((b) => b.addEventListener("click", () => setVehicleStatus(Number(b.dataset.sold), "sold")));
    $$("[data-available]").forEach((b) => b.addEventListener("click", () => setVehicleStatus(Number(b.dataset.available), "available")));
  } catch (err) { adminMsg(err.message, "error"); }
}

function editVehicle(id) {
  const v = state.adminVehicles.find((item) => item.id === id);
  if (!v) return;
  const form = $("#vehicleForm");
  for (const [key, value] of Object.entries(v)) {
    const field = form.elements.namedItem(key);
    if (!field) continue;
    field.value = key === "photo_urls" ? (value || []).join("\n") : (value ?? "");
  }
  $("#vehicleSubmitBtn").textContent = "Save Changes";
  $("#vehicleCancelEditBtn").hidden = false;
  $('[data-tab="add"]').click();
  form.scrollIntoView({ behavior: "smooth" });
}

function resetVehicleForm() {
  const form = $("#vehicleForm");
  form.reset();
  form.elements.namedItem("id").value = "";
  $("#vehicleSubmitBtn").textContent = "Add Vehicle";
  $("#vehicleCancelEditBtn").hidden = true;
}
$("#vehicleCancelEditBtn").addEventListener("click", resetVehicleForm);

async function setVehicleStatus(id, status) {
  const v = state.adminVehicles.find((item) => item.id === id);
  if (!v) return;
  try {
    await api(`/api/admin/vehicles/${id}`, {
      method: "PUT", token: adminToken(),
      body: { ...v, status, photo_urls: v.photo_urls },
    });
    adminMsg(status === "sold" ? "Vehicle sold mark ho gaya." : "Vehicle available mark ho gaya.");
    loadAdminVehicles();
    loadVehicles();
  } catch (err) { adminMsg(err.message, "error"); }
}

async function deleteVehicle(id) {
  if (!confirm("Is vehicle ko permanently delete karein?")) return;
  try {
    await api(`/api/admin/vehicles/${id}`, { method: "DELETE", token: adminToken() });
    adminMsg("Vehicle delete ho gaya.");
    loadAdminVehicles();
    loadVehicles();
  } catch (err) { adminMsg(err.message, "error"); }
}

$("#vehicleForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const body = formData(form);
  const id = body.id;
  delete body.id;
  try {
    if (id) {
      await api(`/api/admin/vehicles/${id}`, { method: "PUT", token: adminToken(), body });
      adminMsg("Vehicle update ho gaya.");
    } else {
      await api("/api/admin/vehicles", { method: "POST", token: adminToken(), body });
      adminMsg("Vehicle add ho gaya aur website par live hai.");
    }
    resetVehicleForm();
    loadAdminVehicles();
    loadVehicles();
    $('[data-tab="vehicles"]').click();
  } catch (err) { adminMsg(err.message, "error"); }
});

async function loadAdminRequests() {
  try {
    const { requests } = await api("/api/admin/sell-requests", { token: adminToken() });
    $("#adminRequestList").innerHTML = requests.length
      ? requests.map((r) => `
        <div class="admin-row">
          <div>
            <h4>${esc(r.name)} — ${esc(r.mobile)}
              <span class="badge badge-${esc(r.type)}">${esc(r.intent)}</span>
              <span class="badge badge-hidden">${esc(r.status)}</span></h4>
            <p>${esc(r.brand)} ${esc(r.model)} ${r.year ? `(${esc(r.year)})` : ""}
               ${r.km_driven ? `• ${Number(r.km_driven).toLocaleString("en-IN")} km` : ""}
               • ${esc(r.created_at)}</p>
            ${r.message ? `<p>${esc(r.message)}</p>` : ""}
          </div>
          <div class="admin-actions">
            <a class="btn btn-whatsapp btn-small" target="_blank" rel="noopener"
               href="https://wa.me/91${esc(r.mobile)}">WhatsApp</a>
            <button type="button" class="btn btn-outline btn-small" data-request-status="${r.id}:contacted">Contacted</button>
            <button type="button" class="btn btn-outline btn-small" data-request-status="${r.id}:closed">Close</button>
          </div>
        </div>`).join("")
      : '<p class="empty">Abhi koi sell/exchange request nahi hai.</p>';
    $$("[data-request-status]").forEach((b) =>
      b.addEventListener("click", async () => {
        const [id, status] = b.dataset.requestStatus.split(":");
        try {
          await api(`/api/admin/sell-requests/${id}`, {
            method: "PATCH", token: adminToken(), body: { status },
          });
          loadAdminRequests();
        } catch (err) { adminMsg(err.message, "error"); }
      })
    );
  } catch (err) { adminMsg(err.message, "error"); }
}

async function loadAdminCustomers() {
  try {
    const { customers } = await api("/api/admin/customers", { token: adminToken() });
    $("#adminCustomerList").innerHTML = customers.length
      ? customers.map((c) => `
        <div class="admin-row">
          <div><h4>${esc(c.name)}</h4><p>${esc(c.mobile)} • Registered ${esc(c.created_at)}</p></div>
          <a class="btn btn-whatsapp btn-small" target="_blank" rel="noopener"
             href="https://wa.me/91${esc(c.mobile)}">WhatsApp</a>
        </div>`).join("")
      : '<p class="empty">Abhi koi customer register nahi hua hai.</p>';
  } catch (err) { adminMsg(err.message, "error"); }
}

async function loadAdminSettings() {
  try {
    const { settings } = await api("/api/admin/settings", { token: adminToken() });
    const form = $("#settingsForm");
    for (const [key, value] of Object.entries(settings)) {
      const field = form.elements.namedItem(key);
      if (field) field.value = value ?? "";
    }
  } catch (err) { adminMsg(err.message, "error"); }
}

$("#settingsForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    const { settings } = await api("/api/admin/settings", {
      method: "PUT", token: adminToken(), body: formData(e.currentTarget),
    });
    state.settings = { ...state.settings, ...settings };
    adminMsg("Settings save ho gayi. Contact Us button ab is WhatsApp number par jayega.");
    loadSettings();
  } catch (err) { adminMsg(err.message, "error"); }
});

// ---------- init ----------
loadSettings();
loadVehicles();
refreshCustomer();
if (adminToken()) {
  // Keep admin section hidden until opened, but validate the token lazily.
}
