// Jon's admin page: create venues, set branding, load and approve menus, issue manager links.
import { BODY_FONTS, HEADING_FONTS, normaliseMenu, slugify, validateMenu } from "./core.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
let KEY = sessionStorage.getItem("preorder-admin") || "";
let venues = [];
let current = null; // { venue, venueLink, pendingMenu, currentMenu } or "new"

async function api(method, url, data, raw) {
  const res = await fetch(url, {
    method,
    headers: raw ? { "content-type": raw.type, "x-admin-key": KEY } : { "content-type": "application/json", "x-admin-key": KEY },
    body: raw ? raw : data === undefined ? undefined : JSON.stringify(data)
  });
  let out = {};
  try { out = await res.json(); } catch {}
  if (!res.ok) {
    const e = new Error(out.error || "Error " + res.status);
    e.status = res.status; e.errors = out.errors;
    throw e;
  }
  return out;
}

function toast(msg, bad) {
  const t = $("toast");
  t.textContent = msg; t.classList.toggle("bad", !!bad); t.classList.add("show");
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("show"), bad ? 4000 : 2000);
}

function modal({ title, body, ok, cancel = "Cancel", onOk }) {
  const d = $("modal");
  $("modalTitle").textContent = title; $("modalBody").innerHTML = body;
  $("modalOk").textContent = ok; $("modalCancel").textContent = cancel;
  $("modalOk").onclick = () => { d.close(); onOk && onOk(); };
  $("modalCancel").onclick = () => d.close();
  d.showModal();
}

document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-copy]");
  if (b) navigator.clipboard.writeText(b.dataset.copy).then(() => toast("Copied"));
});

function loginScreen(msg) {
  $("logout").classList.add("hidden");
  $("main").innerHTML = `<form class="card" id="login" style="max-width:420px;margin:60px auto">
    <h2 class="h">Admin key</h2>${msg ? `<div class="banner bad" style="margin:0 0 12px">${esc(msg)}</div>` : ""}
    <input type="password" name="key" autocomplete="current-password" required aria-label="Admin key">
    <div class="actions"><button class="btn btn-primary" type="submit">Unlock</button></div>
    <p class="muted small">This is the ADMIN_KEY environment variable set in Netlify. It stays in this browser tab only.</p></form>`;
  $("login").addEventListener("submit", async (e) => {
    e.preventDefault();
    KEY = e.target.key.value.trim();
    sessionStorage.setItem("preorder-admin", KEY);
    start();
  });
}

async function start() {
  if (!KEY) return loginScreen();
  try {
    venues = (await api("GET", "/api/admin/venues")).venues;
  } catch (e) {
    KEY = ""; sessionStorage.removeItem("preorder-admin");
    return loginScreen(e.message);
  }
  $("logout").classList.remove("hidden");
  $("main").innerHTML = `<div class="layout"><aside><button class="btn btn-primary btn-small" id="newVenue" style="width:100%;margin-bottom:12px">+ New venue</button><ul class="venues" id="venueList"></ul></aside><section id="panel"></section></div>`;
  renderList();
  if (venues.length) openVenue(venues[0].slug); else newVenue();
  $("newVenue").onclick = newVenue;
}

$("logout").onclick = () => { KEY = ""; sessionStorage.removeItem("preorder-admin"); loginScreen(); };

function status(v) {
  if (v.menuId && v.pendingMenuId) return "Live · new menu awaiting approval";
  if (v.menuId) return "Live";
  if (v.pendingMenuId) return "Menu awaiting approval";
  return "Set-up: no menu yet";
}

function renderList() {
  const sel = current && current !== "new" ? current.venue.slug : null;
  $("venueList").innerHTML = venues.map((v) => `<li><button data-slug="${esc(v.slug)}" aria-pressed="${v.slug === sel}"><b>${esc(v.name)}</b><small>${esc(status(v))}</small></button></li>`).join("") || '<li class="muted small">No venues yet.</li>';
  $("venueList").onclick = (e) => { const b = e.target.closest("[data-slug]"); if (b) openVenue(b.dataset.slug); };
}

async function openVenue(slug) {
  current = await api("GET", `/api/admin/venues/${slug}`);
  renderList();
  renderPanel();
}

function newVenue() {
  current = "new";
  renderList();
  renderPanel();
}

function settingsForm(v) {
  const b = v.brand || {};
  const fontOpts = (list, sel) => list.map((f) => `<option ${f === sel ? "selected" : ""}>${esc(f)}</option>`).join("");
  return `<form id="settings" class="card">
    <h2 class="h">${v.slug ? "Settings" : "1. Create the venue"}</h2>
    <div class="form">
      <label class="field">Venue name<input type="text" name="name" value="${esc(v.name)}" required maxlength="80"></label>
      <label class="field">Address (slug)<span class="hint">${v.slug ? "Fixed once created" : "Used in the links, e.g. /v/margheritas-deal"}</span><input type="text" name="slug" value="${esc(v.slug || "")}" ${v.slug ? "disabled" : ""} pattern="[a-z0-9-]+" maxlength="48"></label>
      <label class="field">Tagline<span class="hint">Shown under the name, e.g. Italian · Deal</span><input type="text" name="tagline" value="${esc(v.tagline)}" maxlength="80"></label>
      <label class="field">Order email<span class="hint">Where finished pre-orders go</span><input type="email" name="orderEmail" value="${esc(v.orderEmail)}" required></label>
      <label class="field">Copy email (optional)<input type="email" name="ccEmail" value="${esc(v.ccEmail)}"></label>
      <label class="field">Manager email<span class="hint">For the welcome email with their links</span><input type="email" name="managerEmail" value="${esc(v.managerEmail)}"></label>
      <label class="field">Deadline<span class="hint">Days before the booking</span><input type="number" name="deadlineDays" min="0" max="60" value="${esc(v.deadlineDays ?? 7)}"></label>
      <label class="field full">Allergen wording<span class="hint">The restaurant’s own words, shown under every menu</span><textarea name="allergenNote" rows="3">${esc(v.allergenNote)}</textarea></label>
      <label class="field">Main colour<div class="swatches"><input type="color" name="primary" value="${esc(b.primary || "#d42a2f")}"></div></label>
      <label class="field">Accent colour<div class="swatches"><input type="color" name="accent" value="${esc(b.accent || "#2f8a3c")}"></div></label>
      <label class="field">Background<div class="swatches"><input type="color" name="background" value="${esc(b.background || "#fbf8f3")}"></div></label>
      <label class="field">Heading font<select name="headingFont">${fontOpts(HEADING_FONTS, b.headingFont)}</select></label>
      <label class="field">Body font<select name="bodyFont">${fontOpts(BODY_FONTS, b.bodyFont)}</select></label>
      ${v.slug ? `<label class="field">Logo<span class="hint">PNG, JPEG, WebP or SVG, under 1 MB</span><input type="file" name="logo" accept="image/png,image/jpeg,image/webp,image/svg+xml,image/gif"></label>
      ${v.hasLogo ? `<div class="field full"><img src="/api/venue/${esc(v.slug)}/logo?v=${v.logoVersion}" alt="Current logo" style="max-height:70px;max-width:240px;background:#fff;padding:6px;border:1px solid var(--line);border-radius:8px"></div>` : ""}` : ""}
    </div>
    <div class="actions"><button class="btn btn-primary" type="submit">${v.slug ? "Save settings" : "Create venue"}</button>${v.slug ? `<a class="btn btn-secondary" href="/v/${esc(v.slug)}" target="_blank" rel="noopener">Open public page</a>` : ""}</div>
  </form>`;
}

function renderPanel() {
  if (current === "new") {
    $("panel").innerHTML = settingsForm({ deadlineDays: 7, brand: {} });
    bindSettings(null);
    return;
  }
  const { venue: v, venueLink, pendingMenu: pm, currentMenu: cm } = current;
  $("panel").innerHTML = `
    ${settingsForm(v)}
    <div class="card"><h2 class="h">Menu</h2>
      ${cm ? `<p style="margin:0">Live menu <b>${esc(cm.id)}</b>, approved by ${esc(cm.approvedBy)} on ${esc(new Date(cm.approvedAt).toLocaleString("en-GB"))}.</p>` : '<p style="margin:0" class="muted">No live menu yet.</p>'}
      ${pm ? `<div class="banner ${pm.status === "changes requested" ? "bad" : "warn"}"><b>${esc(pm.status === "changes requested" ? "Changes requested" : "Awaiting the manager’s approval")}</b> (menu ${esc(pm.id)}).
        ${pm.changeRequest ? `<br>${esc(pm.changeRequest.by)} wrote: “${esc(pm.changeRequest.text)}”` : ""}</div>` : ""}
      <p class="muted small" style="margin-top:14px">Paste the menu as JSON (see README for the format), or load a starting point. Sending it for approval shows it on the manager page with an Approve button. Existing bookings keep the menu they started with.</p>
      <div class="actions" style="margin-top:6px">
        <button class="btn btn-secondary btn-small" data-load="sample">Load Margherita’s sample</button>
        ${pm ? '<button class="btn btn-secondary btn-small" data-load="pending">Load menu awaiting approval</button>' : ""}
        ${cm ? '<button class="btn btn-secondary btn-small" data-load="current">Load live menu</button>' : ""}
      </div>
      <textarea class="code" id="menuJson" spellcheck="false" placeholder='{ "kind": "a-la-carte", "sections": [ ... ] }' style="margin-top:12px"></textarea>
      <ul class="errors" id="menuErrors"></ul>
      <div class="actions">
        <button class="btn btn-secondary" id="checkMenu">Check menu</button>
        <button class="btn btn-primary" id="sendMenu">Send to manager for approval</button>
        <button class="btn btn-secondary" id="approveMenu">Approve on the manager’s behalf</button>
      </div>
    </div>
    <div class="card"><h2 class="h">Links</h2>
      <p style="margin:0"><b>Public venue link</b> (website and booking emails)</p>
      <div class="linkbox"><input type="text" readonly value="${esc(venueLink)}"><button class="btn btn-secondary btn-small" data-copy="${esc(venueLink)}">Copy</button></div>
      <p style="margin:16px 0 0"><b>Manager link</b>. Only its fingerprint is stored, so making a new one replaces the old one.</p>
      <div class="actions" style="margin-top:8px"><button class="btn btn-secondary" id="mgrLink">Make new manager link</button><button class="btn btn-primary" id="mgrEmail" ${v.managerEmail ? "" : "disabled title='Add a manager email first'"}>Make link and write the welcome email</button></div>
      <div id="mgrOut"></div>
    </div>`;
  bindSettings(v.slug);
  bindMenu(v.slug);
  $("mgrLink").onclick = () => managerLink(v.slug, false);
  $("mgrEmail").onclick = () => managerLink(v.slug, true);
}

// Ready-written welcome email for the manager, opened in Jon's own email app (no email service needed).
function welcomeMailto(v, r) {
  const body = `Hi,

Your group pre-order pages for ${v.name} are ready.

Your private manager page (bookmark it and don't share it):
${r.managerLink}

Use it to check and approve your menu, create booking links for lead bookers, and see and print every pre-order.

Public link for your website or booking emails, so lead bookers can start a pre-order themselves:
${r.venueLink}

Thanks,
Jon`;
  return "mailto:" + r.managerEmail + "?subject=" + encodeURIComponent("Your pre-order pages for " + v.name) + "&body=" + encodeURIComponent(body);
}

function showManagerLink(link, note) {
  $("mgrOut").innerHTML = `<div class="banner ok">${esc(note)}<div class="linkbox"><input type="text" readonly value="${esc(link)}"><button class="btn btn-secondary btn-small" data-copy="${esc(link)}">Copy</button><a class="btn btn-secondary btn-small" href="${esc(link)}" target="_blank" rel="noopener">Open</a></div></div>`;
}

async function managerLink(slug, sendEmail) {
  modal({ title: "Make a new manager link?", body: "<p>The manager’s current link will stop working.</p>", ok: "Make link", onOk: async () => {
    try {
      const r = await api("POST", `/api/admin/venues/${slug}/manager-link`, {});
      showManagerLink(r.managerLink, "New manager link:");
      if (sendEmail) window.location.href = welcomeMailto(current.venue, r);
    } catch (e) { toast(e.message, true); }
  } });
}

function bindSettings(slug) {
  const form = $("settings");
  form.name.addEventListener("input", () => { if (!slug) form.slug.value = slugify(form.name.value); });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(form).entries());
    const body = {
      name: f.name, tagline: f.tagline, orderEmail: f.orderEmail, ccEmail: f.ccEmail, managerEmail: f.managerEmail,
      deadlineDays: f.deadlineDays, allergenNote: f.allergenNote,
      brand: { primary: f.primary, accent: f.accent, background: f.background, headingFont: f.headingFont, bodyFont: f.bodyFont }
    };
    try {
      if (!slug) {
        body.slug = f.slug;
        const r = await api("POST", "/api/admin/venues", body);
        venues = (await api("GET", "/api/admin/venues")).venues;
        await openVenue(r.venue.slug);
        showManagerLink(r.managerLink, "Venue created. This is the manager link (shown once; you can make a new one any time):");
        toast("Venue created");
        return;
      }
      await api("PUT", `/api/admin/venues/${slug}`, body);
      const file = form.logo && form.logo.files[0];
      if (file) await api("PUT", `/api/admin/venues/${slug}/logo`, null, file);
      venues = (await api("GET", "/api/admin/venues")).venues;
      await openVenue(slug);
      toast("Saved");
    } catch (err) { toast(err.message, true); }
  });
}

function readMenu() {
  $("menuErrors").innerHTML = "";
  let menu;
  try { menu = JSON.parse($("menuJson").value); } catch (e) {
    $("menuErrors").innerHTML = `<li>That isn’t valid JSON: ${esc(e.message)}</li>`;
    return null;
  }
  const norm = normaliseMenu(menu);
  const errors = validateMenu(norm);
  if (errors.length) { $("menuErrors").innerHTML = errors.map((x) => `<li>${esc(x)}</li>`).join(""); return null; }
  return norm;
}

function bindMenu(slug) {
  $("panel").onclick = async (e) => {
    const l = e.target.closest("[data-load]");
    if (!l) return;
    let menu;
    if (l.dataset.load === "sample") menu = await (await fetch("/samples/margheritas-deal.menu.json")).json();
    if (l.dataset.load === "pending") menu = current.pendingMenu;
    if (l.dataset.load === "current") menu = current.currentMenu;
    const { id, status, createdAt, approvedAt, approvedBy, changeRequest, ...clean } = menu;
    $("menuJson").value = JSON.stringify(clean, null, 2);
    $("menuErrors").innerHTML = "";
  };
  $("checkMenu").onclick = () => {
    const m = readMenu();
    if (m) {
      const n = m.sections.reduce((s, x) => s + x.items.length, 0);
      toast(`Looks good: ${m.sections.length} sections, ${n} dishes`);
    }
  };
  const send = async (approveAs) => {
    const menu = readMenu();
    if (!menu) return;
    try {
      await api("POST", `/api/admin/venues/${slug}/menu`, { menu, approveAs });
      venues = (await api("GET", "/api/admin/venues")).venues;
      await openVenue(slug);
      toast(approveAs ? "Menu approved and live" : "Sent. It’s waiting on the manager page.");
    } catch (err) {
      if (err.errors) $("menuErrors").innerHTML = err.errors.map((x) => `<li>${esc(x)}</li>`).join("");
      toast(err.message, true);
    }
  };
  $("sendMenu").onclick = () => send(null);
  $("approveMenu").onclick = () => modal({
    title: "Approve on the manager’s behalf?",
    body: `<p>Only do this if the manager has approved this menu by email or in person. It’s recorded against the name you type.</p><input type="text" id="approveAs" placeholder="e.g. Zak, by email on 10 Feb" style="width:100%">`,
    ok: "Approve", onOk: () => { const who = document.getElementById("approveAs").value.trim(); if (!who) return toast("Please type who approved it", true); send(who); }
  });
}

start();
