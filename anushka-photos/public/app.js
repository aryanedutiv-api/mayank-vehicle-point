const $ = s => document.querySelector(s);
let SITE = { site_name: "Anushka", upi_id: "", packs: [] };
let currentPack = null, pollTimer = null;

function toast(msg) { const t = $("#toast"); t.textContent = msg; t.classList.add("show"); setTimeout(() => t.classList.remove("show"), 2600); }
function esc(s) { return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
function show(id) { ["packsSection", "paySection", "statusSection"].forEach(x => $("#" + x).hidden = x !== id); window.scrollTo({ top: 0, behavior: "smooth" }); }

async function loadSite() {
  try {
    const r = await fetch("/api/site"); const d = await r.json();
    if (!d.ok) throw new Error(d.error || "Failed");
    SITE = d;
    document.title = d.site_name + " — Exclusive Photo Packs";
    $("#siteName").textContent = d.site_name; $("#footName").textContent = d.site_name;
    if (d.tagline) $("#tagline").textContent = d.tagline;
    renderPacks();
  } catch (e) { $("#packs").innerHTML = '<p class="loading">Could not load packs. Please refresh.</p>'; }
}
function renderPacks() {
  $("#packs").innerHTML = SITE.packs.map(p => `
    <article class="pack">
      <div class="pack-cover">${p.cover ? `<img src="${esc(p.cover)}" alt="">` : ""}
        <div class="lock"><span class="lock-icon">🔒</span><span>${p.photo_count} Exclusive Photos</span></div></div>
      <div class="previews">${p.previews.map(u => `<img src="${esc(u)}" alt="" loading="lazy">`).join("")}</div>
      <div class="pack-body"><h3>${esc(p.title)}</h3><p>${esc(p.description || "")}</p>
        <div class="price-row"><div class="price">₹${p.price}<small>${p.photo_count} photos</small></div>
        <button class="btn btn-buy" onclick="openPack(${p.id})">Unlock 💖</button></div></div>
    </article>`).join("") || '<p class="loading">No packs available yet.</p>';
}
function upiLink(pack) {
  return `upi://pay?pa=${encodeURIComponent(SITE.upi_id)}&pn=${encodeURIComponent(SITE.site_name)}&am=${pack.price}&cu=INR&tn=${encodeURIComponent(pack.title)}`;
}
window.openPack = function (id) {
  currentPack = SITE.packs.find(p => p.id === id); if (!currentPack) return;
  $("#payTitle").textContent = currentPack.title;
  $("#payAmount").textContent = "₹" + currentPack.price;
  $("#upiIdText").textContent = SITE.upi_id;
  $("#payError").textContent = "";
  const link = upiLink(currentPack);
  $("#upiAppBtn").href = link;
  const qrBox = $("#qr"); qrBox.innerHTML = "";
  try {
    const qr = qrcode(0, "M"); qr.addData(link); qr.make();
    qrBox.innerHTML = qr.createImgTag(6, 8);
    const img = qrBox.querySelector("img"); if (img) { img.style.width = "248px"; img.style.height = "248px"; img.alt = "UPI QR"; }
  } catch {
    qrBox.innerHTML = `<img alt="UPI QR" width="248" height="248" src="https://api.qrserver.com/v1/create-qr-code/?size=248x248&data=${encodeURIComponent(link)}">`;
  }
  show("paySection");
};
$("#backBtn").onclick = () => show("packsSection");
$("#statusBack").onclick = () => { clearInterval(pollTimer); show("packsSection"); };
$("#copyUpi").onclick = async () => { try { await navigator.clipboard.writeText(SITE.upi_id); toast("UPI ID copied ✓"); } catch { toast(SITE.upi_id); } };

$("#utrForm").addEventListener("submit", async e => {
  e.preventDefault();
  const name = $("#custName").value.trim(), phone = $("#custPhone").value.trim(), utr = $("#utr").value.replace(/\D/g, "");
  const errBox = $("#payError");
  if (name.length < 2) return errBox.textContent = "Please enter your name above.";
  if (phone.replace(/\D/g, "").length < 10) return errBox.textContent = "Please enter a valid mobile number above.";
  if (!/^\d{12}$/.test(utr)) return errBox.textContent = "UTR must be exactly 12 digits.";
  const btn = $("#submitBtn"); btn.disabled = true; btn.textContent = "Submitting…";
  try {
    const r = await fetch("/api/orders", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pack_id: currentPack.id, name, phone, utr }) });
    const d = await r.json();
    if (!d.ok) throw new Error(d.error || "Failed");
    localStorage.setItem("anushka_order_token", d.token);
    history.replaceState(null, "", "?order=" + d.token);
    startStatus(d.token);
  } catch (ex) { errBox.textContent = ex.message; }
  btn.disabled = false; btn.textContent = "Submit & Unlock Photos 💖";
});

function startStatus(token) {
  show("statusSection");
  $("#gallery").hidden = true; $("#statusBack").hidden = true;
  $("#statusIcon").textContent = "⏳";
  $("#statusTitle").textContent = "Verifying your payment…";
  $("#statusText").textContent = "Please wait, this usually takes a few minutes. Keep this page open — photos will unlock here automatically. You can also reopen this link anytime.";
  const check = async () => {
    try {
      const r = await fetch("/api/orders/" + token); const d = await r.json();
      if (!d.ok) { $("#statusError").textContent = d.error || ""; return; }
      if (d.status === "approved") {
        clearInterval(pollTimer);
        $("#statusIcon").textContent = "💖";
        $("#statusTitle").textContent = "Unlocked! Enjoy, " + (d.name || "") + " 💖";
        $("#statusText").textContent = d.pack_title + " • These photos are watermarked with your number. Please do not share.";
        const wm = esc(d.name) + " • " + esc(d.phone);
        $("#gallery").innerHTML = (d.photos || []).map(u => `<figure oncontextmenu="return false"><img src="${esc(u)}" alt="" draggable="false"><div class="watermark">${wm}</div></figure>`).join("");
        $("#gallery").hidden = false; $("#statusBack").hidden = false;
      } else if (d.status === "rejected") {
        clearInterval(pollTimer);
        $("#statusIcon").textContent = "❌";
        $("#statusTitle").textContent = "Payment not verified";
        $("#statusText").textContent = "Your UTR could not be verified. If you paid, please contact on Instagram DM with your UTR: or try again with the correct UTR.";
        $("#statusBack").hidden = false;
      }
    } catch {}
  };
  check(); clearInterval(pollTimer); pollTimer = setInterval(check, 6000);
}
document.addEventListener("contextmenu", e => { if (e.target.closest(".gallery")) e.preventDefault(); });
$("#year").textContent = new Date().getFullYear();
loadSite().then(() => {
  const token = new URLSearchParams(location.search).get("order") || localStorage.getItem("anushka_order_token");
  if (token && new URLSearchParams(location.search).get("order")) startStatus(token);
});
