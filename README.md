# laarasclothing.in — Laara's Clothing by aRu

Static website for Laara's Studio, Bhiwani. Hosted on **Cloudflare Workers (static assets)**, connected to this repo; every push to `main` goes live in about a minute. Config: `wrangler.jsonc` (serves `site/`).

## Folders
- `site/` — the published website (Cloudflare Pages build output directory). No build step.
  - `index.html` home (English / Hindi) · `shop.html` styles, prices, cart and WhatsApp order · `contact`, `terms`, `privacy`, `refund`, `shipping` policy pages · `style.css` · `favicon.svg`
- `apps-script/Code.gs` — Google Apps Script that receives each website order, adds it to a Google Sheet and emails admin@laarasclothing.in. Not published on the site.

## Cloudflare Pages settings
- Framework preset: None · Build command: (empty) · Build output directory: `site` · Production branch: `main`

## Order flow
Customer ticks styles on `shop.html` → Place order → order saved to the Google Sheet (via `ORDER_ENDPOINT` in `shop.html`) and emailed to admin → thank-you screen with reference `LS-DDMM-XXXX` → WhatsApp opens with the order to +91 62800 80140.

## Prices
Final catalogue v4 (approved 3 Dec 2026), from the project doc `Laara_Catalogue_Price_List.md`. Edit `NECK`, `SLEEVE`, `BACK`, `LINING` and `CATS` in `site/shop.html`.

## Pictures
- `site/img/styles/<section>-<style-name>.webp`: style pictures cut from the catalogue v4 A4 PDF (file name = section prefix + style name in lower case with hyphens, e.g. `suit-anarkali-suit.webp`). `shop.html` finds each picture from the style name, so a renamed style needs its picture renamed too.
- `site/img/logo.png` (header), `site/img/logo-reversed.png` (footer / hero), `site/img/whatsapp-qr.png` (WhatsApp QR → wa.me/916280080140, the number link, which keeps working if the WhatsApp account is reset).
- `site/catalogue/Laaras_Catalogue_A4.pdf`: the downloadable catalogue.

## Partner sign-up and city switch (ready for the app launch)

- `site/partners/` is the partner hub; `site/partners/join.html?kind=tailor|designer|rider` is the same sign-up as the app (same steps, wording, checks and server calls: `registerPartner`, `registerRider`, DigiLocker/PAN, WhatsApp code login). Photos go to Firebase Storage like the app's.
- `site/cities.js` holds each city's public details; `site/city.js` fills every `data-cv` field and shows or hides `data-city-show="live|soon"` parts when the city is changed.
- `site/chat.js` is the live chat box (button on the public pages, the shop and /book/). It talks to the app's `liveChat` server function, so release server changes in the app repo first.
- After changing the app's rules, wording or city settings, run `node scripts/sync-from-app.mjs ../laarasclothing-app` and commit the result, so the website matches the app.
- `site/partners/fb.js` is a bundle of the Firebase web SDK (auth, functions, storage), firebase 12.7.0 built with esbuild.
