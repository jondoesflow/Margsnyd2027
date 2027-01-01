// One page, four screens, chosen by the URL:
//   /v/{venue}            public: a lead booker starts a group pre-order
//   /b/{booking}?k=...    lead booker (organiser): names, progress, food, check and send
//   /p/{booking}?k=...    party: each guest picks their own food
//   /m/{venue}?k=...      restaurant manager: approve menu, create links, see and print orders
import { DIETS, money, formatDate, formatTime, londonToday, daysBetween, lineIndex, summarise, orderText } from "./core.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const parts = location.pathname.split("/").filter(Boolean);
const KEY = new URLSearchParams(location.search).get("k") || "";

// ---------------------------------------------------------------- helpers

async function api(method, url, data) {
  const res = await fetch(url, {
    method,
    headers: { "content-type": "application/json", "x-key": KEY },
    body: data === undefined ? undefined : JSON.stringify(data)
  });
  let out = {};
  try { out = await res.json(); } catch {}
  if (!res.ok) {
    const e = new Error(out.error || "Something went wrong (" + res.status + ").");
    e.status = res.status;
    e.details = out.errors;
    throw e;
  }
  return out;
}

function toast(msg, bad) {
  const t = $("toast");
  t.textContent = msg;
  t.classList.toggle("bad", !!bad);
  t.classList.add("show");
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove("show"), bad ? 4000 : 2000);
}

function modal({ title, body, ok, cancel = "Cancel", onOk }) {
  const d = $("modal");
  $("modalTitle").textContent = title;
  $("modalBody").innerHTML = body;
  $("modalOk").textContent = ok;
  $("modalCancel").textContent = cancel;
  $("modalOk").onclick = () => { d.close(); onOk && onOk(); };
  $("modalCancel").onclick = () => d.close();
  if (d.showModal) d.showModal();
  else if (confirm(title)) onOk && onOk();
}

async function copy(text, msg = "Copied") {
  try {
    await navigator.clipboard.writeText(text);
    toast(msg);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); toast(msg); } catch { prompt("Copy this:", text); }
    ta.remove();
  }
}

// A link with Copy and WhatsApp buttons. `share` is the message sent with it.
function linkBox(link, share, extra = "") {
  const wa = "https://wa.me/?text=" + encodeURIComponent(share + "\n" + link);
  return `<div class="linkbox"><input type="text" readonly value="${esc(link)}" aria-label="Link" onclick="this.select()">
    <button class="btn btn-secondary btn-small" data-copy="${esc(link)}">Copy link</button>
    <a class="btn btn-accent btn-small" href="${esc(wa)}" target="_blank" rel="noopener">WhatsApp</a>${extra}</div>`;
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-copy]");
  if (b) copy(b.dataset.copy, "Link copied");
});

// Opens the person's own email app with a ready-written email. No email service, so no cost.
function mailtoHref(to, subject, body, cc) {
  const q = ["subject=" + encodeURIComponent(subject), "body=" + encodeURIComponent(body)];
  if (cc) q.unshift("cc=" + encodeURIComponent(cc));
  return "mailto:" + encodeURIComponent(to || "").replace(/%40/g, "@") + "?" + q.join("&");
}

function orderEmailFor(data) {
  const b = data.booking;
  const s = summarise(data.guests, b.menu);
  return {
    href: mailtoHref(data.venue.orderEmail, (b.amended ? "AMENDED pre-order: " : "Pre-order: ") + b.partyName + ", " + when(b).replace(" · ", ", "), orderText(b, s), data.venue.ccEmail),
    label: "Email the order to " + data.venue.name
  };
}

function fail(message) {
  $("hero").innerHTML = `<p class="wordmark" style="font-size:36px">Sorry</p>`;
  $("main").innerHTML = `<div class="banner bad" style="margin-top:30px">${esc(message)}</div>`;
}

// ---------------------------------------------------------------- theme

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(amt < 0 ? v * (1 + amt) : v + (255 - v) * amt))));
  return "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");
}

function applyTheme(venue) {
  const b = venue.brand || {};
  const r = document.documentElement.style;
  if (b.primary) { r.setProperty("--primary", b.primary); r.setProperty("--primary-dark", shade(b.primary, -0.15)); r.setProperty("--primary-soft", shade(b.primary, 0.9)); }
  if (b.accent) { r.setProperty("--accent", b.accent); r.setProperty("--accent-soft", shade(b.accent, 0.88)); r.setProperty("--accent-ink", shade(b.accent, -0.35)); }
  if (b.background) r.setProperty("--paper", b.background);
  const hf = b.headingFont || "Abril Fatface", bf = b.bodyFont || "Poppins";
  r.setProperty("--heading-font", `"${hf}", Georgia, serif`);
  r.setProperty("--body-font", `"${bf}", system-ui, sans-serif`);
  const fam = (f, w) => "family=" + f.replace(/ /g, "+") + (w ? ":wght@" + w : "");
  $("fontLink").href = "https://fonts.googleapis.com/css2?" + fam(hf) + "&" + fam(bf, "300;400;500;600") + "&display=swap";
}

function hero(venue, { title = "", meta = "", pill = "" } = {}) {
  applyTheme(venue);
  const logo = venue.hasLogo ? `<img class="logo" src="/api/venue/${esc(venue.slug)}/logo?v=${venue.logoVersion}" alt="${esc(venue.name)}">` : `<p class="wordmark">${esc(venue.name)}</p>`;
  $("hero").innerHTML = `${logo}${venue.tagline ? `<p class="tag">${esc(venue.tagline)}</p>` : '<div style="height:14px"></div>'}
    ${title ? `<h1 class="event">${esc(title)}</h1>` : ""}${meta ? `<p class="event-meta">${esc(meta)}</p>` : ""}${pill}`;
  document.title = (title ? title + " · " : "") + venue.name;
  $("footer").innerHTML = venue.allergenNote ? "" : "";
}

function when(b) {
  return formatDate(b.date) + (b.time ? " · " + formatTime(b.time) : "");
}

function deadlinePill(b, today) {
  if (b.status === "submitted") return `<div class="pill sent">Sent to the restaurant${b.submittedAt ? " on " + esc(new Date(b.submittedAt).toLocaleDateString("en-GB", { day: "numeric", month: "long" })) : ""}</div>`;
  const days = daysBetween(today, b.deadline);
  if (days < 0) return `<div class="pill late">The deadline (${esc(formatDate(b.deadline))}) has passed</div>`;
  if (days === 0) return `<div class="pill late">Last day! Please finish by the end of today</div>`;
  return `<div class="pill">Please choose by ${esc(formatDate(b.deadline))} (${days} day${days === 1 ? "" : "s"} to go)</div>`;
}

// ---------------------------------------------------------------- menu rendering

function badges(item) {
  return (item.diet || []).map((d) => `<span class="badge ${d}" title="${DIETS[d].name}">${DIETS[d].label}</span>`).join("");
}

// Renders the menu. qty(key) gives the current quantity for the person being served (or null for read-only).
function menuHTML(menu, { qty = null, filter = null } = {}) {
  const control = (key, title, n) => {
    if (!qty) return "";
    if (!n) return `<button class="add-btn" data-act="add" data-key="${esc(key)}" aria-label="Add ${esc(title)}">Add</button>`;
    return `<span class="stepper"><button data-act="dec" data-key="${esc(key)}" aria-label="Remove one ${esc(title)}">−</button><output>${n}</output><button data-act="inc" data-key="${esc(key)}" aria-label="Add another ${esc(title)}">+</button></span>`;
  };
  return menu.sections.map((sec) => {
    let shown = 0;
    const items = sec.items.filter((i) => !i.hidden).map((item) => {
      const diet = item.diet || [];
      const show = !filter || diet.includes(filter) || (filter === "v" && diet.includes("vg"));
      if (show) shown++;
      const base = sec.id + "/" + item.id;
      const keys = item.options ? item.options.map((o) => base + "/" + o.id) : [base];
      const selected = qty && keys.some((k) => qty(k) > 0);
      const prices = item.options ? [...new Set(item.options.map((o) => o.price.toFixed(2)))].join(" | ") : (item.swap ? "+" : "") + item.price.toFixed(2);
      let html = `<li class="item${selected ? " selected" : ""}${item.swap ? " swap" : ""}${show ? "" : " hidden"}"><div class="item-head"><div class="item-main">
        <div class="item-name">${esc(item.name)} ${badges(item)}</div>${item.desc ? `<div class="item-desc">${esc(item.desc)}</div>` : ""}</div>
        <div class="price">${prices}</div>`;
      if (!item.options) html += control(base, item.name, qty && qty(base)) + "</div>";
      else html += "</div><div class=\"opts\">" + item.options.map((o) => `<div class="opt"><span class="opt-label"><b>${esc(o.label)}</b> · ${money(o.price)}</span>${control(base + "/" + o.id, item.name + " " + o.label, qty && qty(base + "/" + o.id))}</div>`).join("") + "</div>";
      return html + "</li>";
    }).join("");
    return `<section class="menu-section${shown ? "" : " hidden"}" id="sec-${esc(sec.id)}"><h2>${esc(sec.title)}</h2>${sec.note ? `<p class="section-note">${esc(sec.note)}</p>` : ""}<ul class="items">${items}</ul></section>`;
  }).join("");
}

function legendHTML(venue) {
  return `<div class="legend">${Object.entries(DIETS).map(([k, d]) => `<span><span class="badge ${k}">${d.label}</span> ${d.name}</span>`).join("")}</div>
    <p class="allergy">${esc(venue.allergenNote || "Please tell the restaurant about any allergies or intolerances. Not all ingredients are listed on the menu.")}</p>`;
}

function reviewHTML(summary) {
  return summary.people.map((p) => `<div class="review-person"><h3><span>${esc(p.name)}${p.done ? ' <span class="small" style="color:var(--accent)">✓ finished</span>' : ""}</span><span class="sub">${money(p.total)}</span></h3>
    ${p.lines.length ? "<ul>" + p.lines.map((l) => `<li><span>${l.qty} × ${esc(l.title)}</span><span>${money(l.total)}</span></li>`).join("") + "</ul>" : '<div class="none">Nothing chosen yet</div>'}
    ${p.notes ? `<div class="pnotes">Notes: ${esc(p.notes)}</div>` : ""}</div>`).join("") +
    `<div class="grand"><span>Party total</span><span>${money(summary.total)}</span></div>`;
}

function kitchenHTML(summary) {
  if (!summary.kitchen.length) return '<p class="muted">No dishes chosen yet.</p>';
  return '<ul class="kitchen">' + summary.kitchen.map((k) => `<li><b>${k.qty}</b> ${esc(k.title)}</li>`).join("") + "</ul>";
}

// ---------------------------------------------------------------- ordering (shared by organiser and party screens)

// Keeps a list of guests, lets you switch between them and choose food, saving each guest as you go.
function Ordering(el, { booking, guests, editable, onChange }) {
  const menu = booking.menu;
  const idx = lineIndex(menu);
  let current = guests[0] && guests[0].id;
  let filter = null;
  const timers = {};
  let pending = 0;

  const guest = () => guests.find((g) => g.id === current);
  const count = (g) => Object.entries(g.items || {}).reduce((s, [k, q]) => s + (idx[k] ? q : 0), 0);

  function setState(text) { const s = el.querySelector(".save-state"); if (s) s.textContent = text; }

  function save(g) {
    clearTimeout(timers[g.id]);
    pending++;
    setState("Saving…");
    timers[g.id] = setTimeout(async () => {
      try {
        const { guest: saved } = await api("PUT", `/api/bookings/${booking.id}/guests/${g.id}`, { items: g.items, notes: g.notes, done: g.done });
        g.items = saved.items;
        setState("Saved");
      } catch (e) {
        setState("Not saved");
        toast(e.message, true);
      } finally {
        pending--;
      }
    }, 450);
  }

  function render() {
    const g = guest();
    el.innerHTML = `<div class="sticky"><div class="wrap" style="padding:0">
        <div class="people" role="group" aria-label="Who are you choosing for?">${guests.map((p) => {
          const c = count(p);
          return `<button class="person-btn" data-person="${p.id}" aria-pressed="${p.id === current}">${esc(p.name)}${p.done ? '<span class="tick" aria-label="finished">✓</span>' : ""}${c ? `<span class="count" aria-label="${c} items">${c}</span>` : ""}</button>`;
        }).join("")}</div>
        <nav class="sections" aria-label="Menu sections">${menu.sections.map((s) => `<a href="#sec-${esc(s.id)}">${esc(s.title)}</a>`).join("")}</nav>
      </div></div>
      ${g ? `<div class="ordering-row"><p class="ordering-for">Choosing for <b>${esc(g.name)}</b></p><span class="save-state"></span></div>` : '<p class="ordering-for" style="margin-top:18px">Add a name to start choosing.</p>'}
      <div class="filters"><span>Show only:</span>${["v", "vg", "gf"].map((d) => `<button class="filter" data-diet="${d}" aria-pressed="${filter === d}"><span class="badge ${d}">${DIETS[d].label}</span> ${DIETS[d].name}</button>`).join("")}</div>
      <div class="menu ${editable && g ? "" : "locked"}">${menuHTML(menu, { qty: g ? (k) => (g.items || {})[k] || 0 : null, filter })}</div>
      ${g ? `<div class="card" style="margin-top:28px"><label class="field" for="gNotes">Notes for ${esc(g.name)}<span class="hint">Allergies, which dish a swap is for, anything the restaurant should know.</span></label>
        <textarea id="gNotes" ${editable ? "" : "disabled"} placeholder="e.g. Gluten-free base on my Margherita, please">${esc(g.notes || "")}</textarea></div>
      <div class="card done-box"><div><b>${esc(g.name)}</b>: ${count(g)} item${count(g) === 1 ? "" : "s"}, ${money(Object.entries(g.items || {}).reduce((s, [k, q]) => s + (idx[k] ? q * idx[k].price : 0), 0))}<br><span class="muted small">${g.done ? "Marked as finished. You can still make changes until the deadline." : "Mark as finished when this person has chosen."}</span></div>
        ${editable ? `<button class="btn ${g.done ? "btn-secondary" : "btn-accent"}" data-done>${g.done ? "Not finished yet" : "✓ " + esc(g.name) + " has finished"}</button>` : ""}</div>` : ""}`;
  }

  el.addEventListener("click", (e) => {
    const p = e.target.closest("[data-person]");
    if (p) {
      current = p.dataset.person;
      render();
      el.querySelector(".ordering-row, .ordering-for")?.scrollIntoView({ behavior: "smooth", block: "start" });
      onChange && onChange("switch");
      return;
    }
    const f = e.target.closest(".filter");
    if (f) { filter = filter === f.dataset.diet ? null : f.dataset.diet; render(); return; }
    const g = guest();
    if (!g || !editable) return;
    const b = e.target.closest("button[data-act]");
    if (b) {
      const k = b.dataset.key, act = b.dataset.act;
      g.items = g.items || {};
      g.items[k] = (g.items[k] || 0) + (act === "dec" ? -1 : 1);
      if (g.items[k] <= 0) delete g.items[k];
      save(g);
      render();
      setState("Saving…");
      if (act === "add") toast("Added for " + g.name);
      (el.querySelector(`button[data-key="${CSS.escape(k)}"][data-act="${act === "add" ? "inc" : act}"]`) || el.querySelector(`button[data-key="${CSS.escape(k)}"]`))?.focus({ preventScroll: true });
      onChange && onChange("items");
      return;
    }
    if (e.target.closest("[data-done]")) {
      g.done = !g.done;
      save(g);
      render();
      if (g.done) toast("Thanks, " + g.name + " is finished");
      onChange && onChange("done");
    }
  });
  el.addEventListener("input", (e) => {
    if (e.target.id !== "gNotes") return;
    const g = guest();
    g.notes = e.target.value;
    save(g);
    onChange && onChange("notes");
  });

  render();
  return {
    render,
    select(id) { current = id; render(); },
    current: () => current,
    setGuests(list) { guests = list; if (!guests.some((g) => g.id === current)) current = guests[0] && guests[0].id; render(); },
    setEditable(v) { editable = v; render(); },
    busy: () => pending > 0
  };
}

function bar(sum, label, href) {
  $("barSum").innerHTML = sum;
  $("barBtn").textContent = label;
  $("barBtn").href = href;
  $("bottombar").classList.add("show");
}

// ---------------------------------------------------------------- screen: venue (public start page)

async function venueScreen(slug) {
  const { venue, menu } = await api("GET", `/api/venue/${encodeURIComponent(slug)}`);
  hero(venue, { title: "Group pre-order", meta: "Order your party’s food before you arrive" });
  if (!venue.live || !menu) {
    $("main").innerHTML = `<div class="banner warn" style="margin-top:30px">${esc(venue.name)} isn’t taking group pre-orders online yet. Please contact the restaurant directly.</div>`;
    return;
  }
  const today = londonToday();
  $("main").innerHTML = `
    <section class="step"><h2 class="step-title"><span class="step-num">1</span> How it works</h2>
      <div class="card"><ol style="margin:0;padding-left:20px">
        <li>Tell us about your booking. You’ll get two links.</li>
        <li>Share the <b>party link</b> with your guests. Everyone picks their own food from the menu.</li>
        <li>Use your <b>organiser link</b> to check everyone has chosen, then send the order to ${esc(venue.name)}.</li>
      </ol><p class="muted small" style="margin:10px 0 0">No accounts or passwords. Please book your table with the restaurant first.</p></div>
    </section>
    <section class="step" id="startStep"><h2 class="step-title"><span class="step-num">2</span> Your booking</h2>
      <form class="card" id="startForm" novalidate>
        <div class="form">
          <label class="field">Booking date<input type="date" name="date" min="${today}" required></label>
          <label class="field">Time<input type="time" name="time" step="900"></label>
          <label class="field full">Party name<span class="hint">For example “Sarah’s 40th” or “Smith family lunch”</span><input type="text" name="partyName" maxlength="80"></label>
          <label class="field">Your name<input type="text" name="leadName" autocomplete="name" required maxlength="80"></label>
          <label class="field">Your email<span class="hint">So the restaurant can contact you</span><input type="email" name="leadEmail" autocomplete="email" required></label>
          <label class="field">Your phone (optional)<input type="tel" name="leadPhone" autocomplete="tel" maxlength="30"></label>
          <label class="field full">Guest names (optional)<span class="hint">One per line. Guests can also add their own name.</span><textarea name="guestNames" rows="4"></textarea></label>
          <label class="field full">Anything the restaurant should know (optional)<textarea name="notes" rows="2" maxlength="500"></textarea></label>
          <label class="hp" aria-hidden="true">Website<input type="text" name="website" tabindex="-1" autocomplete="off"></label>
        </div>
        <div class="actions"><button class="btn btn-primary" type="submit">Start pre-order</button></div>
        <p class="muted small">We use your details only for this pre-order. They’re deleted 30 days after your booking.</p>
      </form>
    </section>`;
  $("startForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const data = Object.fromEntries(f.entries());
    data.venue = slug;
    data.guestNames = String(data.guestNames || "").split(/\n|,/).map((s) => s.trim()).filter(Boolean);
    const btn = e.target.querySelector("button[type=submit]");
    btn.disabled = true; btn.textContent = "Setting up…";
    try {
      const r = await api("POST", "/api/bookings", data);
      remember(r.leadLink, data.partyName || data.leadName + "’s party", data.date);
      $("startStep").innerHTML = `<h2 class="step-title"><span class="step-num">✓</span> You’re all set</h2>
        <div class="card"><h3>1. Share the party link with your guests</h3><p class="muted" style="margin:0">Everyone uses it to choose their own food.</p>
          ${linkBox(r.partyLink, `Please choose your food for ${data.partyName || "our booking"} at ${venue.name}:`)}</div>
        <div class="card"><h3>2. Keep your organiser link</h3><p class="muted" style="margin:0">It’s private to you. Use it to check progress and send the order. <b>Save it now</b>: email it to yourself, or bookmark the page it opens.</p>
          <div class="linkbox"><input type="text" readonly value="${esc(r.leadLink)}" onclick="this.select()"><button class="btn btn-secondary btn-small" data-copy="${esc(r.leadLink)}">Copy link</button></div>
          <div class="actions"><a class="btn btn-primary" href="${esc(r.leadLink)}">Open my organiser page</a>
            <a class="btn btn-secondary" href="${esc(mailtoHref(data.leadEmail, "My pre-order links: " + venue.name, "My private organiser link (keep this to myself):\n" + r.leadLink + "\n\nParty link to share with guests:\n" + r.partyLink))}">Email the links to me</a></div></div>`;
      $("startStep").scrollIntoView({ behavior: "smooth" });
    } catch (err) {
      toast(err.message, true);
      btn.disabled = false; btn.textContent = "Start pre-order";
    }
  });
}

function remember(leadLink, name, date) {
  try {
    const list = JSON.parse(localStorage.getItem("preorder-mine") || "[]").filter((x) => x.link !== leadLink);
    list.unshift({ link: leadLink, name, date });
    localStorage.setItem("preorder-mine", JSON.stringify(list.slice(0, 10)));
  } catch {}
}

// ---------------------------------------------------------------- screen: organiser (lead booker)

async function leadScreen(id) {
  let data = await api("GET", `/api/bookings/${encodeURIComponent(id)}`);
  if (data.role !== "lead") { location.replace(`/p/${id}?k=${encodeURIComponent(KEY)}`); return; }
  remember(location.href, data.booking.partyName, data.booking.date);
  let ordering;

  function open() { return data.booking.status === "open"; }

  function renderTop() {
    const b = data.booking;
    hero(data.venue, { title: b.partyName, meta: when(b), pill: deadlinePill(b, data.today) });
  }

  function renderGuests() {
    const s = summarise(data.guests, data.booking.menu);
    const pct = data.guests.length ? Math.round((s.doneCount / data.guests.length) * 100) : 0;
    $("guestsCard").innerHTML = `<p style="margin:0"><b>${s.doneCount} of ${data.guests.length}</b> ${data.guests.length === 1 ? "person has" : "people have"} finished choosing.</p>
      <div class="progress" aria-hidden="true"><div style="width:${pct}%"></div></div>
      <ul class="guest-list">${s.people.map((p) => `<li><span><b>${esc(p.name)}</b><br><span class="status${p.done ? " done" : ""}">${p.done ? "✓ Finished" : p.count ? p.count + " item" + (p.count === 1 ? "" : "s") + " so far" : "Nothing chosen yet"}</span></span>
        <span style="display:flex;gap:4px;flex-wrap:wrap;justify-content:flex-end"><button class="btn btn-secondary btn-small" data-choose="${p.id}">Choose food</button>${open() ? `<button class="icon-btn" data-remove="${p.id}" aria-label="Remove ${esc(p.name)}">Remove</button>` : ""}</span></li>`).join("")}</ul>
      ${open() ? `<form class="add-row" id="addGuest"><input type="text" name="name" placeholder="Add a name" maxlength="60" aria-label="Name to add"><button class="btn btn-secondary btn-small" type="submit">Add</button></form>` : ""}`;
  }

  function renderReview() {
    const s = summarise(data.guests, data.booking.menu);
    const b = data.booking;
    $("reviewCard").innerHTML = reviewHTML(s) +
      `<details style="margin-top:12px"><summary>Kitchen totals (what the restaurant sees)</summary>${kitchenHTML(s)}</details>` +
      (open()
        ? `<div class="actions"><button class="btn btn-primary" id="submitBtn">Send pre-order to ${esc(data.venue.name)}</button><button class="btn btn-secondary" id="copyBtn">Copy order</button></div>
           <p class="muted small">Sending saves the order for ${esc(data.venue.name)} and then opens a ready-written email in your email app. Once sent, your guests can’t make changes. You can reopen it until ${esc(formatDate(b.deadline))} if something changes.</p>`
        : `<div class="banner ok"><b>Sent to ${esc(data.venue.name)}.</b> ${b.amended ? "This was an amended order. " : ""}${daysBetween(data.today, b.deadline) >= 0 ? "Need to change something? You can reopen it until " + esc(formatDate(b.deadline)) + "." : "The deadline has passed, so please contact the restaurant for any changes."}</div>
           <div class="actions"><a class="btn btn-primary" href="${esc(orderEmailFor(data).href)}">${esc(orderEmailFor(data).label)}</a>${daysBetween(data.today, b.deadline) >= 0 ? '<button class="btn btn-secondary" id="reopenBtn">Reopen for changes</button>' : ""}<button class="btn btn-secondary" id="copyBtn">Copy order</button></div>
           <p class="muted small">${esc(data.venue.name)} can already see your order on their system. The email gives them a copy in their inbox too: it opens in your own email app, so just press send. If nothing opens, use “Copy order” and paste it into an email to ${esc(data.venue.orderEmail)}.</p>`);
    bar(`<b>${money(s.total)}</b><br>${s.doneCount}/${s.people.length} finished · ${esc(b.partyName)}`, open() ? "Check & send" : "See order", "#review");
  }

  function renderDetails() {
    const b = data.booking;
    $("detailsCard").innerHTML = `<details><summary style="cursor:pointer;font-weight:500">Booking details</summary>
      <form class="form" id="detailsForm" style="margin-top:14px">
        <label class="field full">Party name<input type="text" name="partyName" value="${esc(b.partyName)}" maxlength="80"></label>
        <label class="field">Date<input type="date" name="date" value="${esc(b.date)}" min="${data.today}"></label>
        <label class="field">Time<input type="time" name="time" value="${esc(b.time)}"></label>
        <label class="field">Organiser name<input type="text" name="leadName" value="${esc(b.leadName)}" maxlength="80"></label>
        <label class="field">Email<input type="email" name="leadEmail" value="${esc(b.leadEmail)}"></label>
        <label class="field">Phone<input type="tel" name="leadPhone" value="${esc(b.leadPhone)}" maxlength="30"></label>
        <label class="field full">Notes for the restaurant<textarea name="notes" maxlength="500">${esc(b.notes)}</textarea></label>
        <div class="full"><button class="btn btn-secondary" type="submit" ${open() ? "" : "disabled"}>Save details</button> ${open() ? "" : '<span class="muted small">Reopen the pre-order to change these.</span>'}</div>
      </form></details>`;
  }

  function renderAll() {
    renderTop(); renderGuests(); renderReview(); renderDetails();
    ordering.setGuests(data.guests);
    ordering.setEditable(open());
  }

  $("main").innerHTML = `
    <div class="banner info">This is your private organiser page. <b>Bookmark it</b> so you can come back. Don’t share this link: share the party link below instead.</div>
    <section class="step"><h2 class="step-title"><span class="step-num">1</span> Share the party link</h2>
      <div class="card"><p style="margin:0">Send this to everyone coming. They pick their name and choose their own food.</p>
      ${linkBox(data.partyLink, `Please choose your food for ${data.booking.partyName} at ${data.venue.name} by ${formatDate(data.booking.deadline)}:`)}</div>
    </section>
    <section class="step"><h2 class="step-title"><span class="step-num">2</span> Who’s coming</h2><div class="card" id="guestsCard"></div></section>
    <section class="step" style="padding-bottom:0"><h2 class="step-title" id="chooseTitle"><span class="step-num">3</span> Choose food</h2>
      <p class="muted" style="margin:0">You can choose for anyone, for example if someone doesn’t use WhatsApp.</p></section>
    <div id="ordering"></div>
    ${legendHTML(data.venue)}
    <section class="step" id="review"><h2 class="step-title"><span class="step-num">4</span> Check and send</h2><div class="card" id="reviewCard"></div></section>
    <section class="step"><div class="card" id="detailsCard"></div></section>`;

  ordering = Ordering($("ordering"), { booking: data.booking, guests: data.guests, editable: open(), onChange: (why) => { if (why !== "switch") { renderGuests(); renderReview(); } } });
  renderAll();

  async function refresh() {
    if (ordering.busy()) return;
    try { data = await api("GET", `/api/bookings/${id}`); renderAll(); } catch {}
  }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") refresh(); });

  $("main").addEventListener("click", async (e) => {
    const choose = e.target.closest("[data-choose]");
    if (choose) { ordering.select(choose.dataset.choose); $("chooseTitle").scrollIntoView({ behavior: "smooth" }); return; }
    const rm = e.target.closest("[data-remove]");
    if (rm) {
      const g = data.guests.find((x) => x.id === rm.dataset.remove);
      modal({ title: `Remove ${g.name}?`, body: `<p>Their food choices will be deleted too.</p>`, ok: "Remove", cancel: "Keep", onOk: async () => {
        try { await api("DELETE", `/api/bookings/${id}/guests/${g.id}`); data.guests = data.guests.filter((x) => x.id !== g.id); renderAll(); toast(g.name + " removed"); } catch (err) { toast(err.message, true); }
      } });
      return;
    }
    if (e.target.id === "copyBtn") { copy(orderText(data.booking, summarise(data.guests, data.booking.menu)), "Order copied"); return; }
    if (e.target.id === "reopenBtn") {
      try { data = await api("POST", `/api/bookings/${id}/reopen`); renderAll(); toast("Reopened. Guests can make changes again."); } catch (err) { toast(err.message, true); }
      return;
    }
    if (e.target.id === "submitBtn") {
      const s = summarise(data.guests, data.booking.menu);
      const empty = s.people.filter((p) => !p.count).map((p) => p.name);
      const notDone = s.people.filter((p) => p.count && !p.done).map((p) => p.name);
      const send = async () => {
        e.target.disabled = true; e.target.textContent = "Sending…";
        try {
          const r = await api("POST", `/api/bookings/${id}/submit`);
          data = r; renderAll();
          toast("Sent to " + data.venue.name + ". Now press send in your email app.");
          $("review").scrollIntoView({ behavior: "smooth" });
          window.location.href = orderEmailFor(data).href;
        } catch (err) { toast(err.message, true); e.target.disabled = false; e.target.textContent = "Send pre-order to " + data.venue.name; }
      };
      let body = "";
      if (empty.length) body += `<p>Nothing chosen for:</p><ul>${empty.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>`;
      if (notDone.length) body += `<p>Not marked as finished:</p><ul>${notDone.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>`;
      modal({
        title: empty.length || notDone.length ? "Not everyone has finished" : `Send to ${data.venue.name}?`,
        body: body + `<p>Party total <b>${money(s.total)}</b> for ${s.people.length} ${s.people.length === 1 ? "person" : "people"}. Guests can’t make changes after this.</p>`,
        ok: empty.length || notDone.length ? "Send anyway" : "Send now", cancel: "Go back", onOk: send
      });
    }
  });
  $("main").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (e.target.id === "addGuest") {
      const name = e.target.name.value.trim();
      if (!name) return;
      try {
        const { guest } = await api("POST", `/api/bookings/${id}/guests`, { name });
        data.guests.push(guest); renderAll(); toast(name + " added");
      } catch (err) { toast(err.message, true); }
    }
    if (e.target.id === "detailsForm") {
      try { data = await api("PATCH", `/api/bookings/${id}`, Object.fromEntries(new FormData(e.target).entries())); renderAll(); toast("Details saved"); } catch (err) { toast(err.message, true); }
    }
  });
}

// ---------------------------------------------------------------- screen: party (guests)

async function partyScreen(id) {
  let data = await api("GET", `/api/bookings/${encodeURIComponent(id)}`);
  if (data.role === "lead") { location.replace(`/b/${id}?k=${encodeURIComponent(KEY)}`); return; }
  const b = data.booking;
  const storeKey = "preorder-me-" + id;
  const locked = () => data.booking.status !== "open" || daysBetween(data.today, data.booking.deadline) < 0;
  hero(data.venue, { title: b.partyName, meta: when(b), pill: deadlinePill(b, data.today) });

  $("main").innerHTML = `
    ${data.booking.status !== "open" ? `<div class="banner ok"><b>${esc(b.leadName)} has sent this pre-order to ${esc(data.venue.name)}.</b> If you need to change something, ask them to reopen it.</div>`
      : locked() ? `<div class="banner warn">The deadline has passed. Please ask ${esc(b.leadName)} if you need to change anything.</div>` : ""}
    <section class="step"><h2 class="step-title"><span class="step-num">1</span> Who are you?</h2>
      <div class="card"><p style="margin:0 0 10px" class="muted">Tap your name. Choosing for someone else too, like a child? Tap their name afterwards.</p>
        <div id="names" style="display:flex;flex-wrap:wrap;gap:8px"></div>
        ${locked() ? "" : `<form class="add-row" id="addMe"><input type="text" name="name" placeholder="Not on the list? Type your name" maxlength="60" aria-label="Your name"><button class="btn btn-secondary btn-small" type="submit">Add me</button></form>`}
      </div></section>
    <section class="step" style="padding-bottom:0" id="chooseStep"><h2 class="step-title"><span class="step-num">2</span> Choose your food</h2>
      <p class="muted" style="margin:0">Your choices save automatically. You can come back and change them until ${esc(formatDate(b.deadline))}.</p></section>
    <div id="ordering"></div>
    ${legendHTML(data.venue)}
    <section class="step" id="review"><h2 class="step-title"><span class="step-num">3</span> The whole party</h2>
      <div class="card" id="partyCard"></div></section>`;

  let ordering;
  function renderNames() {
    const cur = ordering.current();
    $("names").innerHTML = data.guests.map((g) => `<button class="person-btn" data-me="${g.id}" aria-pressed="${g.id === cur}">${esc(g.name)}${g.done ? '<span class="tick">✓</span>' : ""}</button>`).join("") || '<span class="muted">No names yet. Add yours below.</span>';
  }
  function renderParty() {
    const s = summarise(data.guests, data.booking.menu);
    $("partyCard").innerHTML = `<p style="margin:0"><b>${s.doneCount} of ${s.people.length}</b> finished. ${esc(b.leadName)} will send the order to ${esc(data.venue.name)} when everyone has chosen.</p>` + reviewHTML(s);
    const g = data.guests.find((x) => x.id === ordering.current());
    if (g) {
      const mine = s.people.find((p) => p.id === g.id);
      bar(`<b>${money(mine.total)}</b><br>${esc(g.name)} · ${mine.count} item${mine.count === 1 ? "" : "s"}`, "See the party", "#review");
    }
  }
  ordering = Ordering($("ordering"), { booking: data.booking, guests: data.guests, editable: !locked(), onChange: () => { renderNames(); renderParty(); if (ordering.current()) try { localStorage.setItem(storeKey, ordering.current()); } catch {} } });
  try { const me = localStorage.getItem(storeKey); if (me && data.guests.some((g) => g.id === me)) ordering.select(me); } catch {}
  renderNames(); renderParty();

  $("main").addEventListener("click", (e) => {
    const me = e.target.closest("[data-me]");
    if (!me) return;
    ordering.select(me.dataset.me);
    try { localStorage.setItem(storeKey, me.dataset.me); } catch {}
    renderNames(); renderParty();
    $("chooseStep").scrollIntoView({ behavior: "smooth" });
  });
  $("main").addEventListener("submit", async (e) => {
    if (e.target.id !== "addMe") return;
    e.preventDefault();
    const name = e.target.name.value.trim();
    if (!name) return;
    try {
      const { guest } = await api("POST", `/api/bookings/${id}/guests`, { name });
      data.guests.push(guest);
      ordering.setGuests(data.guests);
      ordering.select(guest.id);
      try { localStorage.setItem(storeKey, guest.id); } catch {}
      e.target.reset(); renderNames(); renderParty();
      $("chooseStep").scrollIntoView({ behavior: "smooth" });
    } catch (err) { toast(err.message, true); }
  });
  document.addEventListener("visibilitychange", async () => {
    if (document.visibilityState !== "visible" || ordering.busy()) return;
    try { data = await api("GET", `/api/bookings/${id}`); ordering.setGuests(data.guests); ordering.setEditable(!locked()); renderNames(); renderParty(); } catch {}
  });
}

// ---------------------------------------------------------------- screen: manager

async function managerScreen(slug) {
  let data = await api("GET", `/api/manager/${encodeURIComponent(slug)}`);
  let openId = null;
  hero(data.venue, { title: "Manager page", meta: "Group pre-orders" });

  function render() {
    const v = data.venue;
    const pm = data.pendingMenu;
    const upcoming = data.bookings.filter((b) => !b.past), past = data.bookings.filter((b) => b.past);
    $("main").innerHTML = `
      <div class="banner info">This is your private manager page. <b>Bookmark it.</b> Anyone with this link can see your pre-orders, so don’t share it.</div>
      ${pm ? `<section class="step"><h2 class="step-title"><span class="step-num">!</span> Check and approve your menu</h2>
        <div class="card">${pm.status === "changes requested"
          ? `<div class="banner warn" style="margin-top:0">You asked for changes on ${esc(new Date(pm.changeRequest.at).toLocaleDateString("en-GB"))}. A corrected menu will be sent to you here.</div>`
          : `<p style="margin-top:0">This is exactly what guests will see. Please check dish names, prices and the V, VG, GF and DF symbols. ${data.currentMenu ? "It will replace your current menu for new bookings." : "Pre-orders can start once you approve it."}</p>`}
          <details ${pm.status === "changes requested" ? "" : "open"}><summary style="cursor:pointer;font-weight:500">Show the menu</summary>${menuHTML(pm)}${legendHTML(v)}</details>
          ${pm.status === "changes requested" ? "" : `<form id="approveForm" class="form" style="margin-top:18px">
            <label class="field">Your name<input type="text" name="name" required maxlength="80" autocomplete="name"></label>
            <label class="field full">Anything wrong? (only if asking for changes)<textarea name="text" rows="3" placeholder="e.g. Calamari is now £8.90. Gnocchi isn’t vegan."></textarea></label>
            <div class="full actions" style="margin-top:0"><button class="btn btn-primary" type="submit" name="act" value="approve">Approve menu</button><button class="btn btn-secondary" type="submit" name="act" value="changes">Ask for changes</button></div>
          </form>`}</div></section>` : ""}
      ${!v.live && !pm ? `<div class="banner warn">Your menu hasn’t been set up yet, so pre-orders can’t start.</div>` : ""}
      ${v.live ? `<section class="step"><h2 class="step-title"><span class="step-num">1</span> Send a lead booker their link</h2>
        <form class="card" id="newBooking"><p style="margin-top:0" class="muted">When a group books, fill this in and send them the organiser link. Add their email to get a ready-written email to send from your own email app.</p>
          <div class="form">
            <label class="field">Lead booker’s name<input type="text" name="leadName" required maxlength="80"></label>
            <label class="field">Their email (optional)<input type="email" name="leadEmail"></label>
            <label class="field">Their phone (optional)<input type="tel" name="leadPhone" maxlength="30"></label>
            <label class="field">Date<input type="date" name="date" min="${data.today}" required></label>
            <label class="field">Time<input type="time" name="time" step="900"></label>
            <label class="field">Party size<input type="number" name="size" min="1" max="60"></label>
            <label class="field full">Party name (optional)<input type="text" name="partyName" maxlength="80" placeholder="e.g. Smith family lunch"></label>
            <label class="field full">Notes (optional)<textarea name="notes" rows="2" maxlength="500"></textarea></label>
          </div>
          <div class="actions"><button class="btn btn-primary" type="submit">Create links</button></div>
        </form><div id="newResult"></div>
        <div class="card" style="margin-top:14px"><h3>Your public pre-order link</h3><p class="muted" style="margin:0">Put this on your website or in booking confirmations. Lead bookers can start a pre-order themselves.</p>
          <div class="linkbox"><input type="text" readonly value="${esc(data.venueLink)}" onclick="this.select()"><button class="btn btn-secondary btn-small" data-copy="${esc(data.venueLink)}">Copy link</button></div></div>
      </section>` : ""}
      <section class="step"><h2 class="step-title"><span class="step-num">${v.live ? 2 : 1}</span> Pre-orders</h2>
        <div class="card">${data.bookings.length ? table(upcoming, "Coming up") + (past.length ? table(past, "Past (deleted 30 days after the booking)") : "") : '<p class="muted" style="margin:0">No pre-orders yet.</p>'}</div>
        <div id="detail"></div>
      </section>
      <p class="muted small" style="margin-top:24px">${data.currentMenu ? `Live menu approved by ${esc(data.currentMenu.approvedBy)} on ${esc(new Date(data.currentMenu.approvedAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }))}. ` : ""}Orders are emailed to ${esc(v.orderEmail)}${v.ccEmail ? " and " + esc(v.ccEmail) : ""}.</p>`;
  }

  function table(rows, caption) {
    if (!rows.length) return "";
    return `<h3 style="margin-top:6px">${esc(caption)}</h3><table class="bookings"><thead><tr><th>Date</th><th>Party</th><th>Status</th><th>Guests</th><th>Total</th><th></th></tr></thead><tbody>` +
      rows.map((b) => `<tr class="${b.past ? "past" : ""}"><td>${esc(formatDate(b.date).replace(/ \d{4}$/, ""))}${b.time ? "<br>" + esc(formatTime(b.time)) : ""}</td>
        <td><b>${esc(b.partyName)}</b><br><span class="small muted">${esc(b.leadName)}${b.leadPhone ? " · " + esc(b.leadPhone) : ""}</span></td>
        <td>${b.status === "submitted" ? `<span class="status-tag ${b.amended ? "amended" : "submitted"}">${b.amended ? "Amended" : "Received"}</span>` : `<span class="status-tag open">Choosing</span><br><span class="small muted">due ${esc(formatDate(b.deadline).replace(/ \d{4}$/, ""))}</span>`}</td>
        <td>${b.done}/${b.guests} done${b.size ? `<br><span class="small muted">booked for ${b.size}</span>` : ""}</td>
        <td>${money(b.total)}</td>
        <td><button class="btn btn-secondary btn-small" data-view="${b.id}">View</button></td></tr>`).join("") + "</tbody></table>";
  }

  async function showDetail(id) {
    openId = id;
    const d = await api("GET", `/api/manager/${slug}/bookings/${id}`);
    const b = d.booking, s = d.summary;
    $("detail").innerHTML = `<div class="card" style="margin-top:14px" id="detailCard">
      <h3 style="font-size:22px">${esc(b.partyName)}</h3>
      <p style="margin:0">${esc(when(b))} · ${s.people.length} guests · organiser ${esc(b.leadName)}${b.leadEmail ? ` · <a href="mailto:${esc(b.leadEmail)}">${esc(b.leadEmail)}</a>` : ""}${b.leadPhone ? " · " + esc(b.leadPhone) : ""}</p>
      ${b.notes ? `<p class="muted">Notes: ${esc(b.notes)}</p>` : ""}
      ${b.status === "open" ? `<div class="banner warn">Still choosing: ${s.doneCount} of ${s.people.length} finished. Due ${esc(formatDate(b.deadline))}.</div>` : `<div class="banner ok">${b.amended ? "Amended order received" : "Order received"} ${esc(new Date(b.submittedAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }))}.</div>`}
      <h3 style="margin-top:18px">Kitchen totals</h3>${kitchenHTML(s)}
      <h3 style="margin-top:18px">Each guest</h3>${reviewHTML(s)}
      <div class="actions"><button class="btn btn-primary" data-print>Print kitchen sheet</button><button class="btn btn-secondary" data-copyorder>Copy order</button>
        <button class="btn btn-secondary" data-relink="${b.id}">New organiser link</button><button class="btn btn-danger" data-delete="${b.id}">Delete</button></div>
      <p class="muted small">Party link for guests: <a href="${esc(d.partyLink)}" target="_blank" rel="noopener">open</a> · <button class="icon-btn" style="color:var(--primary)" data-copy="${esc(d.partyLink)}">copy</button></p>
    </div>`;
    $("detail")._order = { b, s };
    $("detail").scrollIntoView({ behavior: "smooth" });
  }

  render();

  $("main").addEventListener("click", async (e) => {
    const view = e.target.closest("[data-view]");
    if (view) { try { await showDetail(view.dataset.view); } catch (err) { toast(err.message, true); } return; }
    if (e.target.closest("[data-print]")) {
      const { b, s } = $("detail")._order;
      $("printArea").innerHTML = `<div class="card"><h2 style="margin:0">${esc(data.venue.name)}: ${esc(b.partyName)}</h2><p>${esc(when(b))} · ${s.people.length} guests · ${esc(b.leadName)}${b.leadPhone ? " · " + esc(b.leadPhone) : ""}</p>${b.notes ? `<p>Notes: ${esc(b.notes)}</p>` : ""}
        <h3>Kitchen totals</h3>${kitchenHTML(s)}<h3>Each guest</h3>${reviewHTML(s)}</div>`;
      document.body.classList.add("printing");
      window.print();
      setTimeout(() => document.body.classList.remove("printing"), 500);
      return;
    }
    if (e.target.closest("[data-copyorder]")) { const { b, s } = $("detail")._order; copy(orderText(b, s), "Order copied"); return; }
    const relink = e.target.closest("[data-relink]");
    if (relink) {
      modal({ title: "Make a new organiser link?", body: "<p>Use this if the lead booker has lost their link. Their old link will stop working.</p>", ok: "Make new link", onOk: async () => {
        try {
          const r = await api("POST", `/api/manager/${slug}/bookings/${relink.dataset.relink}/lead-link`);
          $("detailCard").insertAdjacentHTML("beforeend", `<div class="banner ok"><b>New organiser link.</b> Send it to the lead booker:${linkBox(r.leadLink, `Here’s your organiser link for your pre-order at ${data.venue.name}:`)}</div>`);
        } catch (err) { toast(err.message, true); }
      } });
      return;
    }
    const delb = e.target.closest("[data-delete]");
    if (delb) {
      modal({ title: "Delete this pre-order?", body: "<p>This deletes the booking and every guest’s choices. It can’t be undone.</p>", ok: "Delete", cancel: "Keep it", onOk: async () => {
        try {
          await api("DELETE", `/api/manager/${slug}/bookings/${delb.dataset.delete}`);
          data = await api("GET", `/api/manager/${slug}`); openId = null; render(); toast("Deleted");
        } catch (err) { toast(err.message, true); }
      } });
    }
  });

  $("main").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (e.target.id === "approveForm") {
      const act = e.submitter && e.submitter.value;
      const f = Object.fromEntries(new FormData(e.target).entries());
      if (!f.name.trim()) { toast("Please type your name", true); return; }
      if (act === "changes" && !f.text.trim()) { toast("Please say what needs changing", true); return; }
      try {
        await api("POST", `/api/manager/${slug}/menu/${act}`, f);
        data = await api("GET", `/api/manager/${slug}`); render();
        toast(act === "approve" ? "Menu approved. You can start taking pre-orders." : "Thanks. Your changes have been sent.");
      } catch (err) { toast(err.message, true); }
    }
    if (e.target.id === "newBooking") {
      const f = Object.fromEntries(new FormData(e.target).entries());
      const btn = e.target.querySelector("button[type=submit]");
      btn.disabled = true;
      try {
        const r = await api("POST", `/api/manager/${slug}/bookings`, f);
        const party = f.partyName || f.leadName + "’s party";
        $("newResult").innerHTML = `<div class="card" style="margin-top:14px"><h3>Links for ${esc(party)}</h3>
          <p style="margin:0">Send the organiser link to the lead booker by email, WhatsApp or text:</p>
          <p style="margin:12px 0 0"><b>Organiser link</b> (for ${esc(f.leadName)} only)</p>${linkBox(r.leadLink, `Here’s your link to organise your party’s pre-order at ${data.venue.name}:`, f.leadEmail ? ` <a class="btn btn-secondary btn-small" href="mailto:${esc(f.leadEmail)}?subject=${encodeURIComponent("Your pre-order at " + data.venue.name)}&body=${encodeURIComponent("Hi " + f.leadName + ",\n\nHere's your link to organise your party's pre-order:\n" + r.leadLink + "\n\nIt has a party link you can share with your guests.")}">Email</a>` : "")}
          <p style="margin:12px 0 0"><b>Party link</b> (the organiser shares this with guests)</p>${linkBox(r.partyLink, `Please choose your food for ${party} at ${data.venue.name}:`)}</div>`;
        e.target.reset();
        data = await api("GET", `/api/manager/${slug}`);
        const keep = $("newResult").innerHTML; render(); $("newResult").innerHTML = keep;
        $("newResult").scrollIntoView({ behavior: "smooth" });
      } catch (err) { toast(err.message, true); }
      btn.disabled = false;
    }
  });
}

// ---------------------------------------------------------------- start

const screens = { v: venueScreen, b: leadScreen, p: partyScreen, m: managerScreen };
const screen = screens[parts[0]];
if (!screen || !parts[1]) fail("This link doesn’t look right.");
else screen(decodeURIComponent(parts[1])).catch((e) => fail(e.message));
