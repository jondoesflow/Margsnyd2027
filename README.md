# Group pre-orders (white-label)

One Netlify site serves every restaurant. A restaurant is data (a settings file and a menu in Netlify Blobs), not a new site, so adding one needs no code change and no deploy.

The journey:

1. The **manager** sends the lead booker a booking link, or puts the public venue link on their website.
2. The **lead booker** sets up the party and shares one party link (usually on WhatsApp).
3. Each **guest** picks their name and chooses their own food.
4. The lead booker checks everything and sends it. The **restaurant** gets one email with each person's order, kitchen totals per dish and the party total.

The original New Year's Day 2027 site is kept as it was at `/nyd2027/`.

---

## What a restaurant has to do

- Send four things once: the menu, a logo, brand colours (or a website link to take them from) and the email address for orders.
- Check and approve the menu once, on their manager page (about 15 minutes).
- Keep two links: the private **manager link** (bookmark it) and the public **venue link** (optional, for the website).

Day to day: when a group books, create a booking link on the manager page (about 30 seconds) or just send the venue link. Finished orders arrive by email, and the manager page lists every pre-order with a printable kitchen sheet.

## What Jon does for each new restaurant (about 30 minutes)

All of it happens on `/admin`, unlocked with the `ADMIN_KEY`.

1. **New venue**: name, address slug (e.g. `margheritas-deal`), tagline, order email, manager email, deadline (days before the booking), allergen wording. Creating it shows the manager link once.
2. **Branding**: main and accent colours, background, heading and body fonts (from a short approved list), logo upload. Check it with "Open public page".
3. **Menu**: paste the menu as JSON (format below), press "Check menu", then "Send to manager for approval". It appears on the manager page with an Approve button and an "Ask for changes" box. If the manager approved by email, use "Approve on the manager's behalf". It is recorded against the name you type.
4. **Links**: "Make link and email it to the manager" sends the welcome email with both links. Making a new manager link stops the old one working.
5. **Test booking**: start one from the public page, order as two guests, send it, check the email arrives, then delete it from the manager page.

---

## Set-up (once, for the whole platform)

Environment variables in Netlify (Site configuration → Environment variables):

| Variable | Required | What it is |
|---|---|---|
| `ADMIN_KEY` | Yes | Long random string. Unlocks `/admin`. |
| `EMAIL_API_KEY` | For email | A [Resend](https://resend.com) API key. Without it, emails are written to the function log and links are only shown on screen. |
| `EMAIL_FROM` | For email | Sending address on a domain verified in Resend, e.g. `orders@preorder.jondoesflow.com`. The restaurant's name is used as the sender name. |
| `ADMIN_EMAIL` | Optional | Where "ask for changes" messages from managers go. Also used as reply-to on the manager welcome email. |
| `SITE_URL` | Optional | Public address used in links, if different from the address the request came in on. |

Netlify Blobs needs no setup or key. Verifying the sending domain in Resend (SPF and DKIM records) is a one-off job that keeps email out of spam.

## Run it locally

```bash
npm install
npm install -g netlify-cli
printf 'ADMIN_KEY=test-admin-key\n' > .env
netlify dev --offline        # http://localhost:8888, local Blobs included
npm test                     # price and menu logic tests
npx tsc -p .                 # type-check the functions
```

Open `http://localhost:8888/admin`, create a venue, load "Margherita's sample" into the menu box, and send it for approval. Then open the manager link and approve it.

---

## How it's built

```
public/                      static pages (no framework, no build step)
  index.html                 landing page
  app.html + assets/app.js   one page for the venue, organiser, party and manager screens, chosen by URL
  admin.html + assets/admin.js   Jon's venue and menu editor
  assets/core.js             shared logic: menu format, validation, pricing, totals (used by browser AND server)
  assets/app.css             styles; venue branding overrides the CSS variables
  samples/margheritas-deal.menu.json   Margherita's full menu in the platform format
  nyd2027/                   the original New Year's Day site, unchanged
netlify/functions/
  venue.mts                  GET venue branding + approved menu, GET logo
  bookings.mts               create booking, read, edit, guests, submit, reopen
  manager.mts                manager page data, approve menu, booking links, delete
  admin.mts                  create and edit venues, logo, menus, manager links
  cleanup.mts                daily: delete bookings 30 days after their date
  reminders.mts              daily: remind lead bookers 3 days and 1 day before the deadline
lib/
  store.mts                  Netlify Blobs access and the key layout
  bookings.mts               booking creation, access roles, deadline rule
  email.mts                  Resend sending and the email templates
  util.mts                   keys, hashing, JSON responses, input cleaning
netlify.toml                 publish folder, URL rewrites (/v/*, /b/*, /p/*, /m/*, /admin), headers
```

### Links and access

| Link | Who | Can do |
|---|---|---|
| `/v/{venue}` | Anyone | Start a pre-order as lead booker |
| `/b/{booking}?k=…` | Lead booker | Edit details and names, choose for anyone, send, reopen before the deadline |
| `/p/{booking}?k=…` | The party | Pick a name, add their own name, choose food, mark finished |
| `/m/{venue}?k=…` | Manager | Approve the menu, create booking links, see, print and delete pre-orders |
| `/admin` + `ADMIN_KEY` | Jon | Venues, branding, menus, manager links |

- Every key is 144 random bits. The manager and lead keys are stored only as SHA-256 hashes, so reading the stored files doesn't give you working links. The party key is stored as-is, because the organiser page has to show it to share and it's shared on WhatsApp anyway. *This is a small change from the plan doc, where the party link was just the booking id.*
- A lost organiser or manager link can't be recovered, only replaced ("New organiser link" on the manager page, "Make new manager link" in admin).
- Guests can change orders until the lead booker sends it or the deadline passes. The lead booker can still edit after the deadline and can reopen a sent order until the deadline, which sends the restaurant an **amended** email.
- Prices are always recalculated on the server from the booking's own copy of the menu. Unknown dishes are dropped and quantities are capped at 20.
- Pages send `Referrer-Policy: no-referrer`, so links with keys don't leak to other sites. Private pages are `noindex`.
- Bookings are rate limited per IP (Netlify rate limiting), and the public form has a hidden honeypot field.

### Storage (Netlify Blobs, store `preorder`)

```
venues/{slug}/config.json             settings, branding, manager key hash, live and pending menu ids
venues/{slug}/logo                    logo image
venues/{slug}/menus/{menuId}.json     every menu version (status, approvedBy, approvedAt)
bookings/{id}/booking.json            details, deadline, status, lead key hash, party key, menu snapshot
bookings/{id}/guests/{guestId}.json   one file per guest, so guests never overwrite each other
by-venue/{slug}/{id}                  marker, so a venue's bookings can be listed
```

Each booking keeps a **snapshot** of the menu it started with, so a later menu change never alters an existing booking's prices.

### Menu format

```json
{
  "kind": "a-la-carte",
  "title": "Main menu",
  "sections": [
    { "title": "Starters", "note": "optional line under the heading", "items": [
      { "name": "Zuppa", "price": 7.70, "diet": ["vg"], "desc": "fresh vegetable soup & house bread" },
      { "name": "Calzone", "desc": "folded pizza", "options": [
        { "label": "Mista", "price": 16.50 }, { "label": "Vegetariana", "price": 15.50 } ] },
      { "name": "Swap to Gluten-free Base", "price": 1.70, "diet": ["gf"], "swap": true },
      { "name": "Seasonal special", "price": 12, "hidden": true }
    ] }
  ]
}
```

- `diet`: any of `v`, `vg`, `gf`, `df`.
- `options`: each option is ordered separately, with its own price.
- `swap`: an add-on shown with a "+" price, such as a gluten-free base. Guests say which dish it's for in their notes.
- `hidden`: kept in the menu but not orderable.
- Ids are generated from names if missing. Keep them stable between menu versions where you can.

### Emails

| Email | To | When |
|---|---|---|
| Your pre-order is set up | Lead booker | A booking is created with an email address (organiser link + party link) |
| Reminder | Lead booker | 3 days and 1 day before the deadline, if not sent |
| Pre-order / AMENDED pre-order | Restaurant (+ copy address) | On send; reply-to is the lead booker |
| Copy of your order | Lead booker | On send |
| Your pre-order pages | Manager | When Jon presses "email it to the manager" |
| Menu changes requested | `ADMIN_EMAIL` | Manager presses "Ask for changes" |

---

## Not built yet (later phases in the plan)

- **AI menu import** (PDF or photo to menu JSON through the Claude API). For now, menus are pasted as JSON.
- **Set menus** (choose one per course, price per head). Only à la carte menus for now; `kind` is ready for it.
- The 14 UK allergens per dish, manager self-service menu edits, custom domains, payments, per-guest links.

## Before the first real booking

- [ ] Set `ADMIN_KEY`, `EMAIL_API_KEY`, `EMAIL_FROM` and `ADMIN_EMAIL` in Netlify.
- [ ] Verify the sending domain in Resend.
- [ ] Deploy this branch to a **test site or deploy preview** and do the test booking above end to end, including real emails.
- [ ] Create Margherita's venue, load the sample menu, check it against the current printed menu, send it to Zak to approve.
- [ ] Check rate limiting is active on the team's plan.
- [ ] Update the privacy wording if needed: the form already tells lead bookers their details are deleted 30 days after the booking.
