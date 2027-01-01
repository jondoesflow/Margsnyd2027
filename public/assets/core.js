// Shared logic used by both the browser pages and the Netlify Functions.
// No DOM, no Node APIs: plain ES module. Keep it that way so the server and
// the browser always calculate prices the same way.

export const DIETS = {
  v: { label: "V", name: "Vegetarian" },
  vg: { label: "VG", name: "Vegan" },
  gf: { label: "GF", name: "Gluten-free" },
  df: { label: "DF", name: "Dairy-free" }
};

export const HEADING_FONTS = ["Abril Fatface", "Playfair Display", "Lora", "Oswald", "Poppins", "Montserrat", "Merriweather", "Bebas Neue"];
export const BODY_FONTS = ["Poppins", "Inter", "Lato", "Open Sans", "Source Sans 3", "Nunito"];

export function money(n) {
  return "£" + (Math.round(n * 100) / 100).toFixed(2);
}

export function slugify(s) {
  return String(s || "")
    .toLowerCase()
    .normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/['’]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

// ---------- Dates (all booking dates are UK local dates, YYYY-MM-DD) ----------

export function londonToday(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

export function daysBetween(fromStr, toStr) {
  const a = Date.parse(fromStr + "T00:00:00Z");
  const b = Date.parse(toStr + "T00:00:00Z");
  return Math.round((b - a) / 86400000);
}

export function formatDate(dateStr) {
  if (!isDate(dateStr)) return "";
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(Date.UTC(y, m - 1, d))).replace(",", "");
}

export function formatTime(t) {
  if (!/^\d{2}:\d{2}$/.test(t || "")) return "";
  let [h, m] = t.split(":").map(Number);
  const suffix = h >= 12 ? "pm" : "am";
  if (h === 12 && m === 0) return "12 noon";
  h = h % 12 || 12;
  return h + (m ? ":" + String(m).padStart(2, "0") : "") + suffix;
}

export function isDate(s) {
  return /^\d{4}-\d{2}-\d{2}$/.test(s || "") && !Number.isNaN(Date.parse(s + "T00:00:00Z"));
}

// Guests can change orders up to and including the deadline date (UK time).
export function pastDeadline(booking, now = new Date()) {
  return !!booking.deadline && londonToday(now) > booking.deadline;
}

// ---------- Menus ----------
// Menu format:
// { kind: "a-la-carte", title, sections: [ { id, title, note?, items: [
//     { id, name, price, desc?, diet?: ["v","vg","gf","df"], options?: [{ id, label, price }], swap?: true, hidden?: true }
// ] } ] }

export function normaliseMenu(menu) {
  const m = JSON.parse(JSON.stringify(menu || {}));
  m.kind = m.kind || "a-la-carte";
  m.sections = Array.isArray(m.sections) ? m.sections : [];
  const secIds = new Set();
  m.sections.forEach((sec) => {
    sec.id = uniqueId(slugify(sec.id || sec.title) || "section", secIds);
    sec.items = Array.isArray(sec.items) ? sec.items : [];
    const itemIds = new Set();
    sec.items.forEach((item) => {
      item.id = uniqueId(slugify(item.id || item.name) || "item", itemIds);
      if (item.price !== undefined) item.price = Number(item.price);
      item.diet = Array.isArray(item.diet) ? item.diet.filter((d) => DIETS[d]) : [];
      if (Array.isArray(item.options) && item.options.length) {
        const optIds = new Set();
        item.options.forEach((o) => {
          o.id = uniqueId(slugify(o.id || o.label) || "option", optIds);
          o.price = Number(o.price);
        });
      } else delete item.options;
    });
  });
  return m;
}

function uniqueId(base, used) {
  let id = base, n = 2;
  while (used.has(id)) id = base + "-" + n++;
  used.add(id);
  return id;
}

// Returns a list of human-readable problems. Empty list means the menu is usable.
export function validateMenu(menu) {
  const errors = [];
  if (!menu || typeof menu !== "object") return ["The menu is not a JSON object."];
  if (menu.kind && menu.kind !== "a-la-carte") errors.push('Only "a-la-carte" menus are supported so far.');
  if (!Array.isArray(menu.sections) || !menu.sections.length) errors.push("The menu needs at least one section.");
  (menu.sections || []).forEach((sec, si) => {
    const where = 'Section "' + (sec.title || si + 1) + '"';
    if (!sec.title) errors.push(where + " has no title.");
    if (!Array.isArray(sec.items) || !sec.items.length) errors.push(where + " has no dishes.");
    (sec.items || []).forEach((item, ii) => {
      const w = where + ', dish "' + (item.name || ii + 1) + '"';
      if (!item.name) errors.push(w + " has no name.");
      const hasOpts = Array.isArray(item.options) && item.options.length;
      if (!hasOpts && !validPrice(item.price)) errors.push(w + " needs a price of 0 or more.");
      if (hasOpts) item.options.forEach((o) => {
        if (!o.label) errors.push(w + " has an option without a label.");
        if (!validPrice(o.price)) errors.push(w + ', option "' + (o.label || "?") + '" needs a price.');
      });
      (item.diet || []).forEach((d) => { if (!DIETS[d]) errors.push(w + ' has an unknown diet tag "' + d + '".'); });
    });
  });
  return errors;
}

function validPrice(p) {
  const n = Number(p);
  return p !== null && p !== "" && Number.isFinite(n) && n >= 0 && n < 10000;
}

// Every orderable line in a menu, keyed "section/item" or "section/item/option".
export function lineIndex(menu) {
  const idx = {};
  (menu.sections || []).forEach((sec) => {
    (sec.items || []).forEach((item) => {
      if (item.hidden) return;
      const base = sec.id + "/" + item.id;
      if (item.options && item.options.length) {
        item.options.forEach((o) => {
          idx[base + "/" + o.id] = { key: base + "/" + o.id, section: sec.title, name: item.name, option: o.label, title: item.name + " (" + o.label + ")", price: o.price, swap: !!item.swap };
        });
      } else {
        idx[base] = { key: base, section: sec.title, name: item.name, option: null, title: item.name, price: item.price, swap: !!item.swap };
      }
    });
  });
  return idx;
}

// Cleans a guest's items against the menu: drops unknown lines and silly quantities.
export function cleanItems(items, menu) {
  const idx = lineIndex(menu);
  const out = {};
  Object.entries(items || {}).forEach(([k, q]) => {
    const n = Math.floor(Number(q));
    if (idx[k] && n > 0) out[k] = Math.min(n, 20);
  });
  return out;
}

export function priceGuest(guest, menu, idx = lineIndex(menu)) {
  const lines = Object.entries(guest.items || {})
    .filter(([k, q]) => idx[k] && q > 0)
    .map(([k, q]) => ({ key: k, title: idx[k].title, section: idx[k].section, qty: q, unit: idx[k].price, total: round2(q * idx[k].price) }));
  const total = round2(lines.reduce((s, l) => s + l.total, 0));
  const count = lines.reduce((s, l) => s + l.qty, 0);
  return { lines, total, count };
}

// Whole-party summary: per guest, kitchen totals per dish, party total.
export function summarise(guests, menu) {
  const idx = lineIndex(menu);
  const people = guests.map((g) => ({ id: g.id, name: g.name, notes: (g.notes || "").trim(), done: !!g.done, ...priceGuest(g, menu, idx) }));
  const kitchen = {};
  people.forEach((p) => p.lines.forEach((l) => {
    const k = kitchen[l.key] || (kitchen[l.key] = { key: l.key, title: l.title, section: l.section, qty: 0 });
    k.qty += l.qty;
  }));
  const order = Object.keys(idx);
  const kitchenList = Object.values(kitchen).sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  return {
    people,
    kitchen: kitchenList,
    total: round2(people.reduce((s, p) => s + p.total, 0)),
    count: people.reduce((s, p) => s + p.count, 0),
    doneCount: people.filter((p) => p.done).length
  };
}

export function round2(n) {
  return Math.round(n * 100) / 100;
}

// Plain-text version of an order, used in emails and the "copy" button.
export function orderText(booking, summary) {
  const out = [];
  out.push((booking.amended ? "AMENDED " : "") + "PRE-ORDER: " + booking.partyName);
  out.push(booking.venueName + " · " + formatDate(booking.date) + (booking.time ? " · " + formatTime(booking.time) : ""));
  out.push("Lead booker: " + booking.leadName + (booking.leadEmail ? " <" + booking.leadEmail + ">" : "") + (booking.leadPhone ? " · " + booking.leadPhone : ""));
  out.push("Guests: " + summary.people.length);
  if (booking.notes) out.push("Booking notes: " + booking.notes);
  out.push("");
  summary.people.forEach((p) => {
    out.push(p.name.toUpperCase());
    if (!p.lines.length) out.push("  (nothing chosen)");
    p.lines.forEach((l) => out.push("  " + l.qty + " x " + l.title + " [" + l.section + "]  " + money(l.total)));
    if (p.notes) out.push("  Notes: " + p.notes);
    out.push("  Subtotal: " + money(p.total));
    out.push("");
  });
  out.push("KITCHEN TOTALS");
  summary.kitchen.forEach((k) => out.push("  " + k.qty + " x " + k.title));
  out.push("");
  out.push("PARTY TOTAL: " + money(summary.total));
  return out.join("\n");
}
