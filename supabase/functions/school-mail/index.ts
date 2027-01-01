// Schola's function "school-mail" for Supabase: sends the school's emails.
//
// MADE BY scripts/gen-mail-function.mjs from src/server/schoolMail.ts and the
// files it uses. Change those, not this file.
//
// How to install it, and the secrets it needs (MAIL_USER, MAIL_PASSWORD,
// MAIL_HOST): docs/SUPABASE-SETUP.md, Part 4b. Nothing is sent until an
// administrator switches sending on in Schola, under Settings -> Email.
//
// @ts-nocheck
// src/server/schoolMail.entry.ts
import { createClient } from "npm:@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@11.4.1";

// src/server/keys.ts
function projectKey(env2, list, older) {
  try {
    const keys = JSON.parse(env2(list) ?? "{}");
    const key = keys.default ?? Object.values(keys)[0];
    if (typeof key === "string" && key) return key;
  } catch {
  }
  return env2(older) ?? "";
}

// src/core/errors.ts
var DomainError = class extends Error {
  code;
  details;
  constructor(code, message, details) {
    super(message);
    this.name = "DomainError";
    this.code = code;
    this.details = details;
  }
};
var StorageError = class extends Error {
  code;
  key;
  /** True when undoing a half-finished save also failed (data may be inconsistent). */
  rollbackFailed = false;
  constructor(code, message, key) {
    super(message);
    this.name = "StorageError";
    this.code = code;
    this.key = key;
  }
};
var NotFoundError = class extends Error {
  collection;
  id;
  constructor(collection, id) {
    super(`No ${collection} record with id ${id}.`);
    this.name = "NotFoundError";
    this.collection = collection;
    this.id = id;
  }
};
var ConflictError = class extends Error {
  collection;
  id;
  expectedVersion;
  actualVersion;
  constructor(collection, id, expectedVersion, actualVersion) {
    super("Someone else changed this record while you were editing it. Nothing was saved; reload and try again.");
    this.name = "ConflictError";
    this.collection = collection;
    this.id = id;
    this.expectedVersion = expectedVersion;
    this.actualVersion = actualVersion;
  }
};
var PermissionError = class extends Error {
  permission;
  constructor(message = "Your account is not allowed to do that. Nothing was saved.", permission) {
    super(message);
    this.name = "PermissionError";
    this.permission = permission;
  }
};
var ValidationError = class extends Error {
  fields;
  constructor(message, fields = {}) {
    super(message);
    this.name = "ValidationError";
    this.fields = fields;
  }
};

// src/core/mail/links.ts
var LEAVE_PATH = "leave-list";
function siteAddress(url) {
  try {
    const u = new URL((url ?? "").trim());
    if (u.protocol !== "https:" || /^(localhost|127\.|\[|0\.0\.0\.0)/i.test(u.host)) return null;
    return `${u.origin}${u.pathname}`;
  } catch {
    return null;
  }
}
var leaveLink = (siteUrl, token) => `${siteUrl}#/${LEAVE_PATH}/${encodeURIComponent(token)}`;

// src/core/text.ts
function normalizeEmail(email) {
  return String(email ?? "").trim().toLowerCase();
}
function phoneDigits(phone) {
  const d = String(phone ?? "").replace(/\D/g, "");
  return d.length === 11 && d.startsWith("1") ? d.slice(1) : d;
}
function formatPhone(phone) {
  const d = phoneDigits(phone);
  if (d.length !== 10) return String(phone ?? "").trim();
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
}
function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email ?? "").trim());
}
function isISODate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  return isRealDate(y, m, d);
}
function isRealDate(year, month, day) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  const dt = new Date(year, month - 1, day);
  return dt.getFullYear() === year && dt.getMonth() === month - 1 && dt.getDate() === day;
}

// src/core/people.ts
function personName(p) {
  return `${p.firstName} ${p.lastName}`.replace(/\s+/g, " ").trim();
}

// src/core/schedule.ts
var DAY = 864e5;
var MAX_SESSIONS = 200;
function toDayNumber(d) {
  const [y, m, dd] = d.split("-").map(Number);
  return Math.floor(Date.UTC(y, m - 1, dd) / DAY);
}
function fromDayNumber(n) {
  return new Date(n * DAY).toISOString().slice(0, 10);
}
function addDays(d, days) {
  return fromDayNumber(toDayNumber(d) + days);
}
function weekdayOf(d) {
  return new Date(toDayNumber(d) * DAY).getUTCDay();
}
function nthWeekdayOfMonth(year, month, weekday, ordinal) {
  if (ordinal === -1) {
    const last = new Date(Date.UTC(year, month, 0));
    const back = (last.getUTCDay() - weekday + 7) % 7;
    return fromDayNumber(Math.floor(last.getTime() / DAY) - back);
  }
  const first = new Date(Date.UTC(year, month - 1, 1));
  const fwd = (weekday - first.getUTCDay() + 7) % 7;
  return fromDayNumber(Math.floor(first.getTime() / DAY) + fwd + (ordinal - 1) * 7);
}
function sessionDates(schedule, range = {}) {
  const all = allDates(schedule);
  return all.filter((d) => (!range.from || d >= range.from) && (!range.to || d <= range.to));
}
function allDates(s) {
  switch (s.kind) {
    case "tba":
      return [];
    case "single":
      return [s.date];
    case "dates":
      return [...new Set(s.dates)].sort();
    case "weekly": {
      const out = [];
      const skip = new Set(s.skipDates);
      const step = 7 * Math.max(1, Math.floor(s.everyNWeeks || 1));
      const limit = s.count ?? MAX_SESSIONS;
      for (let d = s.firstDate, guard = 0; out.length < limit && guard < MAX_SESSIONS * 4; d = addDays(d, step), guard++) {
        if (s.until && d > s.until) break;
        if (!skip.has(d)) out.push(d);
      }
      return out;
    }
    case "monthly": {
      const out = [];
      const skip = new Set(s.skipDates);
      const weekday = weekdayOf(s.firstDate);
      let [y, m] = s.firstDate.split("-").map(Number);
      const limit = s.count ?? MAX_SESSIONS;
      for (let guard = 0; out.length < limit && guard < MAX_SESSIONS * 2; guard++) {
        const d = nthWeekdayOfMonth(y, m, weekday, s.ordinal);
        if (s.until && d > s.until) break;
        if (d >= s.firstDate && !skip.has(d)) out.push(d);
        m += 1;
        if (m > 12) {
          m = 1;
          y += 1;
        }
      }
      return out;
    }
  }
}
function weekContaining(date, weekStartsOn = 0) {
  const back = (weekdayOf(date) - weekStartsOn + 7) % 7;
  const start = addDays(date, -back);
  return { start, end: addDays(start, 6) };
}
function sessionsBetween(offerings2, from, to) {
  const out = [];
  for (const o of offerings2) {
    if (o.status !== "published") continue;
    for (const date of sessionDates(o.schedule, { from, to })) out.push({ offering: o, date });
  }
  const start = (x) => "start" in x.offering.schedule ? x.offering.schedule.start ?? "" : "";
  return out.sort((a, b) => a.date !== b.date ? a.date < b.date ? -1 : 1 : start(a) !== start(b) ? start(a) < start(b) ? -1 : 1 : a.offering.title.localeCompare(b.offering.title));
}
var WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function formatShortDate(d) {
  const [y, m, dd] = d.split("-").map(Number);
  return `${MONTHS[m - 1]} ${dd}, ${y}`;
}
function formatTime(t) {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  const suffix = h >= 12 ? "PM" : "AM";
  const hh = h % 12 === 0 ? 12 : h % 12;
  return `${hh}:${String(m).padStart(2, "0")} ${suffix}`;
}
function timeText(s) {
  if (!s.start) return "";
  return s.end ? `, ${formatTime(s.start)}–${formatTime(s.end)}` : `, ${formatTime(s.start)}`;
}
var ORDINAL_WORDS = { 1: "first", 2: "second", 3: "third", 4: "fourth", [-1]: "last" };
function describeSchedule(s) {
  switch (s.kind) {
    case "tba":
      return s.never ? "No meetings" : "Dates to be announced";
    case "single":
      return `${WEEKDAYS[weekdayOf(s.date)]}, ${formatShortDate(s.date)}${timeText(s)}`;
    case "dates": {
      const d = sessionDates(s);
      if (!d.length) return "Dates to be announced";
      return `${d.length} meeting${d.length === 1 ? "" : "s"}: ${d.map(formatShortDate).join("; ")}${timeText(s)}`;
    }
    case "weekly": {
      const n = sessionDates(s).length;
      const every = s.everyNWeeks > 1 ? `Every ${s.everyNWeeks} weeks on ${WEEKDAYS[weekdayOf(s.firstDate)]}` : `${WEEKDAYS[weekdayOf(s.firstDate)]}s`;
      return `${every}${timeText(s)}, ${n} meeting${n === 1 ? "" : "s"} from ${formatShortDate(s.firstDate)}`;
    }
    case "monthly": {
      const n = sessionDates(s).length;
      return `The ${ORDINAL_WORDS[s.ordinal]} ${WEEKDAYS[weekdayOf(s.firstDate)]} of each month${timeText(s)}, ${n} meeting${n === 1 ? "" : "s"} from ${formatShortDate(s.firstDate)}`;
    }
  }
}

// src/core/weekly.ts
var WEEKDAYS2 = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
var MONTHS2 = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December"
];
var SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
var parts = (d) => d.split("-").map(Number);
function dayHeading(d) {
  const [, m, day] = parts(d);
  return `${WEEKDAYS2[weekdayOf(d)]}, ${MONTHS2[m - 1]} ${day}`;
}
function weekLabel(week) {
  const [y1, m1, d1] = parts(week.start);
  const [y2, m2, d2] = parts(week.end);
  if (y1 !== y2) return `${SHORT_MONTHS[m1 - 1]} ${d1}, ${y1} – ${SHORT_MONTHS[m2 - 1]} ${d2}, ${y2}`;
  if (m1 !== m2) return `${SHORT_MONTHS[m1 - 1]} ${d1} – ${SHORT_MONTHS[m2 - 1]} ${d2}, ${y2}`;
  return `${SHORT_MONTHS[m1 - 1]} ${d1}–${d2}, ${y2}`;
}
function defaultEmailWeek(today, weeklyEmailDay, weekStartsOn) {
  const emailDay = (Math.floor(weeklyEmailDay) % 7 + 7) % 7;
  const sendOn = addDays(today, (emailDay - weekdayOf(today) + 7) % 7);
  const weekStart = addDays(sendOn, (weekStartsOn - weekdayOf(sendOn) + 7) % 7);
  return weekContaining(weekStart, weekStartsOn);
}
function venueText(o, venues2) {
  const v = o.venueId ? venues2.get(o.venueId) : void 0;
  const place2 = v ? [v.name, v.room].map((s) => s?.trim()).filter(Boolean).join(", ") : "";
  return [place2, o.locationNote?.trim()].filter(Boolean).join(" — ");
}
function timeText2(o) {
  if (o.schedule.kind === "tba" || !o.schedule.start) return "";
  return o.schedule.end ? `${formatTime(o.schedule.start)}–${formatTime(o.schedule.end)}` : formatTime(o.schedule.start);
}
function schoolName(org2) {
  return org2.shortName?.trim() || org2.name?.trim() || "our school";
}
function buildWeeklyEmail(input) {
  const presenters2 = new Map((input.presenters ?? []).map((p) => [p.id, p]));
  const venues2 = new Map((input.venues ?? []).map((v) => [v.id, v]));
  const kinds = new Map((input.offeringKinds ?? []).map((k) => [k.key, k]));
  const notHeld2 = new Set((input.sessions ?? []).filter((s) => !s.held).map((s) => `${s.offeringId}|${s.date}`));
  const items = sessionsBetween(input.offerings, input.week.start, input.week.end).map(({ offering: o, date }) => {
    const all = sessionDates(o.schedule);
    const repeating = all.length > 1;
    return {
      date,
      offeringId: o.id,
      number: o.number?.trim() ?? "",
      title: o.title.trim() || "(untitled)",
      kindLabel: kinds.get(o.kind)?.label ?? o.kind,
      timeText: timeText2(o),
      venueText: venueText(o, venues2),
      presenterNames: o.presenterIds.map((id) => presenters2.get(id)?.name?.trim()).filter((n) => !!n),
      meetingNumber: repeating ? all.indexOf(date) + 1 : null,
      meetingCount: repeating ? all.length : null,
      cancelled: notHeld2.has(`${o.id}|${date}`)
    };
  });
  const days = [];
  for (const item of items) {
    let day = days[days.length - 1];
    if (!day || day.date !== item.date) {
      day = { date: item.date, heading: dayHeading(item.date), items: [] };
      days.push(day);
    }
    day.items.push(item);
  }
  const name = schoolName(input.org);
  const subject = `This week at ${name}: ${weekLabel(input.week)}`;
  const listed = items.filter((i) => !i.cancelled);
  const offeringIds = [...new Set(items.map((i) => i.offeringId))];
  const footer = footerFor(input.org, input.registerUrl ?? null, input.unsubscribeUrl ?? null);
  return {
    week: input.week,
    subject,
    days,
    meetingCount: listed.length,
    offeringIds,
    text: plainText(name, input.week, days, input.intro, footer),
    html: htmlVersion(name, input.week, days, input.intro, footer)
  };
}
var titleLine = (i) => `${i.number ? `${i.number}  ` : ""}${i.title}`;
var meetingWords = (i) => i.meetingNumber && i.meetingCount ? `meeting ${i.meetingNumber} of ${i.meetingCount}` : "";
var detailLine = (i) => [i.timeText, i.venueText].filter(Boolean).join(" · ");
var withLine = (i) => i.presenterNames.length ? `With ${i.presenterNames.join(" and ")}` : "";
var leaveWords = (url) => `You receive this email because you asked to hear from us. ${url ? `To stop it, open ${url}` : "If you would rather not, reply and we will take you off the list."}`;
function footerFor(org2, registerUrl2, unsubscribeUrl) {
  return {
    registerUrl: registerUrl2 && /^https?:\/\//i.test(registerUrl2) ? registerUrl2 : null,
    phone: org2.phone?.trim() ? formatPhone(org2.phone) : "",
    email: org2.email?.trim() ?? "",
    unsubscribe: leaveWords(unsubscribeUrl),
    unsubscribeUrl
  };
}
function registerSentence(f) {
  if (f.registerUrl && f.phone) return `To register, go to ${f.registerUrl} or call ${f.phone}.`;
  if (f.registerUrl) return `To register, go to ${f.registerUrl}.`;
  if (f.phone) return `To register, call ${f.phone}.`;
  return null;
}
var questionsSentence = (f) => f.email ? `Questions? Reply to this email or write to ${f.email}.` : "Questions? Reply to this email.";
function plainText(name, week, days, intro, footer) {
  const lines2 = [`This week at ${name}`, `${dayHeading(week.start)} to ${dayHeading(week.end)}, ${week.end.slice(0, 4)}`, ""];
  if (intro?.trim()) lines2.push(intro.trim(), "");
  if (days.length === 0) lines2.push("Nothing is scheduled this week.", "");
  for (const day of days) {
    lines2.push(day.heading.toUpperCase());
    for (const i of day.items) {
      const meeting = meetingWords(i);
      lines2.push(`• ${titleLine(i)}${meeting ? ` (${meeting})` : ""}${i.cancelled ? " — CANCELLED, this meeting will not take place" : ""}`);
      if (detailLine(i)) lines2.push(`  ${detailLine(i)}`);
      if (withLine(i)) lines2.push(`  ${withLine(i)}`);
    }
    lines2.push("");
  }
  const register = registerSentence(footer);
  if (register) lines2.push(register);
  lines2.push(questionsSentence(footer), "", footer.unsubscribe, "", name);
  return lines2.join("\n");
}
function escapeHtml(text3) {
  return text3.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function htmlVersion(name, week, days, intro, footer) {
  const h = escapeHtml;
  const out = [
    '<div style="font-family:Arial,Helvetica,sans-serif;font-size:18px;line-height:1.5;color:#111827;max-width:640px">',
    `<h1 style="font-size:26px;margin:0 0 4px">This week at ${h(name)}</h1>`,
    `<p style="margin:0 0 16px;color:#374151">${h(`${dayHeading(week.start)} to ${dayHeading(week.end)}, ${week.end.slice(0, 4)}`)}</p>`
  ];
  if (intro?.trim()) out.push(`<p style="margin:0 0 16px">${h(intro.trim()).replace(/\n/g, "<br>")}</p>`);
  if (days.length === 0) out.push("<p>Nothing is scheduled this week.</p>");
  for (const day of days) {
    out.push(`<h2 style="font-size:20px;margin:20px 0 8px;border-bottom:2px solid #1e3a5f">${h(day.heading)}</h2>`);
    for (const i of day.items) {
      const meeting = meetingWords(i);
      out.push('<div style="margin:0 0 12px">');
      out.push(`<div style="font-weight:bold">${i.number ? `${h(i.number)}&nbsp;&nbsp;` : ""}${h(i.title)}${meeting ? ` <span style="font-weight:normal">(${h(meeting)})</span>` : ""}</div>`);
      if (i.cancelled) out.push('<div style="font-weight:bold;color:#b91c1c">Cancelled: this meeting will not take place.</div>');
      if (detailLine(i)) out.push(`<div>${h(detailLine(i))}</div>`);
      if (withLine(i)) out.push(`<div>${h(withLine(i))}</div>`);
      out.push("</div>");
    }
  }
  out.push('<hr style="margin:24px 0 12px;border:0;border-top:1px solid #9ca3af">');
  if (footer.registerUrl || footer.phone) {
    const link = footer.registerUrl ? `<a href="${h(footer.registerUrl)}" style="color:#1d4ed8">${h(footer.registerUrl)}</a>` : "";
    const how = link && footer.phone ? `go to ${link} or call ${h(footer.phone)}` : link ? `go to ${link}` : `call ${h(footer.phone)}`;
    out.push(`<p style="margin:0 0 8px">To register, ${how}.</p>`);
  }
  out.push(`<p style="margin:0 0 8px">${h(questionsSentence(footer))}</p>`);
  out.push(`<p style="margin:16px 0 0;font-size:15px;color:#374151">${footer.unsubscribeUrl ? h(footer.unsubscribe).replace(h(footer.unsubscribeUrl), (url) => `<a href="${url}" style="color:#1d4ed8">${url}</a>`) : h(footer.unsubscribe)}</p>`);
  out.push("</div>");
  return out.join("\n");
}
function weeklyRecipients(people2) {
  const skipped = { optedOut: 0, noEmail: 0, invalidEmail: 0, merged: 0 };
  const byEmail = /* @__PURE__ */ new Map();
  const sorted = [...people2].sort((a, b) => personName(a).localeCompare(personName(b)) || a.id.localeCompare(b.id));
  for (const p of sorted) {
    if (p.mergedIntoId) {
      skipped.merged += 1;
      continue;
    }
    const email = p.email?.trim() ?? "";
    if (!email) {
      skipped.noEmail += 1;
      continue;
    }
    if (!isValidEmail(email)) {
      skipped.invalidEmail += 1;
      continue;
    }
    if (!p.contactPrefs?.email || p.contactPrefs.weekly === false) {
      skipped.optedOut += 1;
      continue;
    }
    const key = normalizeEmail(email);
    const existing = byEmail.get(key);
    if (existing) {
      existing.sharedWith.push(personName(p));
      continue;
    }
    byEmail.set(key, { personId: p.id, name: personName(p) || email, email, sharedWith: [] });
  }
  return { recipients: [...byEmail.values()], skipped };
}

// src/core/model.ts
var SETTINGS_ID = "settings";

// src/core/conflicts.ts
var ASSUMED_LENGTH_MINUTES = 60;
function clockMinutes(t) {
  const m = /^(\d{1,2}):(\d{2})$/.exec((t ?? "").trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h < 24 && min < 60 ? h * 60 + min : null;
}

// src/core/calendar.ts
var digits = (d) => `${d.toISOString().slice(0, 19).replace(/[-:]/g, "")}Z`;
function schoolTime(date, minutes, timeZone) {
  if (!timeZone) return null;
  try {
    const parts2 = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" });
    const clock = Date.parse(`${date}T00:00:00Z`) + minutes * 6e4;
    let at = clock;
    for (let i = 0; i < 2; i += 1) {
      const p = Object.fromEntries(parts2.formatToParts(at).map((x) => [x.type, Number(x.value)]));
      at += clock - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
    }
    return new Date(at);
  } catch {
    return null;
  }
}
var text = (s) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r\n|\r|\n/g, "\\n");
function fold(line2) {
  const out = [];
  let part = "";
  let size = 0;
  for (const ch of line2) {
    const n = new TextEncoder().encode(ch).length;
    if (size + n > (out.length ? 74 : 75)) {
      out.push(part);
      part = "";
      size = 0;
    }
    part += ch;
    size += n;
  }
  return [...out, part].join("\r\n ");
}
var wanted = (o, date, { from, calledOff }) => !(from && date < from) && !calledOff?.has(`${o.id}|${date}`);
var meetingCount = (offerings2, opts) => offerings2.reduce((n, o) => n + sessionDates(o.schedule).filter((d) => wanted(o, d, opts)).length, 0);
function calendarFile(offerings2, { name, timeZone, now = /* @__PURE__ */ new Date(), calledOff, from }) {
  const lines2 = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Schola//Schola//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", `X-WR-CALNAME:${text(name)}`];
  for (const o of offerings2) {
    if (o.schedule.kind === "tba") continue;
    const start = clockMinutes(o.schedule.start);
    const given = clockMinutes(o.schedule.end);
    const dates = sessionDates(o.schedule);
    dates.forEach((date, i) => {
      if (!wanted(o, date, { from, calledOff })) return;
      const compact = date.replace(/-/g, "");
      const about = [
        o.presenters?.length ? `With ${o.presenters.join(" and ")}` : "",
        dates.length > 1 ? `Meeting ${i + 1} of ${dates.length}` : "",
        start !== null && given === null ? "The end time was not given; one hour is assumed." : ""
      ].filter(Boolean).join("\n");
      const when = (() => {
        if (start === null) return [`DTSTART;VALUE=DATE:${compact}`, `DTEND;VALUE=DATE:${addDays(date, 1).replace(/-/g, "")}`];
        const end = given !== null && given > start ? given : start + ASSUMED_LENGTH_MINUTES;
        const [a, b] = [schoolTime(date, start, timeZone), schoolTime(date, end, timeZone)];
        if (a && b) return [`DTSTART:${digits(a)}`, `DTEND:${digits(b)}`];
        const plain2 = (m) => new Date(Date.parse(`${date}T00:00:00Z`) + m * 6e4).toISOString().slice(0, 19).replace(/[-:]/g, "");
        return [`DTSTART:${plain2(start)}`, `DTEND:${plain2(end)}`];
      })();
      lines2.push(
        "BEGIN:VEVENT",
        `UID:${o.id}-${compact}@schola`,
        `DTSTAMP:${digits(now)}`,
        ...when,
        `SUMMARY:${text(o.title)}`,
        ...o.place ? [`LOCATION:${text(o.place)}`] : [],
        ...about ? [`DESCRIPTION:${text(about)}`] : [],
        "END:VEVENT"
      );
    });
  }
  lines2.push("END:VCALENDAR");
  return `${lines2.map(fold).join("\r\n")}\r
`;
}

// src/core/money.ts
function formatCents(cents) {
  const n = Math.round(Number.isFinite(cents) ? cents : 0);
  const abs = Math.abs(n);
  const whole = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const frac = String(abs % 100).padStart(2, "0");
  return `${n < 0 ? "-" : ""}$${whole}.${frac}`;
}
function formatPrice(cents) {
  return cents % 100 === 0 ? formatCents(cents).replace(/\.00$/, "") : formatCents(cents);
}
function priceText(cents) {
  return cents === 0 ? "Free" : formatPrice(cents);
}

// src/core/mail/words.ts
var sentence = (...parts2) => parts2.filter(Boolean).join(" ");
function contactWords(s, byEmail) {
  const phone = s.org.phone?.trim() ? `call ${formatPhone(s.org.phone)}` : "";
  const address = s.org.email?.trim();
  const email = byEmail ? "reply to this email" : address ? `write to ${address}` : "";
  return [email, phone].filter(Boolean).join(" or ") || "contact the office";
}
function org(s) {
  const o = s.org;
  const city = [o.city?.trim(), [o.state, o.zip].map((x) => x?.trim()).filter(Boolean).join(" ")].filter(Boolean).join(", ");
  return {
    name: schoolName(o),
    lines: [o.name?.trim() || schoolName(o), [o.street?.trim(), city].filter(Boolean).join(", "), o.phone?.trim() ? formatPhone(o.phone) : ""].filter(Boolean)
  };
}

// src/core/mail/body.ts
var text2 = (t, strong = false) => ({ kind: "text", text: t, strong });
var small = (t) => ({ kind: "small", text: t });
var heading = (t) => ({ kind: "heading", text: t });
function plain(part) {
  switch (part.kind) {
    case "text":
    case "small":
      return part.text;
    case "heading":
      return part.text.toUpperCase();
    case "items":
      return part.items.map((i) => [
        `• ${i.title}${i.right ? ` (${i.right})` : ""}`,
        ...i.alert ? [`  ${i.alert}`] : [],
        ...i.lines.map((l) => `  ${l}`)
      ].join("\n")).join("\n");
    case "rows":
      return part.rows.map((r) => `${r.label}: ${r.value}`).join("\n");
  }
}
function linked(t) {
  return escapeHtml(t).replace(/\bhttps?:\/\/[^\s<>]+[^\s<>.,;:!?)]/g, (url) => `<a href="${url}" style="color:#1d4ed8">${url}</a>`).replace(/\r?\n/g, "<br>");
}
function formatted(part) {
  switch (part.kind) {
    case "text":
      return `<p style="margin:0 0 14px${part.strong ? ";font-weight:bold" : ""}">${linked(part.text)}</p>`;
    case "small":
      return `<p style="margin:0 0 8px;font-size:15px;color:#374151">${linked(part.text)}</p>`;
    case "heading":
      return `<h2 style="font-size:20px;margin:22px 0 8px;border-bottom:2px solid #1e3a5f">${linked(part.text)}</h2>`;
    case "items":
      return part.items.map((i) => [
        '<div style="margin:0 0 14px">',
        `<div style="font-weight:bold">${linked(i.title)}${i.right ? ` <span style="font-weight:normal">(${linked(i.right)})</span>` : ""}</div>`,
        ...i.alert ? [`<div style="font-weight:bold;color:#b91c1c">${linked(i.alert)}</div>`] : [],
        ...i.lines.map((l) => `<div>${linked(l)}</div>`),
        "</div>"
      ].join("")).join("\n");
    case "rows":
      return [
        '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 14px;font-size:18px;line-height:1.5">',
        ...part.rows.map((r) => `<tr${r.strong ? ' style="font-weight:bold"' : ""}><td style="padding:0 20px 2px 0;vertical-align:top">${linked(r.label)}</td><td style="padding:0 0 2px;vertical-align:top">${linked(r.value)}</td></tr>`),
        "</table>"
      ].join("");
  }
}
function writeMail(subject, parts2, attachments2 = []) {
  const shown = parts2.filter((p) => !!p && (!("text" in p) || p.text.trim() !== ""));
  return {
    // A subject is one line, whatever was typed into a title.
    subject: subject.replace(/\s+/g, " ").trim(),
    text: `${shown.map((p, i) => `${i > 0 && p.kind === "heading" ? "\n" : ""}${plain(p)}`).join("\n\n")}
`,
    html: [
      '<div style="font-family:Arial,Helvetica,sans-serif;font-size:18px;line-height:1.5;color:#111827;max-width:640px">',
      ...shown.map(formatted),
      "</div>"
    ].join("\n"),
    ...attachments2.length ? { attachments: [...attachments2] } : {}
  };
}

// src/core/ledger.ts
var REGISTRATION_KINDS = ["registration", "late-fee", "refund"];
function countsTowardRegistration(p) {
  return REGISTRATION_KINDS.includes(p.kind);
}
function account(dueCents, payments2) {
  let paid = 0;
  let refunded = 0;
  for (const p of payments2) {
    if (!countsTowardRegistration(p)) continue;
    if (p.kind === "refund") refunded -= p.amountCents;
    else paid += p.amountCents;
  }
  const net = paid - refunded;
  return { dueCents, paidCents: paid, refundedCents: refunded, netPaidCents: net, balanceCents: dueCents - net };
}
function registrationDueCents(r) {
  return r.status === "cancelled" ? 0 : r.totalCents;
}
function registrationAccount(r, payments2) {
  return account(registrationDueCents(r), payments2.filter((p) => p.registrationId === r.id));
}

// src/core/org.ts
function payableTo(org2) {
  return (org2.checksPayableTo || org2.name || "").trim();
}
function mailingAddress(org2) {
  if (org2.mailRegistrationsTo?.trim()) return org2.mailRegistrationsTo.trim();
  if (!org2.street?.trim()) return "";
  const cityLine = [org2.city, [org2.state, org2.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  return [org2.name, org2.street, cityLine].filter((s) => s && s.trim()).join(", ");
}
function howToPay(org2, totalCents, code) {
  if (totalCents <= 0) return ["There is nothing to pay."];
  const lines2 = [];
  const payee = payableTo(org2);
  lines2.push(payee ? `Please pay ${formatCents(totalCents)} by check payable to “${payee}”.` : `Please pay ${formatCents(totalCents)} by check.`);
  const address = mailingAddress(org2);
  if (address) lines2.push(`Mail it to: ${address}.`);
  if (code) lines2.push(`Write your confirmation code ${code} on the check.`);
  return lines2;
}

// src/core/mail/facts.ts
var MONTHS3 = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function dateList(dates) {
  const months = [];
  for (const d of dates) {
    const key = d.slice(0, 7);
    let m = months[months.length - 1];
    if (m?.key !== key) {
      m = { key, name: MONTHS3[Number(d.slice(5, 7)) - 1], year: d.slice(0, 4), days: [] };
      months.push(m);
    }
    m.days.push(Number(d.slice(8)));
  }
  const parts2 = months.map((m, i) => `${m.name} ${m.days.join(", ")}${months[i + 1]?.year === m.year ? "" : `, ${m.year}`}`);
  return parts2.length < 2 ? parts2.join("") : `${parts2.slice(0, -1).join("; ")} and ${parts2[parts2.length - 1]}`;
}
var byId = (list) => new Map(list.map((x) => [x.id, x]));
function placeOf(o, { venues: venues2 }) {
  const v = o.venueId ? venues2.get(o.venueId) : void 0;
  const room = v ? [v.name, v.room].map((s) => s?.trim()).filter(Boolean).join(", ") : "";
  const address = v ? [v.street, v.city].map((s) => s?.trim()).filter(Boolean).join(", ") : "";
  return [room && address ? `${room} (${address})` : room || address, o.locationNote?.trim()].filter(Boolean).join(". ");
}
var titleOf = (o) => [o.number?.trim(), o.title.trim() || "(untitled)"].filter(Boolean).join("  ");
function placeLine(e, r) {
  const o = r.offerings.get(e.offeringId);
  if (!o) return null;
  const dates = sessionDates(o.schedule);
  return {
    offeringId: o.id,
    number: o.number?.trim() ?? "",
    title: o.title.trim() || "(untitled)",
    when: describeSchedule(o.schedule),
    // "dates" already names them in its description.
    dates: dates.length > 1 && o.schedule.kind !== "dates" ? dateList(dates) : "",
    where: placeOf(o, r),
    presenters: o.presenterIds.map((id) => r.presenters.get(id)?.name.trim()).filter((n) => !!n),
    priceCents: e.priceCents,
    position: e.status === "waitlisted" ? e.waitlistPosition ?? null : null,
    offeringCancelled: o.status === "cancelled"
  };
}
function inOrder(enrollments2, r) {
  const first = (e) => {
    const o = r.offerings.get(e.offeringId);
    return o ? sessionDates(o.schedule)[0] ?? "9999" : "9999";
  };
  const number = (e) => r.offerings.get(e.offeringId)?.number ?? "";
  return [...enrollments2].sort((a, b) => first(a).localeCompare(first(b)) || number(a).localeCompare(number(b), "en", { numeric: true }));
}
function confirmationFacts(reg, person, enrollments2, payments2, r) {
  if (reg.status === "cancelled") return null;
  const mine = enrollments2.filter((e) => e.registrationId === reg.id);
  const held = inOrder(mine.filter((e) => e.status !== "cancelled"), r);
  const lines2 = (status) => held.filter((e) => e.status === status).map((e) => placeLine(e, r)).filter((l) => !!l);
  const places = lines2("enrolled");
  const waiting = lines2("waitlisted");
  if (!places.length && !waiting.length) return null;
  const { org: org2, communications } = r.settings;
  const sum = held.filter((e) => e.status === "enrolled").reduce((n, e) => n + e.priceCents, 0);
  const asRegistered = mine.length === held.length && reg.totalCents >= sum;
  const account2 = payments2 ? registrationAccount(reg, payments2) : null;
  const owed = account2 ? account2.balanceCents : reg.totalCents;
  return {
    school: org2.name?.trim() || schoolName(org2),
    name: personName(person),
    code: reg.confirmationCode,
    source: reg.source,
    submittedAt: reg.submittedAt,
    places,
    waiting,
    chargedCents: reg.totalCents,
    lateFeeCents: asRegistered ? reg.totalCents - sum : null,
    changedSince: !asRegistered,
    paidCents: account2 ? account2.netPaidCents : null,
    balanceCents: account2 ? account2.balanceCents : null,
    pay: owed > 0 ? howToPay(org2, owed, reg.confirmationCode) : [],
    note: communications.confirmationNote?.trim() ?? ""
  };
}

// src/core/mail/confirmation.ts
var CALENDAR_TYPE = "text/calendar; charset=utf-8; method=PUBLISH";
var thanks = (source, school) => {
  switch (source) {
    case "paper":
      return `Thank you. ${school} received your registration form, and you are registered.`;
    case "phone":
      return `Thank you for your call. You are registered with ${school}.`;
    default:
      return `Thank you for registering with ${school}.`;
  }
};
var placeItem = (p, price = true) => ({
  title: [p.number, p.title].filter(Boolean).join("  "),
  right: price ? priceText(p.priceCents) : p.position ? `number ${p.position} on the waitlist` : void 0,
  alert: p.offeringCancelled ? "This was cancelled and will not take place." : void 0,
  lines: [p.when, p.dates && `Dates: ${p.dates}`, p.where, p.presenters.length ? `With ${p.presenters.join(" and ")}` : ""].filter(Boolean)
});
function amounts(f) {
  const rows = [];
  if (f.lateFeeCents) rows.push({ label: "Late registration fee", value: formatCents(f.lateFeeCents) });
  rows.push({ label: f.changedSince ? "Charged when you registered" : "Total", value: formatCents(f.chargedCents) });
  if (f.paidCents) rows.push({ label: "Received, thank you", value: formatCents(f.paidCents) });
  const owed = f.balanceCents ?? f.chargedCents;
  if (owed > 0) rows.push({ label: "Still to pay", value: formatCents(owed), strong: true });
  else if (owed < 0) rows.push({ label: "Paid more than charged", value: formatCents(-owed), strong: true });
  else if (f.chargedCents > 0) rows.push({ label: "Paid in full", value: "nothing is owed", strong: true });
  return rows;
}
var WAITLIST_WORDS = "These were full. We will tell you if a place becomes free. You pay only if you get one.";
function calendarAttachment(offerings2, r) {
  const list = offerings2.filter((o) => o.status !== "cancelled").map((o) => ({
    id: o.id,
    number: o.number,
    title: o.title,
    schedule: o.schedule,
    place: placeOf(o, r),
    presenters: o.presenterIds.map((id) => r.presenters.get(id)?.name).filter((n) => !!n)
  }));
  if (!meetingCount(list, {})) return null;
  return { name: "my-classes.ics", type: CALENDAR_TYPE, text: calendarFile(list, { name: org(r.settings).name, timeZone: r.settings.timezone }) };
}
function confirmationEmail(f, r) {
  const { settings: settings2 } = r;
  const wantsCalendar = settings2.communications.confirmationCalendar !== false;
  const offerings2 = f.places.map((p) => r.offerings.get(p.offeringId)).filter((o) => !!o);
  const calendar = wantsCalendar ? calendarAttachment(offerings2, r) : null;
  const parts2 = [
    text2(`Dear ${f.name},`),
    text2(f.places.length ? thanks(f.source, f.school) : `Thank you for registering with ${f.school}. What you chose is full at the moment, and you are on the waitlist.`),
    { kind: "rows", rows: [{ label: "Your confirmation code", value: f.code, strong: true }] },
    ...f.places.length ? [heading("You have a place in"), { kind: "items", items: f.places.map((p) => placeItem(p)) }] : [],
    ...f.waiting.length ? [heading("You are on the waitlist for"), text2(WAITLIST_WORDS), { kind: "items", items: f.waiting.map((p) => placeItem(p, false)) }] : [],
    ...f.places.length && (f.chargedCents > 0 || f.paidCents) ? [heading("What it costs"), { kind: "rows", rows: amounts(f) }] : [],
    f.pay.length ? text2(f.pay.join("\n")) : null,
    f.note ? text2(f.note) : null,
    calendar ? text2("The attached file “my-classes.ics” puts the dates into the calendar on your phone or computer: open it there.") : null,
    text2(sentence("Something is not right, or you cannot come?", `Please ${contactWords(settings2, true)}.`)),
    small(org(settings2).lines.join("\n"))
  ];
  return writeMail(`Your registration with ${org(settings2).name} (${f.code})`, parts2, calendar ? [calendar] : []);
}

// src/core/mail/due.ts
var HOUR = 36e5;
var GRACE = 24 * HOUR;
var REMIND_FROM = 9 * 60;
var REMIND_UNTIL = 20 * 60;
function schoolNow(now, timeZone) {
  const read = (zone) => Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  }).formatToParts(now).map((p2) => [p2.type, p2.value]));
  let p;
  try {
    p = read(timeZone || void 0);
  } catch {
    p = read(void 0);
  }
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}
var minutesOf = (time) => {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
};
var moment = (date, minutes, zone) => schoolTime(date, minutes, zone) ?? new Date(Date.parse(`${date}T00:00:00Z`) + minutes * 6e4);
function nextWeekly(s, now) {
  const { weeklyEmailDay, weeklyEmailTime } = s.communications;
  const here = schoolNow(now, s.timezone);
  let date = addDays(here.date, (weeklyEmailDay - weekdayOf(here.date) + 7) % 7);
  if (moment(date, minutesOf(weeklyEmailTime), s.timezone) <= now) date = addDays(date, 7);
  return { at: moment(date, minutesOf(weeklyEmailTime), s.timezone), date, week: defaultEmailWeek(date, weeklyEmailDay, s.weekStartsOn) };
}
function weeklyDue(s, now, since) {
  if (!s.communications.weeklyEmailEnabled) return null;
  const date = addDays(nextWeekly(s, now).date, -7);
  const at = moment(date, minutesOf(s.communications.weeklyEmailTime), s.timezone);
  if (now.getTime() - at.getTime() > GRACE || since && at.getTime() < Date.parse(since)) return null;
  return { at, date, week: defaultEmailWeek(date, s.communications.weeklyEmailDay, s.weekStartsOn) };
}
function reminderDue(s, now) {
  const ahead = s.communications.remindDaysBefore ?? 0;
  const here = schoolNow(now, s.timezone);
  return ahead > 0 && here.minutes >= REMIND_FROM && here.minutes < REMIND_UNTIL ? addDays(here.date, ahead) : null;
}
var endOfDay = (date, zone) => moment(date, 24 * 60 - 1, zone).toISOString();
var startOfDay = (date, zone) => moment(date, 0, zone).toISOString();
var inDays = (now, days) => new Date(now.getTime() + days * 24 * HOUR).toISOString();
var LOOK_BACK_DAYS = 14;
function emailsByThemselves(s, reg, since, now) {
  if (s.communications.confirmations === false || reg.source === "import" || !since) return false;
  const oldest = inDays(now, -LOOK_BACK_DAYS);
  return Date.parse(reg.createdAt) >= Math.max(Date.parse(since), Date.parse(oldest));
}

// src/core/mail/marks.ts
var NAME_MARK = "[[schola:name]]";
var UNSUBSCRIBE_MARK = "https://unsubscribe.invalid/schola";
function personalize(content, name, unsubscribeUrl) {
  const fill = (s, html) => s.split(NAME_MARK).join(html ? escapeHtml(name) : name).split(UNSUBSCRIBE_MARK).join(html ? escapeHtml(unsubscribeUrl ?? "") : unsubscribeUrl ?? "");
  return { ...content, text: fill(content.text, false), html: fill(content.html, true) };
}

// src/core/labels.ts
var NAME_TAG_SHEET = { name: "Avery 5395", across: 2, down: 4, width: 3.375, height: 7 / 3, left: 0.6875, top: 7 / 12, stepX: 3.75, stepY: 2.5 };

// src/core/mail/needs.ts
function sendableAddress(email) {
  const e = (email ?? "").trim();
  return e.length <= 254 && /^[^\s@<>(),;:\\"[\]]+@[^\s@<>(),;:\\"[\]]+\.[^\s@<>(),;:\\"[\].]{2,}$/.test(e) ? e : null;
}
function emailProblem(p) {
  if (!p) return "no-person";
  if (!p.email?.trim()) return "no-address";
  if (!sendableAddress(p.email)) return "bad-address";
  return p.contactPrefs?.email === false ? "no-email-wanted" : null;
}

// src/core/mail/group.ts
function together(list) {
  const byAddress = /* @__PURE__ */ new Map();
  for (const x of list) {
    const key = x.email.toLowerCase();
    const first = byAddress.get(key);
    if (first) {
      if (!first.name.split(" and ").includes(x.name)) first.name = `${first.name} and ${x.name}`;
    } else byAddress.set(key, { ...x });
  }
  return [...byAddress.values()];
}
function holders(offeringIds, waitlist, { people: people2, enrollments: enrollments2 }) {
  const ids = new Set(enrollments2.filter((e) => offeringIds.has(e.offeringId) && (e.status === "enrolled" || waitlist && e.status === "waitlisted")).map((e) => e.personId));
  return people2.filter((p) => ids.has(p.id)).sort((a, b) => personName(a).localeCompare(personName(b)));
}
function peopleToEmail(people2) {
  const to = [];
  const cannot = [];
  for (const p of people2) {
    const why = emailProblem(p);
    if (why) cannot.push({ personId: p.id, name: personName(p), why });
    else to.push({ personId: p.id, name: personName(p), email: sendableAddress(p.email) });
  }
  return { to: together(to), cannot };
}
function groupOf(a, r) {
  switch (a.who) {
    case "news":
      return { to: weeklyRecipients(r.people).recipients.filter((x) => sendableAddress(x.email)).map((x) => ({ personId: x.personId, name: x.name, email: x.email })), cannot: [] };
    case "term":
      return peopleToEmail(holders(new Set(r.offerings.filter((o) => o.termId === a.termId).map((o) => o.id)), false, r));
    case "offerings":
      return peopleToEmail(holders(new Set(a.offeringIds), a.waitlist, r));
    case "presenters": {
      const ids = new Set(r.offerings.filter((o) => o.termId === a.termId && o.status !== "cancelled").flatMap((o) => o.presenterIds));
      const to = [];
      const cannot = [];
      for (const p of r.presenters.filter((x) => ids.has(x.id)).sort((x, y) => x.name.localeCompare(y.name))) {
        const email = sendableAddress(p.email);
        if (email) to.push({ personId: null, name: p.name, email });
        else cannot.push({ personId: null, name: p.name, why: p.email?.trim() ? "bad-address" : "no-address" });
      }
      return { to: together(to), cannot };
    }
  }
}
function groupEmail(subject, body, a, r, unsubscribe) {
  const parts2 = [
    text2(`Dear ${NAME_MARK},`),
    ...body.trim().split(/\n\s*\n/).map((p) => text2(p.trim())),
    small(org(r.settings).lines.join("\n")),
    ...a.who === "news" ? [small(leaveWords(unsubscribe ? UNSUBSCRIBE_MARK : null))] : []
  ];
  return writeMail(subject, parts2);
}

// src/core/mail/notices.ts
var foot = (r) => [small(org(r.settings).lines.join("\n"))];
var note = (n) => n?.trim() ? text2(n.trim()) : null;
var lines = (enrollments2, r) => inOrder(enrollments2, r).map((e) => placeLine(e, r)).filter((l) => !!l);
function cancelledEmail(name, enrollments2, staffNote, r) {
  const places = lines(enrollments2, r);
  if (!places.length) return null;
  const one = places.length === 1;
  return writeMail(one ? `Your place is cancelled: ${places[0].title}` : `${places.length} places are cancelled`, [
    text2(`Dear ${name},`),
    text2(`${one ? "Your place in this class was" : "Your places in these classes were"} cancelled at ${org(r.settings).name}:`),
    { kind: "items", items: places.map((p) => ({ title: [p.number, p.title].filter(Boolean).join("  "), lines: [p.when] })) },
    note(staffNote),
    text2(`If you did not ask for this, or if you have a question about what you paid, please ${contactWords(r.settings, true)}.`),
    ...foot(r)
  ]);
}
function placeEmail(name, code, enrollments2, staffNote, r) {
  const places = lines(enrollments2.map((e) => ({ ...e, status: "enrolled" })), r);
  if (!places.length) return null;
  const cents = places.reduce((n, p) => n + p.priceCents, 0);
  const offerings2 = places.map((p) => r.offerings.get(p.offeringId)).filter((o) => !!o);
  const calendar = r.settings.communications.confirmationCalendar === false ? null : calendarAttachment(offerings2, r);
  return writeMail(`Good news: you have a place in ${places.length === 1 ? places[0].title : `${places.length} classes`}`, [
    text2(`Dear ${name},`),
    text2("A place became free. You were on the waitlist, and now you are registered for:"),
    { kind: "items", items: places.map((p) => placeItem(p)) },
    cents > 0 ? text2(howToPay(r.settings.org, cents, code ?? void 0).join("\n")) : null,
    note(staffNote),
    text2(`If you cannot come any more, please ${contactWords(r.settings, true)}, so that somebody else can have the place.`),
    ...foot(r)
  ], calendar ? [calendar] : []);
}
function timeOf(o) {
  if (o.schedule.kind === "tba" || !o.schedule.start) return "";
  return o.schedule.end ? `${formatTime(o.schedule.start)}–${formatTime(o.schedule.end)}` : formatTime(o.schedule.start);
}
function calledOffEmail(name, date, off, staffNote, r) {
  const day = dayHeading(date);
  const one = off.length === 1;
  const items = off.map(({ offering: o, reason }) => {
    const next = sessionDates(o.schedule).find((d) => d > date);
    return {
      title: titleOf(o),
      alert: `Called off on ${day}${timeOf(o) ? `, ${timeOf(o)}` : ""}.`,
      lines: [reason?.trim() ? `Reason: ${reason.trim()}` : "", next ? `The other meetings stay as planned. The next one is on ${dayHeading(next)}.` : ""].filter(Boolean)
    };
  });
  return writeMail(one ? `Called off: ${off[0].offering.title.trim()}, ${day}` : `${off.length} classes are called off on ${day}`, [
    text2(`Dear ${name},`),
    text2(one ? "Please do not come: this class does not take place." : "Please do not come: these classes do not take place.", true),
    { kind: "items", items },
    note(staffNote),
    text2(`Questions? Please ${contactWords(r.settings, true)}.`),
    ...foot(r)
  ]);
}
function reminderEmail(name, date, offerings2, r) {
  const day = dayHeading(date);
  const items = offerings2.map((o) => {
    const dates = sessionDates(o.schedule);
    const topic = o.topics?.find((t) => t.date === date)?.title?.trim();
    return {
      title: titleOf(o),
      lines: [timeOf(o), placeOf(o, r), topic ? `Subject: ${topic}` : "", dates.length > 1 ? `Meeting ${dates.indexOf(date) + 1} of ${dates.length}` : ""].filter(Boolean)
    };
  });
  return writeMail(`Reminder: ${offerings2.length === 1 ? offerings2[0].title.trim() : `${offerings2.length} classes`} on ${day}`, [
    text2(`Dear ${name},`),
    text2(`We look forward to seeing you at ${org(r.settings).name} on ${day}:`),
    { kind: "items", items },
    text2(`If you cannot come, please ${contactWords(r.settings, true)}.`),
    ...foot(r)
  ]);
}
function printerEmail(subject, body, r) {
  return writeMail(subject, [text2(body.trim()), ...foot(r)]);
}
function testEmail(r, at) {
  const when = at.toLocaleString("en-US", { dateStyle: "long", timeStyle: "short", timeZone: r.settings.timezone || void 0 });
  return writeMail(`Test from ${org(r.settings).name}`, [
    heading("It works"),
    text2(`This email was sent by Schola for ${org(r.settings).name} on ${when}. If you can read it, Schola can send the school's emails.`),
    text2("If it was in the spam folder, tell the mail program that it is not spam."),
    ...foot(r)
  ]);
}

// src/core/mail/types.ts
var PURPOSE_OF = {
  confirmation: "confirmation",
  place: "confirmation",
  cancelled: "cancellation",
  "called-off": "cancellation",
  reminder: "reminder",
  weekly: "weekly",
  group: "custom",
  printer: "custom",
  test: "custom"
};
var PRIORITY_OF = {
  test: 0,
  "called-off": 1,
  confirmation: 2,
  cancelled: 2,
  place: 2,
  printer: 3,
  reminder: 4,
  group: 5,
  weekly: 6
};
var DAILY_LIMIT = 400;
var reserve = (limit) => Math.min(50, Math.ceil(limit / 10));
var newsPerDay = (limit) => Math.max(1, limit - reserve(limit));
var daysForNews = (addresses, limit) => Math.max(1, Math.ceil(addresses / newsPerDay(limit)));

// src/core/mail/engine.ts
var MAY_SEND = {
  confirmation: ["registrations.edit", "registrations.enter", "communications.send"],
  cancelled: ["registrations.edit"],
  place: ["registrations.edit"],
  "called-off": ["offerings.callOff", "communications.send"],
  weekly: ["communications.send"],
  group: ["communications.send"],
  printer: ["communications.send", "publicity.edit", "catalog.edit"],
  test: ["settings.manage"]
};
var SETTLE_MS = 2 * 6e4;
var AT_ONCE = 5;
var AGAIN_MINUTES = [5, 30, 180];
var dailyLimit = (s) => Math.max(1, Math.floor(s.communications.dailyLimit ?? DAILY_LIMIT));
async function among(store, name, field, ids) {
  const all = [...new Set(ids.filter((x) => !!x))];
  const parts2 = [];
  for (let i = 0; i < all.length; i += 80) parts2.push(store.collection(name).list({ where: { [field]: { in: all.slice(i, i + 80) } } }));
  return (await Promise.all(parts2)).flat();
}
var settingsOf = async (store) => {
  const s = await store.collection("settings").get(SETTINGS_ID);
  if (!s) throw new DomainError("not-set-up", "The school has not been set up yet.");
  return s;
};
async function recordsFor(store, settings2, offeringIds) {
  const [offerings2, venues2, presenters2] = await Promise.all([
    offeringIds ? among(store, "offerings", "id", offeringIds) : store.collection("offerings").list(),
    store.collection("venues").list(),
    store.collection("presenters").list()
  ]);
  return { settings: settings2, offerings: byId(offerings2), venues: byId(venues2), presenters: byId(presenters2) };
}
async function aboutRegistrations(store, settings2, regs) {
  const ids = regs.map((r) => r.id);
  const [enrollments2, payments2, people2] = await Promise.all([
    among(store, "enrollments", "registrationId", ids),
    among(store, "payments", "registrationId", ids),
    among(store, "people", "id", regs.map((r) => r.personId))
  ]);
  return { enrollments: enrollments2, payments: payments2, people: byId(people2), records: await recordsFor(store, settings2, enrollments2.map((e) => e.offeringId)) };
}
async function confirmationMailings(store, settings2, regs, key, userId, now) {
  const mailings = [];
  const cannot = [];
  if (!regs.length) return { mailings, cannot };
  const all = await aboutRegistrations(store, settings2, regs);
  for (const reg of regs) {
    const person = all.people.get(reg.personId) ?? null;
    const name = person ? personName(person) : reg.confirmationCode;
    const problem = emailProblem(person);
    const facts = person && confirmationFacts(reg, person, all.enrollments, all.payments, all.records);
    if (problem || !person || !facts) {
      cannot.push({ personId: reg.personId, name, why: problem ?? "nothing-to-say" });
      continue;
    }
    mailings.push({
      key: key(reg),
      kind: "confirmation",
      content: confirmationEmail(facts, all.records),
      news: false,
      expiresAt: inDays(now, LOOK_BACK_DAYS),
      termId: reg.termId,
      offeringIds: [...facts.places, ...facts.waiting].map((p) => p.offeringId),
      userId,
      to: [{ personId: person.id, name, email: sendableAddress(person.email), registrationId: reg.id }]
    });
  }
  return { mailings, cannot };
}
async function planConfirmations(d, settings2, since, now) {
  if (settings2.communications.confirmations === false) return;
  const oldest = inDays(now, -LOOK_BACK_DAYS);
  const recent = (await d.store.collection("registrations").list({ where: { createdAt: { gte: since > oldest ? since : oldest } } })).filter((r) => r.status !== "cancelled" && emailsByThemselves(settings2, r, since, now) && !r.confirmation.emailedAt && now.getTime() - Date.parse(r.createdAt) >= SETTLE_MS);
  const key = (r) => `confirmation:${r.id}`;
  const known = await d.queue.known(recent.map(key));
  const todo = recent.filter((r) => !known.has(key(r))).slice(0, 50);
  for (const m of (await confirmationMailings(d.store, settings2, todo, key, null, now)).mailings) await d.queue.add(m);
}
async function weeklyContent({ store, settings: settings2, weekStart, note: note2, registerUrl: registerUrl2, unsubscribe }) {
  const week = weekContaining(weekStart, settings2.weekStartsOn);
  const [records, sessions2] = await Promise.all([recordsFor(store, settings2, null), store.collection("sessions").list({ where: { date: { gte: week.start, lte: week.end } } })]);
  return buildWeeklyEmail({
    org: settings2.org,
    offeringKinds: settings2.offeringKinds,
    week,
    offerings: [...records.offerings.values()],
    presenters: [...records.presenters.values()],
    venues: [...records.venues.values()],
    sessions: sessions2,
    intro: note2,
    registerUrl: registerUrl2,
    unsubscribeUrl: unsubscribe ? UNSUBSCRIBE_MARK : null
  });
}
var LARGEST_FILES = 18 * 1048576;
var registerUrl = (settings2, siteUrl) => siteUrl && settings2.registration.publicFormEnabled ? `${siteUrl}#/register` : null;
async function weeklyMailing(d, settings2, siteUrl, weekStart, note2, key, userId, now) {
  const email = await weeklyContent({ store: d.store, settings: settings2, weekStart, note: note2, registerUrl: registerUrl(settings2, siteUrl), unsubscribe: !!siteUrl });
  const { to } = groupOf({ who: "news" }, { people: await d.store.collection("people").list(), enrollments: [], offerings: [], presenters: [] });
  const days = Math.min(6, 1 + daysForNews(to.length, dailyLimit(settings2)));
  const mailing = {
    key,
    kind: "weekly",
    content: { subject: email.subject, text: email.text, html: email.html },
    news: true,
    expiresAt: inDays(now, days),
    termId: settings2.currentTermId,
    offeringIds: email.offeringIds,
    userId,
    to
  };
  return { mailing, empty: !email.days.length };
}
async function planWeekly(d, settings2, siteUrl, since, now) {
  const due = weeklyDue(settings2, now, since);
  if (!due) return;
  const key = `weekly:${due.date}`;
  if ((await d.queue.known([key])).has(key)) return;
  const note2 = settings2.communications.weeklyNote?.week === due.week.start ? settings2.communications.weeklyNote.text : "";
  const { mailing, empty } = await weeklyMailing(d, settings2, siteUrl, due.week.start, note2, key, null, now);
  if (empty && !note2.trim() || !mailing.to.length) return;
  const sentBefore = await d.store.collection("messages").list({ where: { purpose: "weekly", createdAt: { gte: inDays(now, -7) } } });
  if (sentBefore.some((m) => m.subject === mailing.content.subject && m.status !== "failed")) return;
  await d.queue.add(mailing);
}
var notHeld = (sessions2) => new Set(sessions2.filter((s) => !s.held).map((s) => `${s.offeringId}|${s.date}`));
function byOfferings(offerings2, people2, enrollments2) {
  const groups = /* @__PURE__ */ new Map();
  for (const p of people2) {
    const theirs = offerings2.filter((o) => enrollments2.some((e) => e.personId === p.id && e.offeringId === o.id && e.status === "enrolled"));
    if (!theirs.length) continue;
    const key = theirs.map((o) => o.id).join();
    groups.set(key, { offerings: theirs, people: [...groups.get(key)?.people ?? [], p] });
  }
  return [...groups.values()];
}
async function peopleIn(store, offeringIds, waitlist = false) {
  const enrollments2 = await among(store, "enrollments", "offeringId", offeringIds);
  const people2 = await among(store, "people", "id", enrollments2.filter((e) => e.status !== "cancelled").map((e) => e.personId));
  return { enrollments: enrollments2, people: holders(new Set(offeringIds), waitlist, { people: people2, enrollments: enrollments2 }) };
}
async function planReminders(d, settings2, now) {
  const date = reminderDue(settings2, now);
  if (!date) return;
  const published = await d.store.collection("offerings").list({ where: { status: "published" } });
  const off = notHeld(await d.store.collection("sessions").list({ where: { date } }));
  const offerings2 = sessionsBetween(published, date, date).map((s) => s.offering).filter((o) => !off.has(`${o.id}|${date}`));
  const keyOf = (ids) => `reminder:${date}:${ids.join()}`;
  if (!offerings2.length) return;
  const day = `reminder:${date}`;
  if ((await d.queue.known([day])).has(day)) return;
  const { people: people2, enrollments: enrollments2 } = await peopleIn(d.store, offerings2.map((o) => o.id));
  const records = await recordsFor(d.store, settings2, offerings2.map((o) => o.id));
  const groups = byOfferings(offerings2, people2, enrollments2).map((g, i) => ({ ...g, to: peopleToEmail(g.people).to, key: i === 0 ? day : keyOf(g.offerings.map((o) => o.id)) })).filter((g) => g.to.length);
  for (const g of groups.reverse()) {
    await d.queue.add({
      key: g.key,
      kind: "reminder",
      content: reminderEmail(NAME_MARK, date, g.offerings, records),
      news: false,
      expiresAt: startOfDay(date, settings2.timezone),
      termId: settings2.currentTermId,
      offeringIds: g.offerings.map((o) => o.id),
      userId: null,
      to: g.to
    });
  }
}
var requestKey = (kind, what, now) => `${kind}:${what}:${now.toISOString().slice(0, 16)}`;
var unique = (ids) => [...new Set(ids)];
async function handleRequest(d, req, userId) {
  const now = d.now?.() ?? /* @__PURE__ */ new Date();
  const { store, queue } = d;
  const settings2 = await settingsOf(store);
  if (req.kind === "test") {
    const email = sendableAddress(req.to);
    if (!email) throw new DomainError("bad-address", "That email address does not look right.");
    const r = await d.send({ to: { name: "", email }, content: testEmail(await recordsFor(store, settings2, []), now), unsubscribe: null, settings: settings2 });
    if (r.result !== "sent") throw new DomainError("not-sent", r.error);
    return { queued: 1, cannot: [] };
  }
  const { on, siteUrl } = await queue.state();
  if (!on) throw new DomainError("sending-off", "Sending is switched off. An administrator can switch it on in Settings, under Email.");
  const out = { queued: 0, cannot: [] };
  const add = async (m) => {
    if (!m.to.length) return;
    await queue.add(m);
    out.queued += m.to.length;
  };
  const common = { news: false, userId, termId: settings2.currentTermId };
  switch (req.kind) {
    case "confirmation": {
      const regs = await among(store, "registrations", "id", req.registrationIds);
      const first = (r) => `confirmation:${r.id}`;
      const known = await queue.known(regs.map(first));
      const key = (r) => known.has(first(r)) || r.confirmation.emailedAt ? requestKey("confirmation", r.id, now) : first(r);
      const made = await confirmationMailings(store, settings2, regs, key, userId, now);
      for (const m of made.mailings) await add(m);
      out.cannot.push(...made.cannot);
      return out;
    }
    case "cancelled":
    case "place": {
      const enrollments2 = (await among(store, "enrollments", "id", req.enrollmentIds)).filter((e) => e.status === (req.kind === "cancelled" ? "cancelled" : "enrolled"));
      const people2 = await among(store, "people", "id", enrollments2.map((e) => e.personId));
      const records = await recordsFor(store, settings2, enrollments2.map((e) => e.offeringId));
      const regs = byId(await among(store, "registrations", "id", enrollments2.map((e) => e.registrationId)));
      for (const personId of unique(enrollments2.map((e) => e.personId))) {
        const theirs = enrollments2.filter((e) => e.personId === personId);
        const person = people2.find((p) => p.id === personId) ?? null;
        const name = person ? personName(person) : "Somebody";
        const problem = emailProblem(person);
        const code = theirs.map((e) => e.registrationId ? regs.get(e.registrationId)?.confirmationCode : null).find(Boolean) ?? null;
        const content = req.kind === "cancelled" ? cancelledEmail(name, theirs, req.note, records) : placeEmail(name, code, theirs, req.note, records);
        if (problem || !person || !content) {
          out.cannot.push({ personId, name, why: problem ?? "nothing-to-say" });
          continue;
        }
        await add({
          ...common,
          key: requestKey(req.kind, theirs.map((e) => e.id).sort().join(), now),
          kind: req.kind,
          content,
          expiresAt: inDays(now, 7),
          offeringIds: theirs.map((e) => e.offeringId),
          to: [{ personId, name, email: sendableAddress(person.email) }]
        });
      }
      return out;
    }
    case "called-off": {
      const sessions2 = (await store.collection("sessions").list({ where: { date: req.date } })).filter((s) => !s.held && req.offeringIds.includes(s.offeringId));
      if (!sessions2.length) throw new DomainError("not-called-off", `None of these classes is called off on ${formatShortDate(req.date)}.`);
      const ids = sessions2.map((s) => s.offeringId);
      const records = await recordsFor(store, settings2, ids);
      const offerings2 = ids.map((id) => records.offerings.get(id)).filter((o) => !!o);
      const { people: people2, enrollments: enrollments2 } = await peopleIn(store, ids);
      const reason = (id) => sessions2.find((s) => s.offeringId === id)?.calledOffReason;
      for (const g of byOfferings(offerings2, people2, enrollments2)) {
        const { to, cannot } = peopleToEmail(g.people);
        out.cannot.push(...cannot);
        await add({
          ...common,
          key: requestKey("called-off", `${req.date}:${g.offerings.map((o) => o.id).join()}`, now),
          kind: "called-off",
          content: calledOffEmail(NAME_MARK, req.date, g.offerings.map((offering) => ({ offering, reason: reason(offering.id) })), req.note, records),
          expiresAt: endOfDay(req.date, settings2.timezone),
          offeringIds: g.offerings.map((o) => o.id),
          to
        });
      }
      return out;
    }
    case "weekly": {
      const { mailing } = await weeklyMailing(d, settings2, siteUrl, req.weekStart, req.note ?? "", requestKey("weekly", req.weekStart, now), userId, now);
      await add(mailing);
      return out;
    }
    case "group": {
      if (!req.subject.trim() || !req.text.trim()) throw new DomainError("empty", "Write a subject and a text first.");
      const [people2, enrollments2, offerings2, presenters2] = await Promise.all([
        store.collection("people").list(),
        store.collection("enrollments").list(),
        store.collection("offerings").list(),
        store.collection("presenters").list()
      ]);
      const group = groupOf(req.audience, { people: people2, enrollments: enrollments2, offerings: offerings2, presenters: presenters2 });
      const a = req.audience;
      out.cannot.push(...group.cannot);
      await add({
        ...common,
        key: requestKey("group", `${JSON.stringify(a)}:${req.subject.trim()}`, now),
        kind: "group",
        news: a.who === "news",
        content: groupEmail(req.subject, req.text, a, await recordsFor(store, settings2, []), !!siteUrl),
        expiresAt: inDays(now, 7),
        termId: "termId" in a ? a.termId : settings2.currentTermId,
        offeringIds: a.who === "offerings" ? a.offeringIds : [],
        to: group.to
      });
      return out;
    }
    case "printer": {
      const email = sendableAddress(settings2.communications.printerEmail);
      if (!email) throw new DomainError("no-printer", "The address of the printer is missing or not right. Enter it in Settings, under Email.");
      const files = await among(store, "attachments", "id", req.attachmentIds);
      if (!files.length || files.length < unique(req.attachmentIds).length) throw new DomainError("no-file", "The file to send is no longer there. Nothing was sent.");
      const size = files.reduce((n, f) => n + f.size, 0);
      if (size > LARGEST_FILES) throw new DomainError("too-large", `The file has ${Math.ceil(size / 1048576)} MB, and most mail accounts take no more than ${LARGEST_FILES / 1048576} MB. Save the PDF and bring it to the printer on a memory stick. Nothing was sent.`);
      const content = printerEmail(req.subject, req.text, await recordsFor(store, settings2, []));
      await add({
        ...common,
        key: requestKey("printer", files.map((f) => f.id).sort().join(), now),
        kind: "printer",
        expiresAt: inDays(now, 7),
        offeringIds: [],
        content: { ...content, attachments: files.map((f) => ({ name: f.name, type: f.mimeType, blobKey: f.blobKey })) },
        to: [{ personId: null, name: settings2.communications.printerName?.trim() || "Printer", email }]
      });
      return out;
    }
  }
}
async function noteConfirmation(store, registrationId, at) {
  for (let i = 0; i < 4; i += 1) {
    const reg = await store.collection("registrations").get(registrationId);
    if (!reg) return;
    try {
      await store.collection("registrations").update(reg.id, { confirmation: { ...reg.confirmation, emailedAt: at } }, { expectedVersion: reg.version });
      return;
    } catch {
    }
  }
}
function settled(r, attempts, now) {
  const after = (minutes) => new Date(now.getTime() + minutes * 6e4).toISOString();
  switch (r.result) {
    case "sent":
      return { status: "sent" };
    case "refused":
    case "uncertain":
      return { status: "failed", error: r.error };
    case "later":
      return attempts < AGAIN_MINUTES.length ? { status: "waiting", nextTryAt: after(AGAIN_MINUTES[attempts]), error: r.error, counted: true } : { status: "failed", error: r.error };
    case "stop":
      return { status: "waiting", nextTryAt: after(15), error: r.error, counted: false };
  }
}
async function deliver(d, settings2, siteUrl) {
  const clock = d.now ?? (() => /* @__PURE__ */ new Date());
  const began = Date.now();
  const limit = dailyLimit(settings2);
  let used = await d.queue.sentSince(inDays(clock(), -1));
  const out = { sent: 0, failed: 0, problem: null };
  while (Date.now() - began < (d.budgetMs ?? 45e3)) {
    const left = limit - used;
    if (left <= 0) {
      out.problem = `The limit of ${limit} emails a day is reached. The others follow as soon as it allows.`;
      break;
    }
    const newsToo = left > reserve(limit);
    const batch = await d.queue.claim(Math.min(AT_ONCE, newsToo ? left - reserve(limit) : left), { newsToo, now: clock().toISOString() });
    if (!batch.length) break;
    for (const c2 of batch) {
      const r = out.problem ? { result: "stop", error: out.problem } : await sendOne(d, c2, settings2, siteUrl);
      const now = clock();
      const s = settled(r, c2.attempts, now);
      await d.queue.settle(c2.id, s, now.toISOString());
      if (r.result === "sent") {
        out.sent += 1;
        used += 1;
        if (c2.kind === "confirmation" && c2.registrationId) await noteConfirmation(d.store, c2.registrationId, now.toISOString());
      } else if (s.status === "failed") out.failed += 1;
      if (r.result === "stop") out.problem = r.error;
    }
    if (out.problem) break;
  }
  return out;
}
async function sendOne(d, c2, settings2, siteUrl) {
  const token = c2.news && c2.personId ? await d.queue.leaveToken(c2.personId) : null;
  const web = token && siteUrl ? leaveLink(siteUrl, token) : null;
  try {
    return await d.send({
      to: { name: c2.name, email: c2.email },
      content: personalize(c2.content, c2.name, web),
      settings: settings2,
      unsubscribe: token ? { web, oneClick: d.oneClickUrl?.(token) ?? null } : null
    });
  } catch (err) {
    return { result: "later", error: err instanceof Error ? err.message : String(err) };
  }
}
async function runMail(d) {
  const now = d.now?.() ?? /* @__PURE__ */ new Date();
  const problems = [];
  let out = { sent: 0, failed: 0, problem: null };
  try {
    const { on, since, siteUrl } = await d.queue.state();
    if (!on) return out;
    const settings2 = await settingsOf(d.store);
    const plan = async (what, work) => {
      try {
        await work();
      } catch (err) {
        problems.push(`${what} could not be prepared: ${err instanceof Error ? err.message : String(err)}`);
      }
    };
    await plan("The confirmations", () => planConfirmations(d, settings2, since ?? now.toISOString(), now));
    await plan("The reminders", () => planReminders(d, settings2, now));
    await plan("The weekly email", () => planWeekly(d, settings2, siteUrl, since, now));
    out = await deliver(d, settings2, siteUrl);
  } catch (err) {
    problems.push(err instanceof Error ? err.message : String(err));
  }
  out.problem = [...problems, ...out.problem ? [out.problem] : []].join(" ") || null;
  await d.queue.report({ at: now.toISOString(), problem: out.problem }).catch(() => void 0);
  return out;
}

// src/core/sha256.ts
var K = new Uint32Array([
  1116352408,
  1899447441,
  3049323471,
  3921009573,
  961987163,
  1508970993,
  2453635748,
  2870763221,
  3624381080,
  310598401,
  607225278,
  1426881987,
  1925078388,
  2162078206,
  2614888103,
  3248222580,
  3835390401,
  4022224774,
  264347078,
  604807628,
  770255983,
  1249150122,
  1555081692,
  1996064986,
  2554220882,
  2821834349,
  2952996808,
  3210313671,
  3336571891,
  3584528711,
  113926993,
  338241895,
  666307205,
  773529912,
  1294757372,
  1396182291,
  1695183700,
  1986661051,
  2177026350,
  2456956037,
  2730485921,
  2820302411,
  3259730800,
  3345764771,
  3516065817,
  3600352804,
  4094571909,
  275423344,
  430227734,
  506948616,
  659060556,
  883997877,
  958139571,
  1322822218,
  1537002063,
  1747873779,
  1955562222,
  2024104815,
  2227730452,
  2361852424,
  2428436474,
  2756734187,
  3204031479,
  3329325298
]);

// src/core/ids.ts
function newId() {
  const c2 = typeof crypto !== "undefined" ? crypto : void 0;
  if (c2 && typeof c2.randomUUID === "function") return c2.randomUUID();
  const b = new Uint8Array(16);
  if (c2?.getRandomValues) c2.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = b[6] & 15 | 64;
  b[8] = b[8] & 63 | 128;
  return formatUuid(b);
}
function formatUuid(b) {
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

// src/core/query.ts
function isRangeCondition(c2) {
  return typeof c2 === "object" && c2 !== null && !Array.isArray(c2) && ("gte" in c2 || "lte" in c2) && Object.keys(c2).every((k) => k === "gte" || k === "lte");
}
function isInCondition(c2) {
  return typeof c2 === "object" && c2 !== null && !Array.isArray(c2) && Object.keys(c2).length === 1 && "in" in c2 && Array.isArray(c2.in);
}
function isNeCondition(c2) {
  return typeof c2 === "object" && c2 !== null && !Array.isArray(c2) && Object.keys(c2).length === 1 && "ne" in c2;
}
function same(a, b) {
  if (b === null) return a === null || a === void 0;
  return a === b;
}
function compareValues(a, b) {
  const an = a === null || a === void 0;
  const bn = b === null || b === void 0;
  if (an || bn) return an && bn ? 0 : an ? -1 : 1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (typeof a === "boolean" && typeof b === "boolean") return Number(a) - Number(b);
  const as = String(a);
  const bs = String(b);
  return as < bs ? -1 : as > bs ? 1 : 0;
}
function matchesCondition(value, cond) {
  if (isInCondition(cond)) return cond.in.some((v) => same(value, v));
  if (isNeCondition(cond)) return !same(value, cond.ne);
  if (isRangeCondition(cond)) {
    if (value === null || value === void 0) return false;
    if (cond.gte !== void 0 && compareValues(value, cond.gte) < 0) return false;
    if (cond.lte !== void 0 && compareValues(value, cond.lte) > 0) return false;
    return true;
  }
  return same(value, cond);
}
function matchesWhere(record, where) {
  if (!where) return true;
  for (const key of Object.keys(where)) {
    const cond = where[key];
    if (cond === void 0) continue;
    if (!matchesCondition(record[key], cond)) return false;
  }
  return true;
}
function applyQuery(records, query = {}) {
  let out = records.filter((r) => matchesWhere(r, query.where));
  if (query.orderBy?.length) {
    const order = query.orderBy;
    out = [...out].sort((a, b) => {
      for (const o of order) {
        const c2 = compareValues(a[o.field], b[o.field]);
        if (c2 !== 0) return o.dir === "desc" ? -c2 : c2;
      }
      return 0;
    });
  }
  const start = Math.max(0, query.offset ?? 0);
  const end = query.limit === void 0 ? void 0 : start + Math.max(0, query.limit);
  return out.slice(start, end);
}

// src/storage/supabase/schemaVersion.ts
var SCHEMA_VERSION = 6;
var OUTDATED_MESSAGE = "The Supabase project has an older version of Schola's tables. Run the update script for Schola's tables (supabase/updates) as described in the Supabase setup guide, Part 11. Nothing you have entered is lost.";

// src/storage/supabase/errors.ts
var ERROR_KEY = "supabase";
var OFFLINE_MESSAGE = "Schola cannot reach its Supabase database. Check the internet connection and try again. Nothing was saved.";
var PAUSED_MESSAGE = 'Schola cannot reach its Supabase database. Your Supabase project may be paused: free projects pause after about a week without use. Sign in at supabase.com, open the project and choose "Restore project" (it takes a few minutes), then try again. Nothing was saved.';
var NOT_INSTALLED_MESSAGE = "The Supabase project does not have Schola's tables yet (or has an older version of them). Run the Schola SQL in the project's SQL editor as described in the Supabase setup guide, then try again.";
var SIGNED_OUT_MESSAGE = "Your sign-in has expired. Please sign in again. Nothing was saved.";
var DEFAULT_PERMISSION = new PermissionError().message;
function ownMessage(e) {
  const m = e.message ?? "";
  return /Nothing was saved\.|Nothing was changed|Please sign in first\.|Schola already has an administrator|invitation function/.test(m) ? m : null;
}
var INVALID_VALUE_CODES = /* @__PURE__ */ new Set(["23514", "22P02", "22007", "22008", "22003", "23502", "22001", "22023", "22P05", "2201B"]);
var OUTDATED_CODES = /* @__PURE__ */ new Set(["42703", "PGRST204"]);
var NOT_INSTALLED_CODES = /* @__PURE__ */ new Set(["42P01", "42883", "PGRST202", "PGRST205", "PGRST200"]);
function isNetworkFailure(status, e) {
  if (status === 0) return true;
  const m = e?.message ?? "";
  return /Failed to fetch|NetworkError|Load failed|fetch failed|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ETIMEDOUT/i.test(m);
}
function looksPaused(status, e) {
  if (status === 540) return true;
  const text3 = `${e?.message ?? ""} ${e?.hint ?? ""} ${e?.details ?? ""}`;
  if (/paused|project is not active|Project not specified|upstream connect error/i.test(text3)) return true;
  return status === 502 || status === 503 || status === 504 || status !== void 0 && status >= 520 && status <= 530;
}
function toScholaError(e, status, ctx) {
  const code = e?.code ?? "";
  const saved = ctx.action === "write" ? " Nothing was saved." : "";
  if (isNetworkFailure(status, e)) return new StorageError("unavailable", OFFLINE_MESSAGE, ERROR_KEY);
  if (looksPaused(status, e)) return new StorageError("unavailable", PAUSED_MESSAGE, ERROR_KEY);
  switch (code) {
    case "SCH01":
      return new DomainError("last-admin", e?.message ?? "Schola needs at least one active administrator.");
    case "SCH03":
      return new DomainError("full", e?.message ?? "This offering is full. Nothing was saved.");
    case "SCH04":
      return new DomainError("already-enrolled", e?.message ?? "This person already has a place in this offering. Nothing was saved.");
    case "SCH05":
      return new DomainError("admin-exists", e?.message ?? "Schola already has an administrator.");
    case "SCH06":
      return new DomainError("code-unavailable", "Could not make a new confirmation code. Please try again.");
    case "23505":
      return ctx.collection && ctx.id ? new ConflictError(ctx.collection, ctx.id) : new ValidationError(`That would make a duplicate record.${saved}`);
    case "PGRST116":
      return new NotFoundError(ctx.collection ?? "record", ctx.id ?? "");
    default:
      break;
  }
  if (code.startsWith("PGRST30") || status === 401 && code !== "42501") return new PermissionError(SIGNED_OUT_MESSAGE);
  if (code === "42501" || status === 403 || status === 401) return new PermissionError(ownMessage(e ?? {}) ?? DEFAULT_PERMISSION);
  if (OUTDATED_CODES.has(code)) return new StorageError("not-ready", OUTDATED_MESSAGE, ERROR_KEY);
  if (NOT_INSTALLED_CODES.has(code)) return new StorageError("not-ready", NOT_INSTALLED_MESSAGE, ERROR_KEY);
  if (INVALID_VALUE_CODES.has(code)) {
    return new ValidationError(`The database refused a value in this record (${e?.message ?? "invalid value"}).${saved}`);
  }
  if (ownMessage(e ?? {})) return new DomainError("refused", ownMessage(e ?? {}));
  const detail = e?.message ? ` (${e.message})` : "";
  return new StorageError(
    ctx.action === "write" ? "write-failed" : "unavailable",
    `Supabase could not ${ctx.action === "write" ? "save this" : "load the data"}${detail}.${saved}`,
    ERROR_KEY
  );
}
function fromThrown(err, ctx) {
  if (err instanceof DomainError || err instanceof StorageError || err instanceof PermissionError || err instanceof ValidationError || err instanceof ConflictError || err instanceof NotFoundError) return err;
  const message = err instanceof Error ? err.message : String(err);
  return toScholaError({ message, code: err?.code ?? "" }, isNetworkFailure(void 0, { message }) ? 0 : void 0, ctx);
}

// src/storage/supabase/fields.ts
var REQ = { optional: false, nullable: false };
var OPT = { optional: true, nullable: false };
var NUL = { optional: false, nullable: true };
var OPT_NUL = { optional: true, nullable: true };
function c(type, flags, column) {
  return column === void 0 ? { type, ...flags } : { type, column, ...flags };
}
var settings = {
  schemaVersion: c("int", REQ),
  org: c("jsonb", REQ),
  termSystem: c("text", REQ),
  currentTermId: c("uuid", NUL),
  offeringKinds: c("jsonb", REQ),
  categories: c("jsonb", REQ),
  customFields: c("jsonb", REQ),
  policies: c("jsonb", REQ),
  registration: c("jsonb", REQ),
  membership: c("jsonb", REQ),
  communications: c("jsonb", REQ),
  timezone: c("text", REQ),
  currency: c("text", REQ),
  weekStartsOn: c("int", REQ),
  setupMode: c("text", NUL),
  setupCompletedAt: c("timestamptz", NUL),
  sitePages: c("jsonb", OPT),
  positions: c("jsonb", OPT),
  finance: c("jsonb", OPT),
  awardsProgram: c("jsonb", OPT),
  home: c("jsonb", OPT),
  directory: c("jsonb", OPT),
  daysOff: c("jsonb", OPT)
};
var users = {
  email: c("text", REQ),
  displayName: c("text", REQ),
  roles: c("jsonb", REQ),
  active: c("bool", REQ),
  presenterId: c("uuid", NUL),
  lastSignInAt: c("timestamptz", NUL),
  accessApproval: c("jsonb", OPT_NUL),
  catalogLimits: c("jsonb", OPT_NUL)
};
var terms = {
  name: c("text", REQ),
  code: c("text", REQ),
  sequence: c("int", REQ),
  startDate: c("date", NUL),
  endDate: c("date", NUL),
  registrationOpens: c("date", NUL),
  registrationCloses: c("date", NUL),
  status: c("text", REQ),
  notes: c("text", OPT)
};
var series = {
  name: c("text", REQ),
  pattern: c("text", REQ),
  start: c("int", REQ, "start_number"),
  end: c("int", NUL, "end_number"),
  kinds: c("jsonb", REQ),
  perTerm: c("bool", REQ),
  active: c("bool", REQ)
};
var presenters = {
  name: c("text", REQ),
  sortName: c("text", OPT),
  bio: c("text", REQ),
  photoUrl: c("text", OPT),
  photoAttachmentId: c("uuid", OPT_NUL),
  email: c("text", OPT),
  phone: c("text", OPT),
  street: c("text", OPT),
  city: c("text", OPT),
  state: c("text", OPT),
  zip: c("text", OPT),
  website: c("text", OPT),
  defaultFeeCents: c("bigint", REQ),
  taxFormOnFile: c("bool", REQ),
  notes: c("text", OPT),
  active: c("bool", REQ),
  custom: c("jsonb", REQ)
};
var hosts = {
  name: c("text", REQ),
  kind: c("text", REQ),
  contactName: c("text", OPT),
  email: c("text", OPT),
  phone: c("text", OPT),
  notes: c("text", OPT),
  active: c("bool", REQ)
};
var venues = {
  name: c("text", REQ),
  room: c("text", OPT),
  street: c("text", OPT),
  city: c("text", OPT),
  state: c("text", OPT),
  zip: c("text", OPT),
  capacity: c("int", NUL),
  accessibilityNotes: c("text", OPT),
  directions: c("text", OPT),
  active: c("bool", REQ)
};
var attachments = {
  name: c("text", REQ),
  mimeType: c("text", REQ),
  size: c("bigint", REQ),
  purpose: c("text", REQ),
  offeringId: c("uuid", NUL),
  presenterId: c("uuid", NUL),
  blobKey: c("text", REQ)
};
var offerings = {
  termId: c("uuid", NUL),
  number: c("text", REQ),
  title: c("text", REQ),
  subtitle: c("text", OPT),
  description: c("text", REQ),
  catalogBlurb: c("text", OPT),
  kind: c("text", REQ),
  category: c("text", REQ),
  status: c("text", REQ),
  presenterIds: c("jsonb", REQ),
  hostId: c("uuid", NUL),
  venueId: c("uuid", NUL),
  locationNote: c("text", OPT),
  schedule: c("jsonb", REQ),
  topics: c("jsonb", OPT),
  capacity: c("int", NUL),
  minimum: c("int", OPT_NUL),
  feeCents: c("bigint", REQ),
  memberFeeCents: c("bigint", NUL),
  doorPriceCents: c("bigint", NUL),
  presenterFeeCents: c("bigint", REQ),
  otherCostCents: c("bigint", REQ),
  registrationCloses: c("date", OPT_NUL),
  imageUrl: c("text", OPT),
  imageAttachmentId: c("uuid", OPT_NUL),
  imageCredit: c("text", OPT),
  catalogOrder: c("int", OPT),
  featured: c("bool", OPT),
  setup: c("jsonb", OPT_NUL),
  poster: c("jsonb", OPT_NUL),
  custom: c("jsonb", REQ)
};
var people = {
  firstName: c("text", REQ),
  lastName: c("text", REQ),
  studentNumber: c("text", OPT),
  email: c("text", OPT),
  phone: c("text", OPT),
  cellPhone: c("text", OPT),
  building: c("text", OPT),
  unit: c("text", OPT),
  unlisted: c("bool", OPT),
  street: c("text", OPT),
  city: c("text", OPT),
  state: c("text", OPT),
  zip: c("text", OPT),
  birthDate: c("date", NUL),
  memberStatus: c("text", REQ),
  memberSince: c("date", NUL),
  emergencyContactName: c("text", OPT),
  emergencyContactPhone: c("text", OPT),
  accessibilityNeeds: c("text", OPT),
  contactPrefs: c("jsonb", REQ),
  howHeard: c("text", OPT),
  notes: c("text", OPT),
  mergedIntoId: c("uuid", NUL),
  notDuplicateOfIds: c("jsonb", OPT),
  custom: c("jsonb", REQ)
};
var registrations = {
  personId: c("uuid", REQ),
  termId: c("uuid", NUL),
  source: c("text", REQ),
  status: c("text", REQ),
  confirmationCode: c("text", REQ),
  submittedAt: c("timestamptz", REQ),
  enteredByUserId: c("uuid", NUL),
  totalCents: c("bigint", REQ),
  confirmation: c("jsonb", REQ),
  notes: c("text", OPT),
  custom: c("jsonb", REQ)
};
var enrollments = {
  registrationId: c("uuid", NUL),
  personId: c("uuid", REQ),
  offeringId: c("uuid", REQ),
  priceCents: c("bigint", REQ),
  status: c("text", REQ),
  waitlistPosition: c("int", NUL),
  custom: c("jsonb", REQ)
};
var batches = {
  label: c("text", REQ),
  preparedByName: c("text", REQ),
  preparedAt: c("timestamptz", REQ),
  depositedOn: c("date", NUL),
  notes: c("text", OPT),
  countedCents: c("bigint", OPT_NUL)
};
var payments = {
  personId: c("uuid", NUL),
  registrationId: c("uuid", NUL),
  offeringId: c("uuid", NUL),
  termId: c("uuid", NUL),
  kind: c("text", REQ),
  method: c("text", REQ),
  amountCents: c("bigint", REQ),
  receivedOn: c("date", REQ),
  checkNumber: c("text", OPT),
  reference: c("text", OPT),
  batchId: c("uuid", NUL),
  recordedByUserId: c("uuid", NUL),
  notes: c("text", OPT),
  reversesPaymentId: c("uuid", OPT_NUL),
  fund: c("text", OPT),
  thankedOn: c("date", OPT_NUL),
  thankedBy: c("text", OPT)
};
var expenses = {
  offeringId: c("uuid", NUL),
  termId: c("uuid", NUL),
  presenterId: c("uuid", NUL),
  kind: c("text", REQ),
  payee: c("text", REQ),
  amountCents: c("bigint", REQ),
  paidOn: c("date", NUL),
  checkNumber: c("text", OPT),
  notes: c("text", OPT),
  method: c("text", OPT_NUL),
  fund: c("text", OPT),
  voucherDate: c("date", OPT_NUL),
  voucherNumber: c("text", OPT)
};
var sessions = {
  offeringId: c("uuid", REQ),
  date: c("date", REQ, "session_date"),
  held: c("bool", REQ),
  walkInCount: c("int", REQ),
  notes: c("text", OPT),
  calledOffReason: c("text", OPT),
  recordedByUserId: c("uuid", NUL)
};
var attendance = {
  offeringId: c("uuid", REQ),
  date: c("date", REQ, "session_date"),
  personId: c("uuid", REQ),
  present: c("bool", REQ)
};
var bookings = {
  termId: c("uuid", NUL),
  title: c("text", REQ),
  kind: c("text", REQ),
  category: c("text", REQ),
  // Column names that are not SQL words, as in sessions.
  date: c("date", NUL, "booking_date"),
  start: c("text", NUL, "start_time"),
  end: c("text", NUL, "end_time"),
  venueId: c("uuid", NUL),
  presenterId: c("uuid", NUL),
  presenterName: c("text", REQ),
  presenterEmail: c("text", OPT),
  presenterPhone: c("text", OPT),
  abstract: c("text", REQ),
  bio: c("text", REQ),
  honorariumCents: c("bigint", REQ),
  honorariumAuthorizedOn: c("date", NUL),
  honorariumAuthorizedBy: c("text", OPT),
  hostId: c("uuid", NUL),
  notes: c("text", OPT),
  bookedByUserId: c("uuid", NUL),
  bookedByName: c("text", REQ),
  status: c("text", REQ),
  decidedOn: c("date", NUL),
  decidedBy: c("text", OPT),
  decisionNote: c("text", OPT),
  offeringId: c("uuid", NUL)
};
var documents = {
  title: c("text", REQ),
  kind: c("text", REQ),
  date: c("date", NUL, "document_date"),
  body: c("text", REQ),
  link: c("text", OPT),
  keptAt: c("text", OPT),
  status: c("text", REQ)
};
var awards = {
  year: c("int", REQ, "award_year"),
  applicantName: c("text", REQ),
  email: c("text", OPT),
  phone: c("text", OPT),
  affiliation: c("text", OPT),
  college: c("text", REQ),
  program: c("text", OPT),
  statement: c("text", OPT),
  interviewNotes: c("text", OPT),
  status: c("text", REQ),
  amountCents: c("bigint", NUL),
  approvedOn: c("date", NUL),
  payouts: c("jsonb", REQ)
};
var videos = {
  title: c("text", REQ),
  presenterName: c("text", OPT),
  description: c("text", OPT),
  url: c("text", REQ),
  recordedOn: c("date", NUL),
  offeringId: c("uuid", NUL),
  termId: c("uuid", NUL),
  permissionOnFile: c("bool", REQ),
  published: c("bool", REQ)
};
var savedReports = {
  name: c("text", REQ),
  description: c("text", OPT),
  parts: c("jsonb", REQ),
  ownerUserId: c("uuid", NUL),
  ownerName: c("text", OPT),
  shared: c("bool", REQ)
};
var catalogs = {
  termId: c("uuid", NUL),
  name: c("text", REQ),
  status: c("text", REQ),
  look: c("jsonb", REQ),
  sections: c("jsonb", REQ),
  cover: c("jsonb", NUL),
  printed: c("jsonb", NUL)
};
var messages = {
  channel: c("text", REQ),
  purpose: c("text", REQ),
  subject: c("text", OPT),
  recipientCount: c("int", REQ),
  termId: c("uuid", NUL),
  offeringIds: c("jsonb", REQ),
  status: c("text", REQ),
  sentAt: c("timestamptz", NUL),
  sentByUserId: c("uuid", NUL),
  error: c("text", OPT)
};
var audit = {
  at: c("timestamptz", REQ),
  userId: c("uuid", NUL),
  userName: c("text", OPT),
  action: c("text", REQ),
  collection: c("text", OPT),
  // Text, not uuid: the settings record's id is 'settings'.
  recordId: c("text", OPT),
  summary: c("text", REQ)
};
var FIELD_TABLES = {
  settings,
  users,
  terms,
  series,
  presenters,
  hosts,
  venues,
  attachments,
  offerings,
  people,
  registrations,
  enrollments,
  batches,
  payments,
  expenses,
  sessions,
  attendance,
  bookings,
  documents,
  awards,
  videos,
  savedReports,
  catalogs,
  messages,
  audit
};
var TABLE_NAMES = {
  settings: "settings",
  users: "app_users",
  terms: "terms",
  series: "series",
  presenters: "presenters",
  hosts: "hosts",
  venues: "venues",
  attachments: "attachments",
  offerings: "offerings",
  people: "people",
  registrations: "registrations",
  enrollments: "enrollments",
  batches: "batches",
  payments: "payments",
  expenses: "expenses",
  sessions: "sessions",
  attendance: "attendance",
  bookings: "bookings",
  documents: "documents",
  awards: "awards",
  videos: "videos",
  savedReports: "saved_reports",
  catalogs: "catalogs",
  messages: "messages",
  audit: "audit"
};
var READ_FROM = { people: "people_visible" };
function snakeCase(field) {
  return field.replace(/[A-Z]/g, (ch) => `_${ch.toLowerCase()}`);
}
function buildSpec(collection) {
  const table = FIELD_TABLES[collection];
  return {
    collection,
    table: TABLE_NAMES[collection],
    readFrom: READ_FROM[collection] ?? TABLE_NAMES[collection],
    idType: collection === "settings" ? "text" : "uuid",
    columns: Object.entries(table).map(([field, s]) => ({
      field,
      column: s.column ?? snakeCase(field),
      type: s.type,
      optional: s.optional,
      nullable: s.nullable
    }))
  };
}
var TABLE_SPECS = Object.fromEntries(
  Object.keys(FIELD_TABLES).map((name) => [name, buildSpec(name)])
);
var BASE_COLUMNS = ["id", "version", "created_at", "updated_at", "extra"];
function selectList(spec) {
  return [...BASE_COLUMNS, ...spec.columns.map((c2) => c2.column)].join(",");
}

// src/storage/supabase/mapping.ts
var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
var TIMESTAMP_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
var INT_MIN = -2147483648;
var INT_MAX = 2147483647;
var UNDEFINED_MARKER = Object.freeze({ $undefined: true });
var UNKNOWN_PREFIX = "+";
function isUuid(v) {
  return typeof v === "string" && UUID_RE.test(v);
}
function isCanonicalTimestamp(v) {
  if (typeof v !== "string" || !TIMESTAMP_RE.test(v)) return false;
  const t = Date.parse(v);
  return Number.isFinite(t) && new Date(t).toISOString() === v;
}
var NO = /* @__PURE__ */ Symbol("does not fit the column");
function toColumnValue(type, v) {
  switch (type) {
    case "uuid":
      return isUuid(v) ? v : NO;
    case "text":
      return typeof v === "string" && !v.includes("\0") ? v : NO;
    case "int":
      return typeof v === "number" && Number.isInteger(v) && v >= INT_MIN && v <= INT_MAX ? v : NO;
    case "bigint":
      return typeof v === "number" && Number.isSafeInteger(v) ? v : NO;
    case "bool":
      return typeof v === "boolean" ? v : NO;
    case "date":
      return isISODate(v) ? v : NO;
    case "timestamptz":
      return isCanonicalTimestamp(v) ? v : NO;
    case "jsonb":
      return v === void 0 || v === null ? NO : v;
  }
}
function fitsColumn(type, v) {
  return toColumnValue(type, v) !== NO;
}
function fromColumnValue(type, v) {
  switch (type) {
    case "timestamptz": {
      const t = Date.parse(String(v));
      return Number.isFinite(t) ? new Date(t).toISOString() : v;
    }
    case "int":
    case "bigint":
      return typeof v === "string" ? Number(v) : v;
    case "date":
      return typeof v === "string" ? v.slice(0, 10) : v;
    default:
      return v;
  }
}
function clone(v) {
  return v === void 0 ? v : JSON.parse(JSON.stringify(v));
}
function place(spec, v) {
  if (v === void 0) {
    return spec.nullable && !spec.optional ? { column: null, extra: { value: UNDEFINED_MARKER } } : { column: null };
  }
  if (v === null) {
    return spec.nullable && !spec.optional ? { column: null } : { column: null, extra: { value: null } };
  }
  const col = toColumnValue(spec.type, v);
  return col === NO ? { column: null, extra: { value: clone(v) } } : { column: clone(col) };
}
var BASE_KEYS = /* @__PURE__ */ new Set(["id", "createdAt", "updatedAt", "version"]);
function recordToRow(spec, record, opts) {
  const row = { id: record.id };
  const extra = {};
  for (const col of spec.columns) {
    const p = place(col, record[col.field]);
    row[col.column] = p.column;
    if (p.extra) extra[col.column] = p.extra.value;
  }
  const known = new Set(spec.columns.map((c2) => c2.field));
  for (const [k, v] of Object.entries(record)) {
    if (BASE_KEYS.has(k) || known.has(k) || v === void 0) continue;
    extra[UNKNOWN_PREFIX + k] = clone(v);
  }
  if (opts.withBase) {
    const version = record.version;
    if (typeof version !== "number" || !Number.isInteger(version) || version < 0 || version > INT_MAX) {
      throw new ValidationError("A record could not be copied because its version number is not a whole number.", { version: "Not a whole number." });
    }
    row.version = version;
    for (const [field, column] of [["createdAt", "created_at"], ["updatedAt", "updated_at"]]) {
      const v = record[field];
      if (isCanonicalTimestamp(v)) {
        row[column] = v;
      } else {
        const t = typeof v === "string" ? Date.parse(v) : NaN;
        row[column] = Number.isFinite(t) ? new Date(t).toISOString() : "1970-01-01T00:00:00.000Z";
        extra[column] = v === void 0 ? UNDEFINED_MARKER : clone(v);
      }
    }
  }
  row.extra = extra;
  return row;
}
function patchToRow(spec, patch) {
  const row = {};
  const set = {};
  const unset = [];
  const byField = new Map(spec.columns.map((c2) => [c2.field, c2]));
  for (const [k, v] of Object.entries(patch)) {
    if (BASE_KEYS.has(k)) continue;
    const col = byField.get(k);
    if (!col) {
      if (v === void 0) unset.push(UNKNOWN_PREFIX + k);
      else set[UNKNOWN_PREFIX + k] = clone(v);
      continue;
    }
    const p = place(col, v);
    row[col.column] = p.column;
    if (p.extra) set[col.column] = p.extra.value;
    else unset.push(col.column);
  }
  const instruction = { $patch: true, set, unset };
  row.extra = instruction;
  return row;
}
function isUndefinedMarker(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v) && Object.keys(v).length === 1 && v.$undefined === true;
}
function rowToRecord(spec, row) {
  const extra = row.extra && typeof row.extra === "object" && !Array.isArray(row.extra) ? row.extra : {};
  const has = (k) => Object.prototype.hasOwnProperty.call(extra, k);
  const out = { id: row.id };
  for (const [field, column] of [["createdAt", "created_at"], ["updatedAt", "updated_at"]]) {
    if (has(column)) {
      if (!isUndefinedMarker(extra[column])) out[field] = clone(extra[column]);
    } else {
      out[field] = fromColumnValue("timestamptz", row[column]);
    }
  }
  out.version = fromColumnValue("int", row.version);
  for (const col of spec.columns) {
    if (has(col.column)) {
      const v2 = extra[col.column];
      if (!isUndefinedMarker(v2)) out[col.field] = clone(v2);
      continue;
    }
    const v = row[col.column];
    if (v === null || v === void 0) {
      if (col.nullable && !col.optional) out[col.field] = null;
      continue;
    }
    out[col.field] = clone(fromColumnValue(col.type, v));
  }
  for (const [k, v] of Object.entries(extra)) {
    if (k.startsWith(UNKNOWN_PREFIX)) out[k.slice(UNKNOWN_PREFIX.length)] = clone(v);
  }
  return out;
}
function validId(spec, id) {
  return spec.idType === "uuid" ? isUuid(id) : typeof id === "string" && id === "settings";
}

// src/storage/supabase/query.ts
function literal(v) {
  if (typeof v === "string") return `"${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
  return String(v);
}
function isRange(c2) {
  return typeof c2 === "object" && c2 !== null && !Array.isArray(c2) && ("gte" in c2 || "lte" in c2) && Object.keys(c2).every((k) => k === "gte" || k === "lte");
}
function isIn(c2) {
  return typeof c2 === "object" && c2 !== null && !Array.isArray(c2) && Object.keys(c2).length === 1 && "in" in c2 && Array.isArray(c2.in);
}
function isNe(c2) {
  return typeof c2 === "object" && c2 !== null && !Array.isArray(c2) && Object.keys(c2).length === 1 && "ne" in c2;
}
function rangeBound(col, op, v) {
  if (v === null || v === void 0) return null;
  if (col.type === "timestamptz" && !isCanonicalTimestamp(v)) {
    if (!isISODate(v)) return null;
    return op === "gte" ? `${col.column}.gte.${literal(`${v}T00:00:00.000Z`)}` : `${col.column}.lt.${literal(`${v}T00:00:00.000Z`)}`;
  }
  if (!fitsColumn(col.type, v)) return null;
  return `${col.column}.${op}.${literal(v)}`;
}
function conditionTerm(col, cond) {
  if (col.type === "jsonb") return { term: null, exact: false };
  if (isIn(cond)) {
    if (cond.in.length === 0) return { term: null, exact: true, empty: true };
    const values = cond.in.filter((v2) => v2 !== null && v2 !== void 0);
    if (!values.every((v2) => fitsColumn(col.type, v2))) return { term: null, exact: false };
    const parts2 = [];
    if (values.length) parts2.push(`${col.column}.in.(${values.map(literal).join(",")})`);
    if (values.length < cond.in.length) parts2.push(`${col.column}.is.null`);
    return { term: parts2.length === 1 ? parts2[0] : `or(${parts2.join(",")})`, exact: true };
  }
  if (isNe(cond)) {
    const v2 = cond.ne;
    if (v2 === null || v2 === void 0) return { term: `${col.column}.not.is.null`, exact: true };
    if (!fitsColumn(col.type, v2)) return { term: null, exact: false };
    return { term: `or(${col.column}.neq.${literal(v2)},${col.column}.is.null)`, exact: true };
  }
  if (isRange(cond)) {
    const parts2 = [];
    for (const op of ["gte", "lte"]) {
      if (cond[op] === void 0) continue;
      const b = rangeBound(col, op, cond[op]);
      if (b === null) return { term: null, exact: false };
      parts2.push(b);
    }
    if (!parts2.length) return { term: `${col.column}.not.is.null`, exact: true };
    const range = parts2.length === 1 ? parts2[0] : `and(${parts2.join(",")})`;
    return { term: `or(${range},extra->${col.column}.not.is.null)`, exact: true };
  }
  const v = cond;
  if (v === null) return { term: `${col.column}.is.null`, exact: true };
  if (!fitsColumn(col.type, v)) return { term: null, exact: false };
  return { term: `${col.column}.eq.${literal(v)}`, exact: true };
}
function planQuery(spec, query = {}) {
  const byField = new Map(spec.columns.map((c2) => [c2.field, c2]));
  const plan = { terms: [], columns: [], clientOnly: false, empty: false, order: [] };
  const where = query.where ?? {};
  for (const [field, cond] of Object.entries(where)) {
    if (cond === void 0) continue;
    const col = byField.get(field);
    if (field === "id" || field === "createdAt" || field === "updatedAt" || field === "version") {
      const base = baseColumn(field, spec.idType);
      const t2 = conditionTerm(base, cond);
      if (t2.empty) plan.empty = true;
      if (t2.term) plan.terms.push(t2.term);
      if (!t2.exact) plan.clientOnly = true;
      plan.columns.push(base.column);
      continue;
    }
    if (!col) {
      plan.clientOnly = true;
      continue;
    }
    const t = conditionTerm(col, cond);
    if (t.empty) plan.empty = true;
    if (t.term) plan.terms.push(t.term);
    if (!t.exact) plan.clientOnly = true;
    plan.columns.push(col.column);
  }
  for (const o of query.orderBy ?? []) {
    const isBase = o.field === "id" || o.field === "createdAt" || o.field === "updatedAt" || o.field === "version";
    const col = isBase ? baseColumn(o.field, spec.idType) : byField.get(o.field);
    if (!col || col.type === "jsonb") {
      plan.order = null;
      break;
    }
    const ascending = o.dir !== "desc";
    plan.order.push({ column: col.column, ascending, nullsFirst: ascending });
    plan.columns.push(col.column);
  }
  plan.columns = [...new Set(plan.columns)];
  return plan;
}
function baseColumn(field, idType) {
  switch (field) {
    case "id":
      return { field, column: "id", type: idType, optional: false, nullable: false };
    case "version":
      return { field, column: "version", type: "int", optional: false, nullable: false };
    case "createdAt":
      return { field, column: "created_at", type: "timestamptz", optional: false, nullable: false };
    default:
      return { field, column: "updated_at", type: "timestamptz", optional: false, nullable: false };
  }
}
function combinedFilter(plan) {
  return plan.terms.length ? `and(${plan.terms.join(",")})` : null;
}
function overrideFilter(columns) {
  const cols = columns.filter((c2) => !["id", "version", "extra"].includes(c2));
  return cols.length ? cols.map((c2) => `extra->${c2}.not.is.null`).join(",") : null;
}

// src/storage/supabase/store.ts
var PAGE_SIZE = 1e3;
var WRITE_CHUNK = 500;
var RAW_WRITE_HEADER = "x-schola-put-many";
var ATTACHMENTS_BUCKET = "attachments";
async function run(request, ctx) {
  let res;
  try {
    res = await request;
  } catch (err) {
    throw fromThrown(err, ctx);
  }
  if (res.error) throw toScholaError(res.error, res.status, ctx);
  return res;
}
var SupabaseCollection = class {
  constructor(name, store) {
    this.name = name;
    this.store = store;
    this.spec = store.server ? { ...TABLE_SPECS[name], readFrom: TABLE_SPECS[name].table } : TABLE_SPECS[name];
    this.cols = selectList(this.spec);
  }
  name;
  store;
  spec;
  cols;
  get db() {
    return this.store.client;
  }
  toRecord(row) {
    return rowToRecord(this.spec, row);
  }
  async get(id) {
    if (!validId(this.spec, id)) return null;
    const res = await run(
      this.db.from(this.spec.readFrom).select(this.cols).eq("id", id).maybeSingle(),
      { collection: this.name, id, action: "read" }
    );
    return res.data ? this.toRecord(res.data) : null;
  }
  /** Every row matching the plan's server filter (in pages), as records. */
  async fetchAll(filter) {
    const out = [];
    for (let from = 0; ; from += PAGE_SIZE) {
      let q = this.db.from(this.spec.readFrom).select(this.cols);
      if (filter) q = q.or(filter);
      q = q.order("created_at", { ascending: true }).order("id", { ascending: true }).range(from, from + PAGE_SIZE - 1);
      const res = await run(q, { collection: this.name, action: "read" });
      const rows = res.data ?? [];
      for (const r of rows) out.push(this.toRecord(r));
      if (rows.length < PAGE_SIZE) return out;
    }
  }
  /** Whether any row matching `filter` keeps a value in `extra` for one of these columns. */
  async anyOverrides(filter, columns) {
    const overrides = overrideFilter(columns);
    if (!overrides) return false;
    const q = this.db.from(this.spec.readFrom).select("id").or(filter ? `and(or(${overrides}),${filter})` : overrides);
    const res = await run(q.limit(1), { collection: this.name, action: "read" });
    return (res.data ?? []).length > 0;
  }
  async list(query = {}) {
    const plan = planQuery(this.spec, query);
    if (plan.empty) return [];
    const filter = combinedFilter(plan);
    const paged = query.limit !== void 0 || (query.offset ?? 0) > 0;
    if (paged && !plan.clientOnly && plan.order !== null && !await this.anyOverrides(filter, plan.columns)) {
      let q = this.db.from(this.spec.readFrom).select(this.cols);
      if (filter) q = q.or(filter);
      for (const o of plan.order) q = q.order(o.column, { ascending: o.ascending, nullsFirst: o.nullsFirst });
      q = q.order("created_at", { ascending: true }).order("id", { ascending: true });
      const start = Math.max(0, query.offset ?? 0);
      const count = query.limit === void 0 ? void 0 : Math.max(0, query.limit);
      if (count === 0) return [];
      if (count !== void 0 && count <= PAGE_SIZE) {
        const res = await run(
          q.range(start, start + count - 1),
          { collection: this.name, action: "read" }
        );
        return (res.data ?? []).map((r) => this.toRecord(r));
      }
    }
    return applyQuery(await this.fetchAll(filter), query);
  }
  async count(query = {}) {
    const plan = planQuery(this.spec, { where: query.where });
    if (plan.empty) return 0;
    const filter = combinedFilter(plan);
    if (!plan.clientOnly && !await this.anyOverrides(filter, plan.columns)) {
      let q = this.db.from(this.spec.readFrom).select("id", { count: "exact", head: true });
      if (filter) q = q.or(filter);
      const res = await run(q, { collection: this.name, action: "read" });
      return res.count ?? 0;
    }
    return applyQuery(await this.fetchAll(filter), { where: query.where }).length;
  }
  async insert(record) {
    const input = record;
    const id = input.id ?? (this.spec.idType === "uuid" ? newId() : "settings");
    if (!validId(this.spec, id)) {
      throw new ValidationError(this.spec.idType === "uuid" ? "This record could not be saved: its id is not in the form Supabase needs. Nothing was saved." : 'The settings record must have the id "settings". Nothing was saved.', { id: "Not a valid id." });
    }
    const row = recordToRow(this.spec, { ...input, id }, { withBase: false });
    const res = await run(
      this.db.from(this.spec.table).insert(row).select(this.cols).single(),
      { collection: this.name, id, action: "write" }
    );
    this.store.changed(this.name);
    return this.toRecord(res.data);
  }
  /** After a write that changed no row: missing, changed by someone else, or not allowed? */
  async whyNothingChanged(id, expectedVersion) {
    const cur = await this.get(id);
    if (!cur) return new NotFoundError(this.name, id);
    if (expectedVersion !== void 0 && cur.version !== expectedVersion) {
      return new ConflictError(this.name, id, expectedVersion, cur.version);
    }
    return new PermissionError();
  }
  async update(id, patch, options = {}) {
    if (!validId(this.spec, id)) throw new NotFoundError(this.name, id);
    const row = patchToRow(this.spec, patch);
    let q = this.db.from(this.spec.table).update(row).eq("id", id);
    if (options.expectedVersion !== void 0) q = q.eq("version", options.expectedVersion);
    const res = await run(
      q.select(this.cols),
      { collection: this.name, id, action: "write" }
    );
    const rows = res.data ?? [];
    if (rows.length === 0) throw await this.whyNothingChanged(id, options.expectedVersion);
    this.store.changed(this.name);
    if (this.spec.readFrom !== this.spec.table) {
      const back = await this.get(id);
      if (back) return back;
    }
    return this.toRecord(rows[0]);
  }
  async remove(id, options = {}) {
    if (!validId(this.spec, id)) throw new NotFoundError(this.name, id);
    let q = this.db.from(this.spec.table).delete().eq("id", id);
    if (options.expectedVersion !== void 0) q = q.eq("version", options.expectedVersion);
    const res = await run(
      q.select("id"),
      { collection: this.name, id, action: "write" }
    );
    if ((res.data ?? []).length === 0) throw await this.whyNothingChanged(id, options.expectedVersion);
    this.store.changed(this.name);
  }
  async putMany(records) {
    if (!records.length) return;
    const rows = [];
    for (const r of records) {
      if (!validId(this.spec, r.id)) {
        throw new ValidationError(
          `A ${this.name} record has an id Supabase cannot store (${String(r.id)}). Nothing was copied.`,
          { id: "Not a valid id." }
        );
      }
      rows.push(recordToRow(this.spec, r, { withBase: true }));
    }
    for (let i = 0; i < rows.length; i += WRITE_CHUNK) {
      const chunk = rows.slice(i, i + WRITE_CHUNK);
      await run(
        this.db.from(this.spec.table).upsert(chunk, { onConflict: "id" }).setHeader(RAW_WRITE_HEADER, "1"),
        { collection: this.name, action: "write" }
      );
    }
    this.store.changed(this.name);
  }
  async clear() {
    const res = await run(
      this.db.from(this.spec.table).delete().not("id", "is", null).setHeader(RAW_WRITE_HEADER, "1").select("id"),
      { collection: this.name, action: "write" }
    );
    if ((res.data ?? []).length) this.store.changed(this.name);
  }
};
function blobObjectName(key) {
  if (/^[A-Za-z0-9_-]{1,200}$/.test(key)) return key;
  const bytes = new TextEncoder().encode(key);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return `${btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}.b64`;
}
function blobKeyFromObjectName(name) {
  if (!name.endsWith(".b64")) return name;
  const b64 = name.slice(0, -4).replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - b64.length % 4) % 4));
  return new TextDecoder().decode(Uint8Array.from(bin, (c2) => c2.charCodeAt(0)));
}
var SupabaseBlobs = class {
  constructor(store) {
    this.store = store;
  }
  store;
  get bucket() {
    return this.store.client.storage.from(ATTACHMENTS_BUCKET);
  }
  fail(error, action) {
    const status = Number(error?.statusCode ?? error?.status ?? NaN);
    if (status === 403 || status === 401 || /row-level security|Unauthorized|not allowed/i.test(error?.message ?? "")) {
      return new PermissionError();
    }
    if (/Bucket not found/i.test(error?.message ?? "")) return new StorageError("not-ready", NOT_INSTALLED_MESSAGE, ERROR_KEY);
    return toScholaError({ message: error?.message }, Number.isFinite(status) ? status : void 0, { action });
  }
  async put(key, blob) {
    let res;
    try {
      res = await this.bucket.upload(blobObjectName(key), blob, { upsert: true, contentType: blob.type || "application/octet-stream" });
    } catch (err) {
      throw fromThrown(err, { action: "write" });
    }
    if (res.error) throw this.fail(res.error, "write");
  }
  async get(key) {
    let res;
    try {
      res = await this.bucket.download(blobObjectName(key));
    } catch (err) {
      throw fromThrown(err, { action: "read" });
    }
    if (res.error) {
      const e = res.error;
      const status = Number(e.statusCode ?? e.status ?? NaN);
      if (status === 404 || status === 400 || /not found/i.test(e.message ?? "")) return null;
      throw this.fail(e, "read");
    }
    return res.data;
  }
  async remove(key) {
    let res;
    try {
      res = await this.bucket.remove([blobObjectName(key)]);
    } catch (err) {
      throw fromThrown(err, { action: "write" });
    }
    if (res.error) throw this.fail(res.error, "write");
  }
  async keys() {
    const out = [];
    for (let offset = 0; ; offset += PAGE_SIZE) {
      let res;
      try {
        res = await this.bucket.list("", { limit: PAGE_SIZE, offset, sortBy: { column: "name", order: "asc" } });
      } catch (err) {
        throw fromThrown(err, { action: "read" });
      }
      if (res.error) throw this.fail(res.error, "read");
      const items = (res.data ?? []).filter((o) => o.id !== null);
      for (const o of items) out.push(blobKeyFromObjectName(o.name));
      if ((res.data ?? []).length < PAGE_SIZE) return out;
    }
  }
};
var SupabaseStore = class {
  constructor(client, options = {}) {
    this.client = client;
    this.label = options.label ?? "Supabase (online database)";
    this.realtime = options.realtime ?? true;
    this.pollIntervalMs = options.pollIntervalMs ?? 3e4;
    this.server = options.server ?? false;
    this.blobs = new SupabaseBlobs(this);
  }
  client;
  kind = "supabase";
  label;
  capabilities = {
    multiUser: true,
    enforcesPermissions: true,
    realtime: true,
    publicRegistration: true,
    scheduledJobs: true,
    attachments: true,
    transactions: false,
    offline: false
  };
  blobs;
  collections = /* @__PURE__ */ new Map();
  watches = /* @__PURE__ */ new Map();
  realtime;
  pollIntervalMs;
  server;
  closed = false;
  async open() {
    this.closed = false;
  }
  async close() {
    this.closed = true;
    for (const [name, w] of this.watches) this.stopWatching(name, w);
    this.watches.clear();
  }
  collection(name) {
    let c2 = this.collections.get(name);
    if (!c2) {
      c2 = new SupabaseCollection(name, this);
      this.collections.set(name, c2);
    }
    return c2;
  }
  async health() {
    try {
      const res = await this.client.rpc("schola_status");
      if (res.error) {
        const err = toScholaError(res.error, res.status, { action: "read" });
        return { ok: false, detail: err.message };
      }
      const s = res.data ?? {};
      if (!s.installed) return { ok: false, detail: NOT_INSTALLED_MESSAGE };
      if ((s.schemaVersion ?? 0) < SCHEMA_VERSION) {
        return { ok: false, detail: OUTDATED_MESSAGE };
      }
      return { ok: true, detail: "Connected to the Supabase project. The database checks every request against the signed-in person's roles." };
    } catch (err) {
      return { ok: false, detail: fromThrown(err, { action: "read" }).message };
    }
  }
  // ── Change notifications ───────────────────────────────────────────────────
  subscribe(name, listener) {
    let w = this.watches.get(name);
    if (!w) {
      w = { listeners: /* @__PURE__ */ new Set(), realtimeOk: false };
      this.watches.set(name, w);
      this.startWatching(name, w);
    }
    w.listeners.add(listener);
    return () => {
      const cur = this.watches.get(name);
      if (!cur) return;
      cur.listeners.delete(listener);
      if (cur.listeners.size === 0) {
        this.stopWatching(name, cur);
        this.watches.delete(name);
      }
    };
  }
  /**
   * The signed-in account changed (signed in, signed out, became administrator):
   * what may be read is different now, so every screen reads again.
   */
  accountChanged() {
    for (const w of this.watches.values()) {
      w.fingerprint = void 0;
      this.emit(w);
    }
  }
  /** Called after this app changed a collection. */
  changed(name) {
    const w = this.watches.get(name);
    if (!w) return;
    w.fingerprint = void 0;
    this.emit(w);
  }
  emit(w) {
    for (const l of [...w.listeners]) {
      try {
        l();
      } catch {
      }
    }
  }
  startWatching(name, w) {
    const spec = TABLE_SPECS[name];
    if (this.realtime && !this.closed) {
      try {
        w.channel = this.client.channel(`schola-${spec.table}-${Math.random().toString(36).slice(2)}`).on("postgres_changes", { event: "*", schema: "public", table: spec.table }, () => this.emit(w)).subscribe((status) => {
          w.realtimeOk = status === "SUBSCRIBED";
        });
      } catch {
        w.channel = void 0;
      }
    }
    if (this.pollIntervalMs > 0) {
      w.timer = setInterval(() => {
        if (w.realtimeOk && spec.readFrom === spec.table) return;
        void this.poll(name, w);
      }, this.pollIntervalMs);
    }
  }
  stopWatching(_name, w) {
    if (w.timer) clearInterval(w.timer);
    w.timer = void 0;
    if (w.channel) {
      const ch = w.channel;
      w.channel = void 0;
      void this.client.removeChannel(ch).catch(() => void 0);
    }
  }
  /** Looks for changes made elsewhere: newest change time and number of records. */
  async poll(name, w) {
    const spec = TABLE_SPECS[name];
    try {
      const [latest, total] = await Promise.all([
        this.client.from(spec.readFrom).select("updated_at").order("updated_at", { ascending: false }).limit(1),
        this.client.from(spec.readFrom).select("id", { count: "exact", head: true })
      ]);
      if (latest.error || total.error) return;
      const fp = `${latest.data?.[0]?.updated_at ?? ""}|${total.count ?? 0}`;
      if (w.fingerprint !== void 0 && fp !== w.fingerprint) this.emit(w);
      w.fingerprint = fp;
    } catch {
    }
  }
};

// src/core/mail/smtp.ts
var UNCERTAIN = "The connection broke off while this email was being sent. It may or may not have arrived.";
var line = (e) => (e.response || e.message || "unknown problem").replace(/:?\s*https?:\/\/\S+/g, "").replace(/\s+/g, " ").trim().slice(0, 300);
function smtpResult(err, handedOver = false) {
  const e = err ?? {};
  const code = e.responseCode ?? 0;
  const said = line(e);
  if (e.code === "EAUTH" || [530, 534, 535, 538].includes(code)) {
    return { result: "stop", error: `The mail account did not accept the name or the password. (${said})` };
  }
  if (/(daily|sending|hourly|message|rate|recipient)[^.]{0,40}(limit|quota)|too many|limit exceeded|quota exceeded|5\.4\.5|4\.7\.28/i.test(said)) {
    return { result: "stop", error: `The mail account does not send more emails for now. (${said})` };
  }
  if (code >= 500) return { result: "refused", error: said };
  if (code === 421) return { result: "stop", error: `The mail account is not ready. (${said})` };
  if (code >= 400) return { result: "later", error: said };
  if (handedOver) return { result: "uncertain", error: UNCERTAIN };
  if (e.code === "EENVELOPE" || e.code === "EMESSAGE") return { result: "refused", error: said };
  return { result: "stop", error: `The mail account could not be reached. (${said})` };
}

// src/server/smtp.ts
function accountFrom(secret) {
  const get = (name) => secret(name)?.trim() ?? "";
  const user = get("MAIL_USER");
  const password = get("MAIL_PASSWORD");
  const host = get("MAIL_HOST") || (/@gmail\.com$/i.test(user) ? "smtp.gmail.com" : "");
  const from = get("MAIL_FROM") || (user.includes("@") ? user : "");
  if (!user || !password || !host || !from) return null;
  return { host, port: Number(get("MAIL_PORT")) || 465, user, password: /(^|\.)(gmail|googlemail|google)\.com$/i.test(host) ? password.replace(/\s/g, "") : password, from };
}
var NO_ACCOUNT = "No mail account was entered yet: the secrets MAIL_USER, MAIL_PASSWORD and MAIL_HOST are missing in Supabase.";
function smtpMailer(nodemailer2, account2, file) {
  if (!account2) {
    const stop = { result: "stop", error: NO_ACCOUNT };
    return { send: async () => stop, verify: async () => stop, close: () => void 0 };
  }
  let handedOver = false;
  const quiet = () => void 0;
  const transport = nodemailer2.createTransport({
    host: account2.host,
    port: account2.port,
    secure: account2.port === 465,
    requireTLS: account2.port !== 465,
    auth: { user: account2.user, pass: account2.password },
    pool: true,
    maxConnections: 1,
    maxMessages: 100,
    disableFileAccess: true,
    disableUrlAccess: true,
    connectionTimeout: 15e3,
    greetingTimeout: 15e3,
    socketTimeout: 3e4,
    logger: { level: quiet, trace: quiet, debug: quiet, warn: quiet, error: quiet, fatal: quiet, info: (e) => {
      if (e?.tnx === "message") handedOver = true;
    } }
  });
  const attach = async (a) => {
    if ("text" in a) return { filename: a.name, contentType: a.type, content: a.text };
    const bytes = await file(a.blobKey);
    if (!bytes) throw new Error(`The file “${a.name}” is no longer there.`);
    return { filename: a.name, contentType: a.type, content: bytes };
  };
  return {
    async send({ to, content, settings: settings2, unsubscribe }) {
      let attachments2;
      try {
        attachments2 = await Promise.all((content.attachments ?? []).map(attach));
      } catch (err) {
        return { result: "later", error: err instanceof Error ? err.message : String(err) };
      }
      const links = [unsubscribe?.oneClick ?? unsubscribe?.web].filter(Boolean).map((l) => `<${l}>`);
      handedOver = false;
      try {
        await transport.sendMail({
          from: { name: senderName(settings2), address: account2.from },
          to: to.name ? { name: to.name, address: to.email } : to.email,
          replyTo: settings2.communications.replyTo?.trim() || settings2.org.email?.trim() || void 0,
          subject: content.subject,
          text: content.text,
          html: content.html,
          attachments: attachments2,
          headers: {
            // So that "I am away" answers do not come back.
            "Auto-Submitted": "auto-generated",
            ...links.length ? { "List-Unsubscribe": links.join(", ") } : {},
            ...unsubscribe?.oneClick ? { "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } : {}
          }
        });
        return { result: "sent" };
      } catch (err) {
        return smtpResult(err, handedOver);
      }
    },
    async verify() {
      try {
        await transport.verify();
        return { result: "sent" };
      } catch (err) {
        return smtpResult(err);
      }
    },
    close: () => transport.close()
  };
}
var senderName = (s) => s.communications.fromName?.trim() || s.org.name?.trim() || schoolName(s.org);

// src/core/mail/queue.ts
var messageOf = (m) => ({
  channel: "email",
  purpose: PURPOSE_OF[m.kind],
  subject: m.content.subject,
  recipientCount: m.to.length,
  termId: m.termId,
  offeringIds: m.offeringIds,
  status: "scheduled",
  sentAt: null,
  sentByUserId: m.userId
});

// src/server/supabaseQueue.ts
var SupabaseQueue = class {
  constructor(db) {
    this.db = db;
  }
  db;
  async call(name, args = {}) {
    const { data, error } = await this.db.rpc(name, args);
    if (error) throw new Error(`The database answered: ${error.message}`);
    return data;
  }
  state = () => this.call("schola_mail_get_state");
  begin = () => this.call("schola_mail_begin");
  async report({ problem }) {
    await this.call("schola_mail_report", { run_problem: problem ?? "" });
  }
  add = (m) => {
    const { purpose } = messageOf(m);
    return this.call("schola_mail_add", { mailing: { ...m, purpose, priority: PRIORITY_OF[m.kind] } });
  };
  known = async (keys) => new Set(keys.length ? await this.call("schola_mail_known", { keys }) : []);
  claim = (limit, { newsToo }) => this.call("schola_mail_claim", { how_many: limit, news_too: newsToo });
  async settle(id, outcome) {
    await this.call("schola_mail_settle", { delivery: id, outcome });
  }
  sentSince = (at) => this.call("schola_mail_sent_since", { at });
  leaveToken = (personId) => this.call("schola_mail_token", { person: personId });
  async switchOn(site, functionAddress, sender) {
    await this.call("schola_mail_switch_on", { site, function_address: functionAddress, sender });
  }
  /** null = the link is not known. */
  leave = (token) => this.call("public_leave_list", { token, leave: true });
};

// src/server/schoolMail.ts
var CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS"
};
var reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
var refuse = (status, code, error) => reply(status, { code, error });
var say = (status, text3) => new Response(text3, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
function same2(a, b) {
  let different = a.length ^ b.length;
  for (let i = 0; i < a.length; i += 1) different |= a.charCodeAt(i) ^ b.charCodeAt(i % b.length);
  return different === 0;
}
var isText = (v, most) => typeof v === "string" && v.length <= most;
var isList = (v) => Array.isArray(v) && v.length <= 2e3 && v.every((x) => isText(x, 100));
function readRequest(v) {
  if (!v || typeof v !== "object") return null;
  const r = v;
  const note2 = r.note === void 0 ? {} : isText(r.note, 5e3) ? { note: r.note } : null;
  const day = (x) => isText(x, 10) && /^\d{4}-\d{2}-\d{2}$/.test(x);
  if (!note2) return null;
  switch (r.kind) {
    case "confirmation":
      return isList(r.registrationIds) ? { kind: r.kind, registrationIds: r.registrationIds } : null;
    case "cancelled":
    case "place":
      return isList(r.enrollmentIds) ? { kind: r.kind, enrollmentIds: r.enrollmentIds, ...note2 } : null;
    case "called-off":
      return day(r.date) && isList(r.offeringIds) ? { kind: r.kind, date: r.date, offeringIds: r.offeringIds, ...note2 } : null;
    case "weekly":
      return day(r.weekStart) ? { kind: r.kind, weekStart: r.weekStart, ...note2 } : null;
    case "test":
      return isText(r.to, 254) ? { kind: r.kind, to: r.to } : null;
    case "printer":
      return isText(r.subject, 300) && isText(r.text, 2e4) && isList(r.attachmentIds) ? { kind: r.kind, subject: r.subject, text: r.text, attachmentIds: r.attachmentIds } : null;
    case "group": {
      const a = r.audience ?? {};
      const audience = a.who === "news" ? { who: a.who } : (a.who === "term" || a.who === "presenters") && isText(a.termId, 100) ? { who: a.who, termId: a.termId } : a.who === "offerings" && isList(a.offeringIds) ? { who: a.who, offeringIds: a.offeringIds, waitlist: a.waitlist === true } : null;
      return audience && isText(r.subject, 300) && isText(r.text, 5e4) ? { kind: r.kind, audience, subject: r.subject, text: r.text } : null;
    }
    default:
      return null;
  }
}
function loginOf(authorization) {
  try {
    const part = authorization.replace(/^Bearer\s+/i, "").split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(part.padEnd(Math.ceil(part.length / 4) * 4, "="))).sub ?? null;
  } catch {
    return null;
  }
}
function schoolMail(p) {
  const address = `${p.url}/functions/v1/school-mail`;
  function open() {
    const db = p.client(p.secretKey);
    const store = new SupabaseStore(db, { realtime: false, pollIntervalMs: 0, server: true });
    const queue = new SupabaseQueue(db);
    const mailer = smtpMailer(p.nodemailer, p.account, async (key) => {
      const blob = await store.blobs.get(key);
      return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
    });
    const deps = { store, queue, send: mailer.send, now: p.now, oneClickUrl: (token) => `${address}?leave=${encodeURIComponent(token)}` };
    return { db, queue, mailer, deps };
  }
  async function work() {
    const { queue, mailer, deps } = open();
    try {
      if ((await queue.state()).on && await queue.begin()) await runMail(deps);
    } catch (err) {
      console.error("school-mail:", err instanceof Error ? err.message : err);
    } finally {
      mailer.close();
    }
  }
  async function leave(req, token) {
    const { queue } = open();
    if (req.method === "GET") {
      const { siteUrl } = await queue.state();
      return siteUrl ? new Response(null, { status: 302, headers: { Location: leaveLink(siteUrl, token) } }) : say(200, 'To leave the mailing list, press "Unsubscribe" in your email program, or reply to the email.');
    }
    if (req.method !== "POST") return say(405, "Use POST.");
    return await queue.leave(token) ? say(200, "You are off the mailing list.") : say(404, "This link is not known.");
  }
  return async (req) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
    if (!p.url || !p.publicKey || !p.secretKey) return refuse(500, "not-configured", "The function school-mail is missing its Supabase settings.");
    try {
      const token = new URL(req.url).searchParams.get("leave");
      if (token) return await leave(req, token);
      if (req.method !== "POST") return refuse(405, "method", "Use POST.");
      const clock = req.headers.get("x-schola-clock");
      if (clock) {
        const { clockKey } = await open().queue.state();
        if (!same2(clock, clockKey)) return refuse(401, "wrong-key", "This is not the clock of this project.");
        p.background(work());
        return reply(202, { started: true });
      }
      const authorization = req.headers.get("Authorization") ?? "";
      if (!/^Bearer\s+\S+/i.test(authorization)) return refuse(401, "signed-out", "Please sign in again.");
      const caller = p.client(p.publicKey, authorization);
      const may = async (any) => {
        const answers = await Promise.all(any.map((permission) => caller.rpc("schola_has_permission", { p: permission })));
        if (answers.every((a) => a.error)) return refuse(401, "signed-out", "Please sign in again.");
        return answers.some((a) => a.data === true) ? null : refuse(403, "not-allowed", "Your account may not send this. Nothing was sent.");
      };
      let body;
      try {
        body = await req.json();
      } catch {
        return refuse(400, "bad-request", "The request was not understood.");
      }
      switch (body.action) {
        case "server": {
          const no = await may(["settings.manage"]);
          return no ?? reply(200, p.account ? { state: "ready", from: p.account.from } : { state: "no-account" });
        }
        case "on": {
          const no = await may(["settings.manage"]);
          if (no) return no;
          const { queue, mailer } = open();
          if (!p.account) return refuse(400, "no-account", NO_ACCOUNT);
          const account2 = await mailer.verify().finally(() => mailer.close());
          if (account2.result !== "sent") return refuse(400, "account-refused", account2.error);
          await queue.switchOn(siteAddress(isText(body.siteUrl, 500) ? body.siteUrl : null), address, p.account.from);
          p.background(work());
          return reply(200, { on: true });
        }
        case "run": {
          const no = await may(["communications.send", "registrations.edit"]);
          if (no) return no;
          p.background(work());
          return reply(202, { started: true });
        }
        case "send": {
          const request = readRequest(body.request);
          if (!request) return refuse(400, "bad-request", "The request was not understood.");
          const no = await may(MAY_SEND[request.kind]);
          if (no) return no;
          const { db, mailer, deps } = open();
          const login = loginOf(authorization);
          const { data } = await db.from("app_users").select("id").eq("auth_user_id", login).maybeSingle();
          const outcome = await handleRequest(deps, request, data?.id ?? null).finally(() => mailer.close());
          if (request.kind !== "test") p.background(work());
          return reply(200, { ...outcome });
        }
        default:
          return refuse(400, "bad-request", "The request was not understood.");
      }
    } catch (err) {
      if (err instanceof DomainError) return refuse(400, err.code, err.message);
      console.error("school-mail:", err instanceof Error ? err.message : err);
      return refuse(500, "failed", `The function school-mail stopped: ${err instanceof Error ? err.message : "unknown problem"}`);
    }
  };
}

// src/server/schoolMail.entry.ts
var env = (name) => Deno.env.get(name);
Deno.serve(schoolMail({
  url: env("SUPABASE_URL") ?? "",
  publicKey: projectKey(env, "SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_ANON_KEY"),
  secretKey: projectKey(env, "SUPABASE_SECRET_KEYS", "SUPABASE_SERVICE_ROLE_KEY"),
  account: accountFrom(env),
  nodemailer,
  client: (key, authorization) => createClient(env("SUPABASE_URL") ?? "", key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    ...authorization ? { global: { headers: { Authorization: authorization } } } : {}
  }),
  background: (work) => {
    if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(work);
  }
}));
