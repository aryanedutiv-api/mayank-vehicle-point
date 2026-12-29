const $ = s => document.querySelector(s);
let token = localStorage.getItem("anushka_admin_token") || "";
let orders = [], packs = [], editingPhotos = [];

function toast(m) { const t = $("#toast"); t.textContent = m; t.classList.add("show"); setTimeout(() => t.classList.remove("show"), 2600); }
function esc(s) { return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
async function api(path, opts = {}) {
  const r = await fetch("/api" + path, { ...opts, headers: { "content-type": "application/json", authorization: "Bearer " + token, ...(opts.headers || {}) } });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401) { showLogin(); throw new Error("Login required"); }
  if (!d.ok) throw new Error(d.error || "Failed");
  return d;
}
function showLogin() { $("#loginSection").hidden = false; $("#adminSection").hidden = true; }
function showAdmin() { $("#loginSection").hidden = true; $("#adminSection").hidden = false; loadOrders(); loadPacks(); loadSettings(); }

$("#loginForm").addEventListener("submit", async e => {
  e.preventDefault();
  try {
    const r = await fetch("/api/admin/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: $("#loginPassword").value }) });
    const d = await r.json(); if (!d.ok) throw new Error(d.error || "Login failed");
    token = d.token; localStorage.setItem("anushka_admin_token", token); showAdmin();
  } catch (ex) { $("#loginError").textContent = ex.message; }
});
$("#logoutBtn").onclick = () => { token = ""; localStorage.removeItem("anushka_admin_token"); showLogin(); };
document.querySelectorAll(".tab[data-tab]").forEach(b => b.onclick = () => {
  document.querySelectorAll(".tab[data-tab]").forEach(x => x.classList.toggle("active", x === b));
  ["orders", "packs", "settings"].forEach(t => $("#tab-" + t).hidden = t !== b.dataset.tab);
});

async function loadOrders() {
  try {
    const d = await api("/admin/orders"); orders = d.orders;
    $("#ordersList").innerHTML = orders.map(o => `
      <div class="order">
        <div class="order-head"><b>${esc(o.name)}</b><span class="status ${esc(o.status)}">${esc(o.status)}</span></div>
        <div class="meta">📦 ${esc(o.pack_title)} • ₹${o.amount}<br>📱 ${esc(o.phone)} • UTR: <b>${esc(o.utr)}</b><br>🕐 ${new Date(o.created_at).toLocaleString("en-IN")}</div>
        <div class="row-btns">
          ${o.status !== "approved" ? `<button class="btn btn-approve btn-small" onclick="setStatus(${o.id},'approved')">✓ Approve</button>` : ""}
          ${o.status !== "rejected" ? `<button class="btn btn-reject btn-small" onclick="setStatus(${o.id},'rejected')">✕ Reject</button>` : ""}
          <a class="btn btn-ghost btn-small" target="_blank" href="https://wa.me/${esc(String(o.phone).replace(/\D/g, "").length === 10 ? "91" + String(o.phone).replace(/\D/g, "") : String(o.phone).replace(/\D/g, ""))}">WhatsApp</a>
          <button class="btn btn-ghost btn-small" onclick="delOrder(${o.id})">Delete</button>
        </div>
      </div>`).join("") || '<p class="loading">Abhi koi order nahi aaya.</p>';
  } catch (e) { $("#ordersList").innerHTML = '<p class="loading">' + esc(e.message) + "</p>"; }
}
window.setStatus = async (id, status) => { try { await api(`/admin/orders/${id}/status`, { method: "POST", body: JSON.stringify({ status }) }); toast("Order " + status + " ✓"); loadOrders(); } catch (e) { toast(e.message); } };
window.delOrder = async id => { if (!confirm("Delete this order?")) return; try { await api("/admin/orders/" + id, { method: "DELETE" }); loadOrders(); } catch (e) { toast(e.message); } };
$("#refreshOrders").onclick = loadOrders;
$("#exportOrders").onclick = () => {
  const rows = [["ID", "Name", "Phone", "Pack", "Amount", "UTR", "Status", "Date"], ...orders.map(o => [o.id, o.name, o.phone, o.pack_title, o.amount, o.utr, o.status, o.created_at])];
  const csv = "﻿" + rows.map(r => r.map(c => `"${String(c ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" })); a.download = "anushka-orders.csv"; a.click();
};

async function loadPacks() {
  try {
    const d = await api("/admin/packs"); packs = d.packs;
    $("#packsList").innerHTML = packs.map(p => `
      <div class="admin-pack">
        <div class="order-head"><b>${esc(p.title)}</b><span class="price" style="font-size:22px">₹${p.price}</span></div>
        <div class="meta">${esc(p.description || "")} • ${p.photos.length} photos • ${p.active ? "Active" : "Hidden"}</div>
        <div class="thumbs">${p.photos.slice(0, 8).map(u => `<div class="thumb"><img src="${esc(u)}"></div>`).join("")}</div>
        <div class="row-btns">
          <button class="btn btn-ghost btn-small" onclick="editPack(${p.id})">✏️ Edit / Price / Photos</button>
          <button class="btn btn-reject btn-small" onclick="delPack(${p.id})">Delete</button>
        </div>
      </div>`).join("") || '<p class="loading">No packs yet.</p>';
  } catch (e) { toast(e.message); }
}
function renderThumbs() {
  $("#packThumbs").innerHTML = editingPhotos.map((u, i) => `<div class="thumb"><img src="${esc(u)}"><button type="button" onclick="removePhoto(${i})">✕</button></div>`).join("");
}
window.removePhoto = i => { editingPhotos.splice(i, 1); renderThumbs(); };
window.editPack = id => {
  const p = packs.find(x => x.id === id); if (!p) return;
  $("#packId").value = p.id; $("#packTitle").value = p.title; $("#packPrice").value = p.price;
  $("#packDesc").value = p.description || ""; $("#packSort").value = p.sort || 0; $("#packActive").value = p.active ? "1" : "0";
  editingPhotos = [...p.photos]; renderThumbs(); $("#packForm").hidden = false;
  $("#packForm").scrollIntoView({ behavior: "smooth" });
};
window.delPack = async id => { if (!confirm("Delete this pack?")) return; try { await api("/admin/packs/" + id, { method: "DELETE" }); loadPacks(); } catch (e) { toast(e.message); } };
$("#addPackBtn").onclick = () => { $("#packForm").reset(); $("#packId").value = ""; editingPhotos = []; renderThumbs(); $("#packForm").hidden = false; };
$("#cancelPack").onclick = () => $("#packForm").hidden = true;

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const img = new Image(); const url = URL.createObjectURL(file);
    img.onload = () => {
      const max = 1100, scale = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url); resolve(c.toDataURL("image/jpeg", 0.8));
    };
    img.onerror = reject; img.src = url;
  });
}
$("#packFiles").addEventListener("change", async e => {
  const files = [...e.target.files].slice(0, 30);
  for (const f of files) { try { editingPhotos.push(await fileToDataUrl(f)); } catch {} }
  renderThumbs(); e.target.value = ""; toast(files.length + " photo(s) added — Save dabao");
});
$("#packForm").addEventListener("submit", async e => {
  e.preventDefault();
  const payload = { title: $("#packTitle").value.trim(), price: Number($("#packPrice").value), description: $("#packDesc").value.trim(), sort: Number($("#packSort").value) || 0, active: Number($("#packActive").value), photos: editingPhotos };
  try {
    const id = $("#packId").value;
    if (id) await api("/admin/packs/" + id, { method: "PUT", body: JSON.stringify(payload) });
    else await api("/admin/packs", { method: "POST", body: JSON.stringify(payload) });
    $("#packForm").hidden = true; toast("Pack saved ✓ Website par turant update ho gaya"); loadPacks();
  } catch (ex) { $("#packError").textContent = ex.message; }
});

async function loadSettings() {
  try {
    const d = await api("/admin/settings"); const s = d.settings;
    $("#setSiteName").value = s.site_name || ""; $("#setTagline").value = s.tagline || "";
    $("#setUpi").value = s.upi_id || ""; $("#setTgToken").value = s.telegram_bot_token || ""; $("#setTgChat").value = s.telegram_chat_id || "";
  } catch {}
}
$("#settingsForm").addEventListener("submit", async e => {
  e.preventDefault();
  try {
    await api("/admin/settings", { method: "PUT", body: JSON.stringify({ site_name: $("#setSiteName").value, tagline: $("#setTagline").value, upi_id: $("#setUpi").value, telegram_bot_token: $("#setTgToken").value, telegram_chat_id: $("#setTgChat").value, new_password: $("#setNewPassword").value || undefined }) });
    $("#setNewPassword").value = ""; $("#settingsMsg").style.color = "#5eeaa0"; $("#settingsMsg").textContent = "Settings saved ✓";
  } catch (ex) { $("#settingsMsg").style.color = ""; $("#settingsMsg").textContent = ex.message; }
});
$("#tgTest").onclick = async () => { try { await api("/admin/telegram-test", { method: "POST", body: "{}" }); toast("Test alert sent — Telegram check karo"); } catch (e) { toast(e.message); } };

if (token) showAdmin(); else showLogin();
