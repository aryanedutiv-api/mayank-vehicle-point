# Mayank Vehicle Point (MVP)

**BUY • SELL • EXCHANGE** — a professional, simple, clean website for a
cars & bikes buy/sell/exchange business.

- Browse cars and bikes freely; **full details open for everyone —
  no customer login**.
- **No prices anywhere** — not in the database schema, not in the API, not in
  the UI. Customers talk to the business directly.
- **Contact Us** buttons redirect to the business WhatsApp
  (**+91 7880525654**, seeded by default) with a prefilled message.
- **Separate Admin Portal** (password-protected) to add / edit / mark sold /
  delete vehicles, view sell & exchange requests and edit settings (including the WhatsApp number).
- Sell / exchange request form for visitors.

## Stack

| Piece    | Choice                                              |
|----------|-----------------------------------------------------|
| Frontend | Static HTML/CSS/vanilla JS in `public/` (no build)  |
| API      | Cloudflare Pages Functions in `functions/api/`      |
| Database | Cloudflare D1 (SQLite), schema in `schema.sql`      |
| Hosting  | Cloudflare Pages, deployed from this GitHub repo    |

## Project layout

```
public/
  index.html      page shell (hero, listings, sell form, modals)
  admin.html      separate admin page, served at /admin
  admin.js        admin page logic
  styles.css      black / white / red MVP branding
  app.js          all frontend logic
  logo.svg        SVG recreation of the MVP logo (see "Logo" below)
functions/
  api/[[path]].js the whole JSON API (auth, vehicles, admin, settings)
schema.sql        D1 tables + default settings (WhatsApp seeded)
wrangler.toml     Pages + D1 binding config
DEPLOYMENT.md     exact deploy steps (GitHub → Cloudflare Pages + D1)
```

## Logo

`public/logo.svg` is a text/SVG recreation of the owner's MVP logo
(black background, white/red MVP monogram, "MAYANK VEHICLE POINT",
"BUY • SELL • EXCHANGE") so the repo stays text-only.

To use the original artwork: drop the logo PNG at **`public/logo.png`** and
change the three `<img src="/logo.svg">` references in `public/index.html`
to `/logo.png`.

## Local development

```bash
npm install                 # installs wrangler (dev only)
cp .dev.vars.example .dev.vars   # set a local ADMIN_PASSWORD
npm run db:schema:local     # create local D1 tables
npm run dev                 # wrangler pages dev public
```

Then open the printed local URL. Admin Portal: open **/admin** on the site
and login with the `ADMIN_PASSWORD` from `.dev.vars`.

## Deployment

See **[DEPLOYMENT.md](DEPLOYMENT.md)** — create the D1 database, apply
`schema.sql`, connect this repo to Cloudflare Pages, bind D1 as `DB`, and set
the `ADMIN_PASSWORD` secret.

## Notes

- Vehicle photos are added as **image URLs** in the Admin Portal (one per
  line). Host photos anywhere public (e.g. Cloudflare Images, R2 public
  bucket, or any image host) and paste the URLs.
- Customer PINs are stored salted + SHA-256 hashed; session tokens are stored
  hashed in D1. The admin password lives only in the `ADMIN_PASSWORD` secret.
- The WhatsApp number can be changed anytime in **Admin → Settings**; the
  seeded default is `917880525654`.
