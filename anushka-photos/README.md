# Anushka — Exclusive Photo Packs
Instagram bio link photo-selling site. Cloudflare Pages + Pages Functions + D1.
- Customer: choose pack, pay fixed-amount UPI QR, submit 12-digit UTR, photos unlock after admin approval (watermarked, no download button).
- Admin at /admin: approve/reject orders, add/edit packs (direct photo upload, price change updates QR amount), settings (UPI ID, site name, Telegram bot alert), CSV export.
- Telegram alert on new UTR if bot token + chat ID set in admin settings.
- ADMIN_PASSWORD is a Cloudflare secret; can be changed later in admin settings.
