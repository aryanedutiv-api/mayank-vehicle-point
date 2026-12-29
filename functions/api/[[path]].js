// Mayank Vehicle Point — API (Cloudflare Pages Functions + D1)
//
// Routes (all JSON):
//   GET    /api/settings                 public site settings (incl. WhatsApp)
//   GET    /api/vehicles?type=&q=&fuel=  public listing (summary fields only)
//   GET    /api/vehicles/:id             full details — customer/admin login required
//   POST   /api/auth/register            { name, mobile, pin }
//   POST   /api/auth/login               { mobile, pin }
//   POST   /api/auth/logout
//   GET    /api/auth/me
//   POST   /api/sell-requests            visitor sell/exchange request
//   POST   /api/admin/login              { password }  (ADMIN_PASSWORD secret)
//   GET    /api/admin/vehicles           all vehicles, full fields
//   POST   /api/admin/vehicles           create vehicle
//   PUT    /api/admin/vehicles/:id       update vehicle (incl. status)
//   DELETE /api/admin/vehicles/:id
//   GET    /api/admin/sell-requests
//   PATCH  /api/admin/sell-requests/:id  { status }
//   GET    /api/admin/customers
//   GET    /api/admin/settings
//   PUT    /api/admin/settings           { whatsapp, phone, address, hours, ... }
//
// There is deliberately no price field anywhere in this API.

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8" };
const CUSTOMER_SESSION_DAYS = 30;
const ADMIN_SESSION_DAYS = 7;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
}
function fail(message, status = 400, code) {
  return json({ ok: false, error: message, ...(code ? { code } : {}) }, status);
}

// ---------- crypto helpers (Web Crypto, available in Workers) ----------
const enc = new TextEncoder();
async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", enc.encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function randomHex(bytes = 32) {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return [...buf].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function hashPin(pin, salt) {
  return sha256Hex(`${salt}:${pin}`);
}
function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// ---------- validation helpers ----------
const str = (v, max = 500) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const intOr = (v, fallback = null) => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? n : fallback;
};
function normalizeMobile(v) {
  let digits = String(v ?? "").replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  return digits;
}
const isValidMobile = (m) => /^[6-9]\d{9}$/.test(m);
const isValidPin = (p) => /^\d{4}$/.test(String(p ?? ""));

async function readBody(request) {
  try {
    return (await request.json()) ?? {};
  } catch {
    return {};
  }
}

// ---------- sessions ----------
async function createSession(db, role, customerId, days) {
  const token = randomHex(32);
  const expires = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
  await db
    .prepare(
      "INSERT INTO sessions (token_hash, role, customer_id, expires_at) VALUES (?, ?, ?, ?)"
    )
    .bind(await sha256Hex(token), role, customerId, expires)
    .run();
  return token;
}

async function getSession(request, db) {
  const header = request.headers.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) return null;
  const row = await db
    .prepare(
      `SELECT s.id, s.role, s.customer_id, s.expires_at,
              c.name AS customer_name, c.mobile AS customer_mobile
         FROM sessions s
         LEFT JOIN customers c ON c.id = s.customer_id
        WHERE s.token_hash = ?`
    )
    .bind(await sha256Hex(token))
    .first();
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    await db.prepare("DELETE FROM sessions WHERE id = ?").bind(row.id).run();
    return null;
  }
  return row;
}

async function requireCustomer(request, db) {
  const session = await getSession(request, db);
  if (!session) return { error: fail("Login required to view vehicle details.", 401, "LOGIN_REQUIRED") };
  return { session };
}
async function requireAdmin(request, db) {
  const session = await getSession(request, db);
  if (!session || session.role !== "admin") {
    return { error: fail("Admin login required.", 401, "ADMIN_REQUIRED") };
  }
  return { session };
}

// ---------- vehicle shaping ----------
function parsePhotoUrls(value) {
  if (Array.isArray(value)) {
    return value.map((u) => str(u, 1000)).filter((u) => /^https?:\/\//i.test(u)).slice(0, 12);
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.startsWith("[")) {
      try {
        return parsePhotoUrls(JSON.parse(trimmed));
      } catch {
        return [];
      }
    }
    return parsePhotoUrls(trimmed.split(/[\n,]+/));
  }
  return [];
}

function publicVehicle(row) {
  // Summary only — full details are behind customer login.
  const photos = parsePhotoUrls(row.photo_urls);
  return {
    id: row.id,
    type: row.type,
    brand: row.brand,
    model: row.model,
    variant: row.variant,
    year: row.year,
    fuel: row.fuel,
    km_driven: row.km_driven,
    color: row.color,
    status: row.status,
    photo: photos[0] || "",
    created_at: row.created_at,
  };
}

function fullVehicle(row) {
  return { ...row, photo_urls: parsePhotoUrls(row.photo_urls) };
}

function sanitizeVehicleInput(body) {
  const type = body.type === "bike" ? "bike" : "car";
  const year = intOr(body.year);
  const vehicle = {
    type,
    brand: str(body.brand, 80),
    model: str(body.model, 80),
    variant: str(body.variant, 80),
    year,
    fuel: str(body.fuel, 30),
    transmission: str(body.transmission, 30),
    km_driven: Math.max(0, intOr(body.km_driven, 0)),
    owner_count: Math.min(10, Math.max(1, intOr(body.owner_count, 1))),
    color: str(body.color, 50),
    registration: str(body.registration, 30).toUpperCase(),
    insurance: str(body.insurance, 120),
    features: str(body.features, 1000),
    photo_urls: JSON.stringify(parsePhotoUrls(body.photo_urls)),
    description: str(body.description, 3000),
    status: ["available", "sold", "hidden"].includes(body.status) ? body.status : "available",
  };
  // NOTE: any "price" sent by a client is intentionally ignored — this
  // business does not publish prices.
  if (!vehicle.brand || !vehicle.model) return { error: "Brand and model are required." };
  if (!year || year < 1980 || year > new Date().getFullYear() + 1) {
    return { error: "Please enter a valid year." };
  }
  return { vehicle };
}

const VEHICLE_COLUMNS = [
  "type", "brand", "model", "variant", "year", "fuel", "transmission",
  "km_driven", "owner_count", "color", "registration", "insurance",
  "features", "photo_urls", "description", "status",
];

// ---------- settings ----------
async function readSettings(db) {
  const { results } = await db.prepare("SELECT key, value FROM settings").all();
  const settings = {
    business_name: "Mayank Vehicle Point",
    tagline: "BUY • SELL • EXCHANGE",
    whatsapp: "917880525654", // owner-provided business WhatsApp (+91 7880525654)
    phone: "",
    address: "",
    hours: "",
  };
  for (const row of results || []) settings[row.key] = row.value;
  return settings;
}

// ---------- main handler ----------
export async function onRequest(context) {
  const { request, env, params } = context;
  const db = env.DB;
  if (!db) return fail("Database binding DB is not configured.", 500);

  const segments = Array.isArray(params.path) ? params.path : [params.path].filter(Boolean);
  const route = segments.join("/");
  const method = request.method.toUpperCase();
  const url = new URL(request.url);

  try {
    // ----- public -----
    if (route === "settings" && method === "GET") {
      return json({ ok: true, settings: await readSettings(db) });
    }

    if (route === "vehicles" && method === "GET") {
      const type = url.searchParams.get("type");
      const fuel = url.searchParams.get("fuel");
      const q = (url.searchParams.get("q") || "").trim();
      const clauses = ["status = 'available'"];
      const binds = [];
      if (type === "car" || type === "bike") {
        clauses.push("type = ?");
        binds.push(type);
      }
      if (fuel) {
        clauses.push("LOWER(fuel) = LOWER(?)");
        binds.push(fuel);
      }
      if (q) {
        clauses.push("(brand LIKE ? OR model LIKE ? OR variant LIKE ?)");
        const like = `%${q}%`;
        binds.push(like, like, like);
      }
      const { results } = await db
        .prepare(
          `SELECT * FROM vehicles WHERE ${clauses.join(" AND ")}
            ORDER BY created_at DESC, id DESC LIMIT 200`
        )
        .bind(...binds)
        .all();
      return json({ ok: true, vehicles: (results || []).map(publicVehicle) });
    }

    const vehicleMatch = route.match(/^vehicles\/(\d+)$/);
    if (vehicleMatch && method === "GET") {
      const { error } = await requireCustomer(request, db);
      if (error) return error;
      const row = await db
        .prepare("SELECT * FROM vehicles WHERE id = ? AND status != 'hidden'")
        .bind(Number(vehicleMatch[1]))
        .first();
      if (!row) return fail("Vehicle not found.", 404);
      return json({ ok: true, vehicle: fullVehicle(row) });
    }

    if (route === "sell-requests" && method === "POST") {
      const body = await readBody(request);
      const name = str(body.name, 80);
      const mobile = normalizeMobile(body.mobile);
      if (!name) return fail("Please enter your name.");
      if (!isValidMobile(mobile)) return fail("Please enter a valid 10-digit mobile number.");
      await db
        .prepare(
          `INSERT INTO sell_requests
             (name, mobile, type, brand, model, year, km_driven, message, intent)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          name,
          mobile,
          body.type === "bike" ? "bike" : "car",
          str(body.brand, 80),
          str(body.model, 80),
          intOr(body.year),
          intOr(body.km_driven),
          str(body.message, 1000),
          body.intent === "exchange" ? "exchange" : "sell"
        )
        .run();
      return json({ ok: true, message: "Request received. We will contact you soon." }, 201);
    }

    // ----- customer auth -----
    if (route === "auth/register" && method === "POST") {
      const body = await readBody(request);
      const name = str(body.name, 80);
      const mobile = normalizeMobile(body.mobile);
      const pin = String(body.pin ?? "");
      if (!name) return fail("Please enter your name.");
      if (!isValidMobile(mobile)) return fail("Please enter a valid 10-digit mobile number.");
      if (!isValidPin(pin)) return fail("PIN must be exactly 4 digits.");
      const existing = await db
        .prepare("SELECT id FROM customers WHERE mobile = ?")
        .bind(mobile)
        .first();
      if (existing) return fail("This mobile number is already registered. Please login.", 409);
      const salt = randomHex(16);
      const inserted = await db
        .prepare(
          "INSERT INTO customers (name, mobile, pin_salt, pin_hash) VALUES (?, ?, ?, ?) RETURNING id"
        )
        .bind(name, mobile, salt, await hashPin(pin, salt))
        .first();
      const token = await createSession(db, "customer", inserted.id, CUSTOMER_SESSION_DAYS);
      return json({ ok: true, token, customer: { id: inserted.id, name, mobile } }, 201);
    }

    if (route === "auth/login" && method === "POST") {
      const body = await readBody(request);
      const mobile = normalizeMobile(body.mobile);
      const pin = String(body.pin ?? "");
      if (!isValidMobile(mobile) || !isValidPin(pin)) {
        return fail("Enter your 10-digit mobile number and 4-digit PIN.", 401);
      }
      const customer = await db
        .prepare("SELECT * FROM customers WHERE mobile = ?")
        .bind(mobile)
        .first();
      if (!customer || !timingSafeEqual(customer.pin_hash, await hashPin(pin, customer.pin_salt))) {
        return fail("Mobile number or PIN is incorrect.", 401);
      }
      const token = await createSession(db, "customer", customer.id, CUSTOMER_SESSION_DAYS);
      return json({
        ok: true,
        token,
        customer: { id: customer.id, name: customer.name, mobile: customer.mobile },
      });
    }

    if (route === "auth/me" && method === "GET") {
      const session = await getSession(request, db);
      if (!session) return fail("Not logged in.", 401, "LOGIN_REQUIRED");
      return json({
        ok: true,
        role: session.role,
        customer:
          session.role === "customer"
            ? { id: session.customer_id, name: session.customer_name, mobile: session.customer_mobile }
            : null,
      });
    }

    if (route === "auth/logout" && method === "POST") {
      const session = await getSession(request, db);
      if (session) await db.prepare("DELETE FROM sessions WHERE id = ?").bind(session.id).run();
      return json({ ok: true });
    }

    // ----- admin auth -----
    if (route === "admin/login" && method === "POST") {
      if (!env.ADMIN_PASSWORD) {
        return fail("ADMIN_PASSWORD secret is not set on the server.", 500);
      }
      const body = await readBody(request);
      const supplied = String(body.password ?? "");
      const [a, b] = await Promise.all([sha256Hex(supplied), sha256Hex(env.ADMIN_PASSWORD)]);
      if (!supplied || !timingSafeEqual(a, b)) return fail("Incorrect admin password.", 401);
      const token = await createSession(db, "admin", null, ADMIN_SESSION_DAYS);
      return json({ ok: true, token });
    }

    // ----- admin (everything below needs an admin session) -----
    if (route.startsWith("admin/")) {
      const { error } = await requireAdmin(request, db);
      if (error) return error;

      if (route === "admin/vehicles" && method === "GET") {
        const { results } = await db
          .prepare("SELECT * FROM vehicles ORDER BY created_at DESC, id DESC LIMIT 500")
          .all();
        return json({ ok: true, vehicles: (results || []).map(fullVehicle) });
      }

      if (route === "admin/vehicles" && method === "POST") {
        const { vehicle, error: invalid } = sanitizeVehicleInput(await readBody(request));
        if (invalid) return fail(invalid);
        const inserted = await db
          .prepare(
            `INSERT INTO vehicles (${VEHICLE_COLUMNS.join(", ")})
             VALUES (${VEHICLE_COLUMNS.map(() => "?").join(", ")}) RETURNING id`
          )
          .bind(...VEHICLE_COLUMNS.map((c) => vehicle[c]))
          .first();
        return json({ ok: true, id: inserted.id }, 201);
      }

      const adminVehicleMatch = route.match(/^admin\/vehicles\/(\d+)$/);
      if (adminVehicleMatch && method === "PUT") {
        const { vehicle, error: invalid } = sanitizeVehicleInput(await readBody(request));
        if (invalid) return fail(invalid);
        const result = await db
          .prepare(
            `UPDATE vehicles
                SET ${VEHICLE_COLUMNS.map((c) => `${c} = ?`).join(", ")},
                    updated_at = datetime('now')
              WHERE id = ?`
          )
          .bind(...VEHICLE_COLUMNS.map((c) => vehicle[c]), Number(adminVehicleMatch[1]))
          .run();
        if (!result.meta || result.meta.changes === 0) return fail("Vehicle not found.", 404);
        return json({ ok: true });
      }

      if (adminVehicleMatch && method === "DELETE") {
        const result = await db
          .prepare("DELETE FROM vehicles WHERE id = ?")
          .bind(Number(adminVehicleMatch[1]))
          .run();
        if (!result.meta || result.meta.changes === 0) return fail("Vehicle not found.", 404);
        return json({ ok: true });
      }

      if (route === "admin/sell-requests" && method === "GET") {
        const { results } = await db
          .prepare("SELECT * FROM sell_requests ORDER BY created_at DESC, id DESC LIMIT 500")
          .all();
        return json({ ok: true, requests: results || [] });
      }

      const requestMatch = route.match(/^admin\/sell-requests\/(\d+)$/);
      if (requestMatch && method === "PATCH") {
        const body = await readBody(request);
        if (!["new", "contacted", "closed"].includes(body.status)) {
          return fail("Status must be new, contacted or closed.");
        }
        await db
          .prepare("UPDATE sell_requests SET status = ? WHERE id = ?")
          .bind(body.status, Number(requestMatch[1]))
          .run();
        return json({ ok: true });
      }

      if (route === "admin/customers" && method === "GET") {
        const { results } = await db
          .prepare(
            "SELECT id, name, mobile, created_at FROM customers ORDER BY created_at DESC LIMIT 500"
          )
          .all();
        return json({ ok: true, customers: results || [] });
      }

      if (route === "admin/settings" && method === "GET") {
        return json({ ok: true, settings: await readSettings(db) });
      }

      if (route === "admin/settings" && method === "PUT") {
        const body = await readBody(request);
        const allowed = ["business_name", "tagline", "whatsapp", "phone", "address", "hours"];
        const updates = [];
        for (const key of allowed) {
          if (!(key in body)) continue;
          let value = str(body[key], 300);
          if (key === "whatsapp") {
            const digits = value.replace(/\D/g, "");
            if (digits && !(digits.length === 10 || (digits.length === 12 && digits.startsWith("91")))) {
              return fail("WhatsApp number must be 10 digits (or 91 + 10 digits).");
            }
            value = digits;
          }
          updates.push([key, value]);
        }
        for (const [key, value] of updates) {
          await db
            .prepare(
              `INSERT INTO settings (key, value, updated_at)
               VALUES (?, ?, datetime('now'))
               ON CONFLICT(key) DO UPDATE SET value = excluded.value,
                                              updated_at = excluded.updated_at`
            )
            .bind(key, value)
            .run();
        }
        return json({ ok: true, settings: await readSettings(db) });
      }
    }

    return fail("Not found.", 404);
  } catch (err) {
    console.error(err);
    return fail("Server error. Please try again.", 500);
  }
}
