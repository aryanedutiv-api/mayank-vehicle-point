# Deployment — GitHub → Cloudflare Pages + D1

Goal: this repo (`aryanedutiv-api/mayank-vehicle-point`) deployed on
Cloudflare Pages, with a Cloudflare D1 database bound as `DB` and an
`ADMIN_PASSWORD` secret for the Admin Portal.

You can do it mostly from the Cloudflare dashboard (Option A) or with the
Wrangler CLI (Option B). Either way, do steps 1–2 first.

---

## 1. Create the D1 database

Dashboard: **Cloudflare → Storage & Databases → D1 → Create database**,
name it exactly:

```
mayank-vehicle-point-db
```

CLI alternative:

```bash
npx wrangler login
npx wrangler d1 create mayank-vehicle-point-db
# copy the printed database_id into wrangler.toml
```

## 2. Apply the schema

Dashboard: open the new database → **Console** → paste the whole contents of
[`schema.sql`](schema.sql) → **Execute**.

CLI alternative:

```bash
npx wrangler d1 execute mayank-vehicle-point-db --remote --file=./schema.sql
```

This creates the tables and seeds the settings, including the business
WhatsApp number `917880525654`, so Contact Us works immediately.

---

## Option A — Deploy from the dashboard (recommended)

1. **Cloudflare → Workers & Pages → Create → Pages → Connect to Git.**
2. Authorize GitHub and select the repository
   **`aryanedutiv-api/mayank-vehicle-point`**.
3. Build settings:
   - Framework preset: **None**
   - Build command: *(leave empty)*
   - Build output directory: **`public`**
4. Click **Save and Deploy** and wait for the first deployment.
5. Bind the database: open the Pages project →
   **Settings → Functions → D1 database bindings → Add binding**
   - Variable name: **`DB`**
   - D1 database: **`mayank-vehicle-point-db`**
   - Add it for **Production** (and Preview if you use preview deployments).
6. Set the admin password: **Settings → Environment variables →
   Add variable**
   - Name: **`ADMIN_PASSWORD`**
   - Value: a strong password only the owner knows
   - Tick **Encrypt** (secret), environment: **Production** (and Preview).
7. **Redeploy** so the binding and secret take effect:
   Deployments tab → latest deployment → **Retry deployment**
   (or push any small commit to GitHub).

Done — every future `git push` to the repo auto-deploys.

## Option B — Deploy with Wrangler CLI

```bash
npm install
# 1) put the real database_id from step 1 into wrangler.toml
# 2) set the admin password secret
npx wrangler pages secret put ADMIN_PASSWORD
# 3) deploy (frontend + functions/api)
npx wrangler pages deploy public
```

Note: with CLI deploys, the D1 binding comes from `wrangler.toml`, so the
`database_id` there must be the real one (not the placeholder).

---

## After deploying — owner checklist

1. Open the site with **/admin** at the end of the URL, login with `ADMIN_PASSWORD`.
2. **Admin → Settings**: confirm the WhatsApp number (`917880525654`),
   add address / hours / phone if wanted, Save.
3. **Admin → Add Vehicle**: add the first car/bike with full details and
   photo URLs. There is intentionally **no price field**.
4. Test as a visitor: click the vehicle → full details open directly
   (no login) → **Contact Us on WhatsApp** opens
   `https://wa.me/917880525654` with a prefilled message.
5. Optional: add a custom domain in Pages project → **Custom domains**.
6. Optional: replace the SVG logo with the original PNG — see README
   ("Logo").

## Troubleshooting

- **"Database binding DB is not configured"** — the D1 binding is missing or
  named something other than `DB`; add it (step A5) and redeploy.
- **"ADMIN_PASSWORD secret is not set"** — add the secret (step A6) and
  redeploy.
- **Vehicles list is empty / API errors** — schema not applied to the
  *remote* database; redo step 2 against `mayank-vehicle-point-db`.
- **Contact Us does nothing useful** — check Admin → Settings → WhatsApp
  number is 10 digits (or `91` + 10 digits).
