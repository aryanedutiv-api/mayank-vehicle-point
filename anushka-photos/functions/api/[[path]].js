// Anushka — photo pack selling API (Cloudflare Pages Functions + D1)
const DEMO = [
  "photo-1524504388940-b1c1722653e1","photo-1515886657613-9f3515b0c78f",
  "photo-1509631179647-0177331693ae","photo-1483985988355-763728e1935b",
  "photo-1496747611176-843222e1e57c","photo-1487412720507-e7ab37603c6f",
  "photo-1529139574466-a303027c1d8b","photo-1495385794356-15371f348c31",
  "photo-1503342217505-b0a15ec3261c","photo-1517841905240-472988babdf9",
  "photo-1529626455594-4ff0802cfb7e","photo-1531746020798-e6953c6e8e04"
].map(id => `https://images.unsplash.com/${id}?w=900&q=80&auto=format&fit=crop`);

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });
const err = (msg, status = 400) => json({ ok: false, error: msg }, status);
const uid = () => crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "").slice(0, 8);
async function sha256(s) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
}

async function ensureDb(db) {
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS packs (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT, description TEXT, price INTEGER, photos TEXT, active INTEGER DEFAULT 1, sort INTEGER DEFAULT 0, created_at TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS orders (id INTEGER PRIMARY KEY AUTOINCREMENT, token TEXT UNIQUE, pack_id INTEGER, pack_title TEXT, amount INTEGER, name TEXT, phone TEXT, utr TEXT, status TEXT DEFAULT 'pending', created_at TEXT, updated_at TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, created_at TEXT)`)
  ]);
  const s = await db.prepare("SELECT COUNT(*) c FROM settings").first();
  if (!s.c) {
    const defaults = { site_name: "Anushka", upi_id: "yadav94968@fam", tagline: "Exclusive Photo Packs", telegram_bot_token: "", telegram_chat_id: "", admin_password_hash: "" };
    await db.batch(Object.entries(defaults).map(([k, v]) => db.prepare("INSERT OR IGNORE INTO settings(k,v) VALUES(?,?)").bind(k, v)));
  }
  const seedMark = await db.prepare("INSERT OR IGNORE INTO settings(k,v) VALUES('seeded_packs','1')").run();
  const p = await db.prepare("SELECT COUNT(*) c FROM packs").first();
  if (!p.c && seedMark.meta?.changes) {
    const now = new Date().toISOString();
    await db.batch([
      db.prepare("INSERT INTO packs(title,description,price,photos,active,sort,created_at) VALUES(?,?,?,?,1,1,?)")
        .bind("Exclusive Pack", "10 exclusive photos • Instant unlock after payment verification", 90, JSON.stringify(DEMO.slice(0, 10)), now),
      db.prepare("INSERT INTO packs(title,description,price,photos,active,sort,created_at) VALUES(?,?,?,?,1,2,?)")
        .bind("Premium Pack", "12 premium photos • Best value pack", 149, JSON.stringify(DEMO.slice(0, 12)), now),
      db.prepare("INSERT INTO packs(title,description,price,photos,active,sort,created_at) VALUES(?,?,?,?,1,3,?)")
        .bind("Starter Pack", "5 photos • Try it out", 49, JSON.stringify(DEMO.slice(0, 5)), now)
    ]);
  }
}
async function getSettings(db) {
  const rows = (await db.prepare("SELECT k,v FROM settings").all()).results || [];
  return Object.fromEntries(rows.map(r => [r.k, r.v]));
}
async function isAdmin(request, db) {
  const auth = request.headers.get("authorization") || "";
  const cookie = request.headers.get("cookie") || "";
  const token = auth.replace(/^Bearer\s+/i, "") || (cookie.match(/admin_session=([^;]+)/) || [])[1] || "";
  if (!token) return false;
  const row = await db.prepare("SELECT token FROM sessions WHERE token=?").bind(token).first();
  return !!row;
}
function publicPack(p) {
  let photos = []; try { photos = JSON.parse(p.photos || "[]"); } catch {}
  return { id: p.id, title: p.title, description: p.description, price: p.price, photo_count: photos.length, cover: photos[0] || "", previews: photos.slice(0, 4) };
}
async function telegramAlert(settings, text) {
  const token = (settings.telegram_bot_token || "").trim(), chat = (settings.telegram_chat_id || "").trim();
  if (!token || !chat) return;
  try {
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: chat, text })
    });
  } catch {}
}

export async function onRequest(context) {
  const { request, env, params } = context;
  const db = env.DB;
  if (!db) return err("Database not connected", 500);
  const path = "/" + (Array.isArray(params.path) ? params.path.join("/") : (params.path || ""));
  const method = request.method;
  try {
    await ensureDb(db);
    const settings = await getSettings(db);
    let body = {};
    if (method === "POST" || method === "PUT") { try { body = await request.json(); } catch {} }

    // ---- Public ----
    if (path === "/site" && method === "GET") {
      const packs = (await db.prepare("SELECT * FROM packs WHERE active=1 ORDER BY sort,id").all()).results || [];
      return json({ ok: true, site_name: settings.site_name || "Anushka", tagline: settings.tagline || "", upi_id: settings.upi_id || "", packs: packs.map(publicPack) });
    }
    if (path === "/orders" && method === "POST") {
      const pack = await db.prepare("SELECT * FROM packs WHERE id=? AND active=1").bind(Number(body.pack_id)).first();
      if (!pack) return err("Pack not found");
      const name = String(body.name || "").trim().slice(0, 80);
      const phone = String(body.phone || "").replace(/[^\d+]/g, "").slice(0, 15);
      const utr = String(body.utr || "").replace(/\D/g, "");
      if (name.length < 2) return err("Please enter your name");
      if (phone.replace(/\D/g, "").length < 10) return err("Please enter a valid mobile number");
      if (!/^\d{12}$/.test(utr)) return err("UTR must be 12 digits");
      const dup = await db.prepare("SELECT id FROM orders WHERE utr=? AND status!='rejected'").bind(utr).first();
      if (dup) return err("This UTR is already submitted. Please wait for verification.");
      const token = uid(), now = new Date().toISOString();
      await db.prepare("INSERT INTO orders(token,pack_id,pack_title,amount,name,phone,utr,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,'pending',?,?)")
        .bind(token, pack.id, pack.title, pack.price, name, phone, utr, now, now).run();
      context.waitUntil(telegramAlert(settings,
        `💖 New payment submitted!\nPack: ${pack.title} (₹${pack.price})\nName: ${name}\nNumber: ${phone}\nUTR: ${utr}\n\nCheck your UPI app and Approve/Reject in admin portal.`));
      return json({ ok: true, token, status: "pending" });
    }
    const orderMatch = path.match(/^\/orders\/([a-z0-9]+)$/i);
    if (orderMatch && method === "GET") {
      const o = await db.prepare("SELECT * FROM orders WHERE token=?").bind(orderMatch[1]).first();
      if (!o) return err("Order not found", 404);
      const out = { ok: true, status: o.status, pack_title: o.pack_title, amount: o.amount, name: o.name, phone: o.phone, created_at: o.created_at };
      if (o.status === "approved") {
        const pack = await db.prepare("SELECT * FROM packs WHERE id=?").bind(o.pack_id).first();
        let photos = []; try { photos = JSON.parse(pack?.photos || "[]"); } catch {}
        out.photos = photos;
      }
      return json(out);
    }

    // ---- Admin auth ----
    if (path === "/admin/login" && method === "POST") {
      const pw = String(body.password || "");
      let okPw = false;
      if (settings.admin_password_hash) okPw = (await sha256(pw)) === settings.admin_password_hash;
      else okPw = !!env.ADMIN_PASSWORD && pw === env.ADMIN_PASSWORD;
      if (!okPw) return err("Wrong password", 401);
      const token = uid();
      await db.prepare("INSERT INTO sessions(token,created_at) VALUES(?,?)").bind(token, new Date().toISOString()).run();
      return json({ ok: true, token }, 200, { "set-cookie": `admin_session=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000` });
    }
    if (!path.startsWith("/admin/")) return err("Not found", 404);
    if (!(await isAdmin(request, db))) return err("Login required", 401);

    if (path === "/admin/logout" && method === "POST") return json({ ok: true });
    if (path === "/admin/orders" && method === "GET") {
      const orders = (await db.prepare("SELECT * FROM orders ORDER BY id DESC LIMIT 500").all()).results || [];
      return json({ ok: true, orders });
    }
    const statusMatch = path.match(/^\/admin\/orders\/(\d+)\/status$/);
    if (statusMatch && method === "POST") {
      const st = ["approved", "rejected", "pending"].includes(body.status) ? body.status : null;
      if (!st) return err("Invalid status");
      await db.prepare("UPDATE orders SET status=?, updated_at=? WHERE id=?").bind(st, new Date().toISOString(), Number(statusMatch[1])).run();
      return json({ ok: true });
    }
    const delOrder = path.match(/^\/admin\/orders\/(\d+)$/);
    if (delOrder && method === "DELETE") {
      await db.prepare("DELETE FROM orders WHERE id=?").bind(Number(delOrder[1])).run();
      return json({ ok: true });
    }
    if (path === "/admin/packs" && method === "GET") {
      const packs = (await db.prepare("SELECT * FROM packs ORDER BY sort,id").all()).results || [];
      return json({ ok: true, packs: packs.map(p => ({ ...p, photos: JSON.parse(p.photos || "[]") })) });
    }
    if (path === "/admin/packs" && method === "POST") {
      const photos = Array.isArray(body.photos) ? body.photos.filter(x => typeof x === "string" && x.length < 3000000).slice(0, 60) : [];
      const price = Math.max(1, Math.round(Number(body.price) || 0));
      if (!String(body.title || "").trim() || !price) return err("Title and price required");
      const r = await db.prepare("INSERT INTO packs(title,description,price,photos,active,sort,created_at) VALUES(?,?,?,?,?,?,?)")
        .bind(String(body.title).slice(0, 100), String(body.description || "").slice(0, 300), price, JSON.stringify(photos), body.active === 0 ? 0 : 1, Number(body.sort) || 0, new Date().toISOString()).run();
      return json({ ok: true, id: r.meta?.last_row_id });
    }
    const packMatch = path.match(/^\/admin\/packs\/(\d+)$/);
    if (packMatch && method === "PUT") {
      const photos = Array.isArray(body.photos) ? body.photos.filter(x => typeof x === "string" && x.length < 3000000).slice(0, 60) : [];
      const price = Math.max(1, Math.round(Number(body.price) || 0));
      if (!String(body.title || "").trim() || !price) return err("Title and price required");
      await db.prepare("UPDATE packs SET title=?,description=?,price=?,photos=?,active=?,sort=? WHERE id=?")
        .bind(String(body.title).slice(0, 100), String(body.description || "").slice(0, 300), price, JSON.stringify(photos), body.active === 0 ? 0 : 1, Number(body.sort) || 0, Number(packMatch[1])).run();
      return json({ ok: true });
    }
    if (packMatch && method === "DELETE") {
      await db.prepare("DELETE FROM packs WHERE id=?").bind(Number(packMatch[1])).run();
      return json({ ok: true });
    }
    if (path === "/admin/settings" && method === "GET") {
      const { admin_password_hash, ...rest } = settings;
      return json({ ok: true, settings: rest });
    }
    if (path === "/admin/settings" && method === "PUT") {
      const allowed = ["site_name", "tagline", "upi_id", "telegram_bot_token", "telegram_chat_id"];
      const stmts = [];
      for (const k of allowed) if (body[k] !== undefined)
        stmts.push(db.prepare("INSERT INTO settings(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(k, String(body[k]).trim().slice(0, 300)));
      if (body.new_password) {
        if (String(body.new_password).length < 6) return err("Password must be at least 6 characters");
        stmts.push(db.prepare("INSERT INTO settings(k,v) VALUES('admin_password_hash',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(await sha256(String(body.new_password))));
      }
      if (stmts.length) await db.batch(stmts);
      return json({ ok: true });
    }
    if (path === "/admin/telegram-test" && method === "POST") {
      if (!settings.telegram_bot_token || !settings.telegram_chat_id) return err("Telegram bot token / chat ID not set in settings");
      await telegramAlert(settings, "✅ Test alert from your Anushka website — Telegram alerts are working!");
      return json({ ok: true });
    }
    return err("Not found", 404);
  } catch (e) {
    return err("Server error: " + (e.message || e), 500);
  }
}
