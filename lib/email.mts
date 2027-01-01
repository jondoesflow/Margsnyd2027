// Sends email through Resend (https://resend.com). If EMAIL_API_KEY is not set,
// emails are written to the function log instead, so everything still works in
// development and the links are always shown on screen as well.

import { formatDate, formatTime, money, orderText } from "../public/assets/core.js";

type Mail = { to: string | string[]; subject: string; html: string; text: string; replyTo?: string; fromName?: string; cc?: string[] };

export async function sendEmail(m: Mail): Promise<{ sent: boolean; error?: string }> {
  const apiKey = process.env.EMAIL_API_KEY;
  const fromAddr = process.env.EMAIL_FROM;
  const to = (Array.isArray(m.to) ? m.to : [m.to]).filter(Boolean);
  if (!to.length) return { sent: false, error: "no recipient" };
  if (!apiKey || !fromAddr) {
    console.log(`[email not sent: EMAIL_API_KEY/EMAIL_FROM not set] to=${to.join(",")} subject="${m.subject}"\n${m.text}`);
    return { sent: false, error: "email not configured" };
  }
  const from = m.fromName ? `${m.fromName.replace(/[<>"]/g, "")} <${fromAddr}>` : fromAddr;
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({ from, to, cc: m.cc?.filter(Boolean), subject: m.subject, html: m.html, text: m.text, reply_to: m.replyTo || undefined })
    });
    if (!res.ok) {
      const err = await res.text();
      console.error("Email failed", res.status, err);
      return { sent: false, error: `email service said ${res.status}` };
    }
    return { sent: true };
  } catch (e: any) {
    console.error("Email failed", e);
    return { sent: false, error: "email service unreachable" };
  }
}

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

function frame(venue: any, inner: string) {
  const primary = venue.brand?.primary || "#d42a2f";
  return `<!doctype html><html><body style="margin:0;background:#f6f4f0;font-family:Arial,Helvetica,sans-serif;color:#1a1a1a">
<div style="max-width:620px;margin:0 auto;background:#fff;border-top:6px solid ${esc(primary)}">
<div style="padding:22px 26px 6px;font-size:22px;font-weight:bold">${esc(venue.name)}</div>
<div style="padding:6px 26px 26px;font-size:16px;line-height:1.5">${inner}</div>
</div></body></html>`;
}

function button(href: string, label: string, venue: any) {
  const primary = venue.brand?.primary || "#d42a2f";
  return `<p><a href="${esc(href)}" style="display:inline-block;background:${esc(primary)};color:#fff;text-decoration:none;padding:12px 22px;border-radius:999px;font-weight:bold">${esc(label)}</a></p>`;
}

function when(b: any) {
  return formatDate(b.date) + (b.time ? ", " + formatTime(b.time) : "");
}

export function leadWelcomeEmail(venue: any, b: any, leadLink: string, partyLink: string) {
  const text = `Hi ${b.leadName},

Your pre-order for ${b.partyName} at ${venue.name} on ${when(b)} is set up.

1. Share this party link with your guests (WhatsApp is easiest). Everyone picks their own food:
${partyLink}

2. Keep this private link for yourself. Use it to add names, check progress and send the order to ${venue.name}:
${leadLink}

Please send the order by ${formatDate(b.deadline)}.`;
  const html = frame(venue, `<p>Hi ${esc(b.leadName)},</p>
<p>Your pre-order for <b>${esc(b.partyName)}</b> on <b>${esc(when(b))}</b> is set up.</p>
<p><b>1. Share the party link with your guests.</b> WhatsApp is easiest. Everyone picks their own food.<br><a href="${esc(partyLink)}">${esc(partyLink)}</a></p>
<p><b>2. Keep your private organiser link.</b> Use it to add names, check progress and send the order.</p>
${button(leadLink, "Open my organiser page", venue)}
<p>Please send the order by <b>${esc(formatDate(b.deadline))}</b>.</p>`);
  return { subject: `Your pre-order at ${venue.name}: ${b.partyName}`, text, html };
}

export function orderEmail(venue: any, b: any, summary: any, managerHint: string) {
  const text = orderText(b, summary) + (managerHint ? `\n\nPrintable kitchen sheet: open your manager page.\n${managerHint}` : "");
  const people = summary.people.map((p: any) => `<tr><td colspan="2" style="padding:12px 0 4px;font-weight:bold;border-top:1px solid #eee">${esc(p.name)}</td><td style="padding:12px 0 4px;text-align:right;border-top:1px solid #eee">${money(p.total)}</td></tr>` +
    (p.lines.length ? p.lines.map((l: any) => `<tr><td style="padding:2px 8px 2px 0;vertical-align:top">${l.qty} ×</td><td style="padding:2px 0">${esc(l.title)} <span style="color:#888">· ${esc(l.section)}</span></td><td style="text-align:right;white-space:nowrap">${money(l.total)}</td></tr>`).join("")
      : `<tr><td></td><td style="color:#b00">Nothing chosen</td><td></td></tr>`) +
    (p.notes ? `<tr><td></td><td colspan="2" style="color:#555;font-style:italic">Notes: ${esc(p.notes)}</td></tr>` : "")).join("");
  const kitchen = summary.kitchen.map((k: any) => `<tr><td style="padding:2px 10px 2px 0;font-weight:bold">${k.qty}</td><td>${esc(k.title)}</td></tr>`).join("");
  const html = frame(venue, `${b.amended ? `<p style="background:#fff5e0;padding:10px;border-radius:6px"><b>This is an amended order.</b> It replaces the one sent earlier.</p>` : ""}
<p style="font-size:20px;margin:0"><b>${esc(b.partyName)}</b></p>
<p style="margin:4px 0 0">${esc(when(b))} · ${summary.people.length} guests</p>
<p style="margin:4px 0 0">Lead booker: ${esc(b.leadName)}${b.leadEmail ? ` · <a href="mailto:${esc(b.leadEmail)}">${esc(b.leadEmail)}</a>` : ""}${b.leadPhone ? ` · ${esc(b.leadPhone)}` : ""}</p>
${b.notes ? `<p style="margin:8px 0 0">Booking notes: ${esc(b.notes)}</p>` : ""}
<h3 style="margin:24px 0 6px">Kitchen totals</h3><table style="border-collapse:collapse">${kitchen || "<tr><td>No dishes chosen</td></tr>"}</table>
<h3 style="margin:24px 0 0">Each guest</h3><table style="border-collapse:collapse;width:100%">${people}</table>
<p style="font-size:20px;text-align:right;margin-top:16px"><b>Party total: ${money(summary.total)}</b></p>
<p style="color:#888;font-size:13px">Reply to this email to reach the lead booker. The full list and a printable kitchen sheet are on your manager page.</p>`);
  return { subject: `${b.amended ? "AMENDED pre-order" : "Pre-order"}: ${b.partyName}, ${when(b)}`, text, html };
}

export function leadCopyEmail(venue: any, b: any, summary: any, leadLink: string) {
  const text = `Thanks ${b.leadName}. Your pre-order has been sent to ${venue.name}. Here is a copy.\n\nIf something changes before ${formatDate(b.deadline)}, reopen it from your organiser page:\n${leadLink}\n\n` + orderText(b, summary);
  const html = frame(venue, `<p>Thanks ${esc(b.leadName)}. Your pre-order for <b>${esc(b.partyName)}</b> has been sent to ${esc(venue.name)}.</p>
<p>Party total: <b>${money(summary.total)}</b> for ${summary.people.length} guests.</p>
<p>If something changes before ${esc(formatDate(b.deadline))}, you can reopen the order from your organiser page.</p>
${button(leadLink, "Open my organiser page", venue)}
<pre style="white-space:pre-wrap;font-family:inherit;background:#faf8f4;padding:12px;border-radius:6px">${esc(orderText(b, summary))}</pre>`);
  return { subject: `Sent: your pre-order at ${venue.name}`, text, html };
}

export function reminderEmail(venue: any, b: any, summary: any, leadLink: string, daysLeft: number) {
  const waiting = summary.people.filter((p: any) => !p.done).map((p: any) => p.name);
  const lead = daysLeft <= 1 ? "The pre-order is due tomorrow." : `The pre-order is due in ${daysLeft} days.`;
  const how = leadLink ? "Check and send it here:\n" + leadLink : `Check and send it using the organiser link in the email "Your pre-order at ${venue.name}" we sent when you set it up.`;
  const text = `Hi ${b.leadName},\n\n${lead} ${waiting.length ? "Still to finish: " + waiting.join(", ") + "." : "Everyone has finished."}\n\n${how}`;
  const html = frame(venue, `<p>Hi ${esc(b.leadName)},</p><p>${esc(lead)} ${waiting.length ? "Still to finish: <b>" + esc(waiting.join(", ")) + "</b>." : "Everyone has finished."}</p>` +
    (leadLink ? button(leadLink, "Check and send", venue) : `<p>Check and send it using the organiser link in the email <b>“Your pre-order at ${esc(venue.name)}”</b> we sent when you set it up.</p>`));
  return { subject: `Reminder: pre-order for ${b.partyName} at ${venue.name}`, text, html };
}

export function managerLinkEmail(venue: any, managerLink: string, venueLink: string) {
  const text = `Hi,\n\nYour group pre-order pages for ${venue.name} are ready.\n\nYour private manager page (bookmark it, don't share it):\n${managerLink}\n\nUse it to check and approve your menu, create booking links for lead bookers, and see and print every pre-order.\n\nPublic link for your website or booking emails, so lead bookers can start a pre-order themselves:\n${venueLink}\n\nFinished pre-orders are emailed to ${venue.orderEmail}.`;
  const html = frame(venue, `<p>Your group pre-order pages for <b>${esc(venue.name)}</b> are ready.</p>
<p><b>Your private manager page.</b> Bookmark it and don't share it. Use it to check and approve your menu, create booking links for lead bookers, and see and print every pre-order.</p>
${button(managerLink, "Open my manager page", venue)}
<p><b>Public link</b> for your website or booking emails, so lead bookers can start a pre-order themselves:<br><a href="${esc(venueLink)}">${esc(venueLink)}</a></p>
<p>Finished pre-orders are emailed to ${esc(venue.orderEmail)}.</p>`);
  return { subject: `Your pre-order pages for ${venue.name}`, text, html };
}
