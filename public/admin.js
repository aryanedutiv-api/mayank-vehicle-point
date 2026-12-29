// Mayank Vehicle Point — admin page (/admin). Owner only, password-protected.

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const state = { settings: {}, adminVehicles: [], adminRequests: [], adminCustomers: [], adminLeads: [], uploadedPhotos: [] };
const adminToken = () => localStorage.getItem("mvp_admin_token") || "";

function esc(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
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

// ---------- admin panel ----------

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
  const form = e.currentTarget;
  try {
    const data = await api("/api/admin/login", { method: "POST", body: formData(form) });
    localStorage.setItem("mvp_admin_token", data.token);
    form.reset();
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
          <div class="admin-row-main">
            ${(v.photo_urls && v.photo_urls[0]) ? `<img class="admin-thumb" src="${esc(v.photo_urls[0])}" alt="" loading="lazy" />` : ""}
            <div>
            <h4>${esc(v.brand)} ${esc(v.model)} ${esc(v.variant)}
              <span class="badge badge-${esc(v.type)}">${esc(v.type)}</span>
              <span class="badge badge-${esc(v.status)}">${esc(v.status)}</span></h4>
            <p>${esc(v.year)} • ${esc(v.fuel)}${v.transmission ? " • " + esc(v.transmission) : ""} • ${Number(v.km_driven || 0).toLocaleString("en-IN")} km${v.color ? " • " + esc(v.color) : ""}${v.owner_count ? " • Owner " + esc(v.owner_count) : ""}</p>
            <p>${esc(v.registration)}${v.insurance ? " • Insurance: " + esc(v.insurance) : ""}</p>
            ${v.features ? `<p>${esc(v.features)}</p>` : ""}
            </div>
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
    if (key === "photo_urls") continue;
    field.value = value ?? "";
  }
  state.uploadedPhotos = [...(v.photo_urls || [])];
  renderPhotoPreview();
  $("#vehicleSubmitBtn").textContent = "Save Changes";
  $("#vehicleCancelEditBtn").hidden = false;
  $('[data-tab="add"]').click();
  form.scrollIntoView({ behavior: "smooth" });
}

function resetVehicleForm() {
  const form = $("#vehicleForm");
  form.reset();
  form.elements.namedItem("id").value = "";
  state.uploadedPhotos = [];
  renderPhotoPreview();
  $("#vehicleSubmitBtn").textContent = "➕ Add Car / Bike";
  $("#vehicleCancelEditBtn").hidden = true;
}
$("#vehicleCancelEditBtn").addEventListener("click", resetVehicleForm);
function openAddForm(type) {
  resetVehicleForm();
  $("#vehicleForm").elements.namedItem("type").value = type;
  $('[data-tab="add"]').click();
  $("#vehicleForm").scrollIntoView({ behavior: "smooth" });
}
$("#addCarBtn").addEventListener("click", () => openAddForm("car"));
$("#addBikeBtn").addEventListener("click", () => openAddForm("bike"));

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
  } catch (err) { adminMsg(err.message, "error"); }
}

async function deleteVehicle(id) {
  if (!confirm("Is vehicle ko permanently delete karein?")) return;
  try {
    await api(`/api/admin/vehicles/${id}`, { method: "DELETE", token: adminToken() });
    adminMsg("Vehicle delete ho gaya.");
    loadAdminVehicles();
  } catch (err) { adminMsg(err.message, "error"); }
}

$("#vehicleForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const body = formData(form);
  const id = body.id;
  delete body.id;
  body.photo_urls = [...state.uploadedPhotos];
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
    $('[data-tab="vehicles"]').click();
  } catch (err) { adminMsg(err.message, "error"); }
});

async function loadAdminRequests() {
  try {
    const { requests } = await api("/api/admin/sell-requests", { token: adminToken() });
    state.adminRequests = requests;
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
  } catch (err) { adminMsg(err.message, "error"); }
});



// ---------- customers ----------
async function loadAdminCustomers() {
  try {
    const { customers, leads } = await api("/api/admin/customers", { token: adminToken() });
    state.adminCustomers = customers;
    state.adminLeads = leads;
    const rows = [
      ...leads.map((r) => ({ name: r.name, mobile: r.mobile, detail: `${r.intent === "exchange" ? "Exchange" : "Sell"}: ${r.brand || ""} ${r.model || ""} ${r.year || ""}`.trim(), status: r.status, date: r.created_at })),
      ...customers.map((c) => ({ name: c.name, mobile: c.mobile, detail: "Registered customer", status: "", date: c.created_at })),
    ];
    $("#adminCustomerList").innerHTML = rows.length
      ? rows.map((r) => `
        <div class="admin-row">
          <div>
            <h4>${esc(r.name)} — ${esc(r.mobile)}</h4>
            <p>${esc(r.detail)}${r.status ? " • " + esc(r.status) : ""} • ${esc(r.date)}</p>
          </div>
          <div class="admin-actions">
            <a class="btn btn-whatsapp btn-small" target="_blank" rel="noopener" href="https://wa.me/91${esc(r.mobile)}">WhatsApp</a>
            <a class="btn btn-outline btn-small" href="tel:+91${esc(r.mobile)}">Call</a>
          </div>
        </div>`).join("")
      : '<p class="empty">Abhi koi customer data nahi hai. Sell/Exchange form se jo request aayegi, wo yahan dikhegi.</p>';
  } catch (err) { adminMsg(err.message, "error"); }
}

// ---------- Excel (CSV) export ----------
function downloadCsv(filename, headers, rows) {
  const cell = (v) => `"${String(v ?? "").replaceAll('"', '""')}"`;
  const csv = "\ufeff" + [headers, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}
$("#exportVehiclesBtn").addEventListener("click", () => {
  downloadCsv("mayank-vehicles.csv",
    ["ID", "Type", "Brand", "Model", "Variant", "Year", "Fuel", "Transmission", "KM Driven", "Owner", "Color", "Registration", "Insurance", "Status", "Features", "Description"],
    state.adminVehicles.map((v) => [v.id, v.type, v.brand, v.model, v.variant, v.year, v.fuel, v.transmission, v.km_driven, v.owner_count, v.color, v.registration, v.insurance, v.status, v.features, v.description]));
});
$("#exportRequestsBtn").addEventListener("click", () => {
  downloadCsv("mayank-sell-requests.csv",
    ["ID", "Name", "Mobile", "Intent", "Type", "Brand", "Model", "Year", "KM Driven", "Message", "Status", "Date"],
    state.adminRequests.map((r) => [r.id, r.name, r.mobile, r.intent, r.type, r.brand, r.model, r.year, r.km_driven, r.message, r.status, r.created_at]));
});
$("#exportCustomersBtn").addEventListener("click", () => {
  downloadCsv("mayank-customers.csv",
    ["Name", "Mobile", "Detail", "Status", "Date"],
    [
      ...state.adminLeads.map((r) => [r.name, r.mobile, `${r.intent}: ${r.brand || ""} ${r.model || ""} ${r.year || ""}`.trim(), r.status, r.created_at]),
      ...state.adminCustomers.map((c) => [c.name, c.mobile, "Registered customer", "", c.created_at]),
    ]);
});

// ---------- photo/video upload (resize + compress in browser) ----------
const isVideo = (src) => /^data:video\//i.test(src) || /\.(mp4|webm)(\?|$)/i.test(src);
function renderPhotoPreview() {
  $("#photoPreview").innerHTML = state.uploadedPhotos
    .map((src, i) => `<span>${isVideo(src) ? `<video src="${src}" muted preload="metadata"></video>` : `<img src="${src}" alt="" />`}<button type="button" class="btn btn-danger btn-small" data-remove-photo="${i}">✕</button></span>`)
    .join("");
  $$("[data-remove-photo]").forEach((b) => b.addEventListener("click", () => {
    state.uploadedPhotos.splice(Number(b.dataset.removePhoto), 1);
    renderPhotoPreview();
  }));
}
function fileToResizedDataUrl(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 1200 / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(img.src);
      resolve(canvas.toDataURL("image/jpeg", 0.82));
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}
function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}
$("#photoUpload").addEventListener("change", async (e) => {
  for (const file of [...e.target.files].slice(0, 8)) {
    try {
      if (file.type.startsWith("video/")) {
        if (file.size > 8 * 1024 * 1024) {
          adminMsg(`"${file.name}" 8 MB se bada hai — chhota video (15-20 second) upload karein.`, "error");
          continue;
        }
        state.uploadedPhotos.push(await fileToDataUrl(file));
      } else {
        state.uploadedPhotos.push(await fileToResizedDataUrl(file));
      }
    } catch { adminMsg("Ek file load nahi hui, dobara try karein.", "error"); }
  }
  e.target.value = "";
  renderPhotoPreview();
  adminMsg(`${state.uploadedPhotos.length} photo/video ready hai — Save/Add dabane par upload ho jayega.`);
});

// ---------- init ----------
if (adminToken()) showAdminPanel();
