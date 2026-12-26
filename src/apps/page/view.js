// What the page shows, as text made from what is known: no network, no clock of its own, nothing remembered. The
// live page and the demo both show through here, so the demo is always what the page is.

export const DAY = 86_400_000;
export const SOON = 45; // days before the end from which the new signature is offered

class Markup {
  constructor(text) {
    this.text = text;
  }
  toString() {
    return this.text;
  }
}
const chars = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const say = (v) =>
  v instanceof Markup
    ? v.text
    : Array.isArray(v)
      ? v.map(say).join("")
      : v == null || v === false
        ? ""
        : String(v).replace(/[&<>"']/g, (c) => chars[c]);
/** Markup in which everything put in is text, unless it is markup itself. */
export const html = (parts, ...values) =>
  new Markup(parts.reduce((all, part, i) => all + say(values[i - 1]) + part));

const RETURN = html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 5v7a3 3 0 0 1-3 3H5m5-5-5 5 5 5"/></svg>`;

const word = (name) => name.toLowerCase();
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// ---- Days -------------------------------------------------------------------------------------------------

const midnight = (t) => new Date(t).setHours(0, 0, 0, 0);
/** The day something ends ("2027-12-26"), which is still good itself. */
const last = (day) => new Date(`${day}T23:59:59`).getTime();
export const over = (day, now) => last(day) < now;
export const days = (day, now) => Math.round((midnight(last(day)) - midnight(now)) / DAY);

export function date(t, now, year = false) {
  const d = typeof t === "string" ? new Date(`${t}T12:00:00`) : new Date(t);
  const far = year || Math.abs(d.getTime() - now) > 300 * DAY;
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    ...(far ? { year: "numeric" } : {}),
  });
}
const clock = (t) =>
  new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
export function when(t, now, small = false) {
  const ago = Math.round((midnight(now) - midnight(t)) / DAY);
  const day = ago === 0 ? "today" : ago === 1 ? "yesterday" : null;
  if (!day) return date(t, now);
  return small ? `${day} at ${clock(t)}` : `${day[0].toUpperCase()}${day.slice(1)}, ${clock(t)}`;
}
const left = (s) =>
  s == null
    ? ""
    : s >= 50
      ? `about ${Math.max(1, Math.round(s / 60))} min`
      : `about ${Math.max(5, Math.round(s / 5) * 5)} s`;
const size = (bytes) =>
  bytes >= 9.95e6 ? `${Math.round(bytes / 1e6)} MB` : `${(bytes / 1e6).toFixed(1)} MB`;

// ---- Pieces -----------------------------------------------------------------------------------------------

const icon = (app, more = "") =>
  html`<div class="ic ${more}">${app.icon ? html`<img src="${app.icon}" alt="" width="92" height="92">` : app.name[0].toUpperCase()}</div>`;

const cells = (n) =>
  html`<div class="cells" aria-hidden="true">${Array.from({ length: 26 }, (_, i) => html`<i${i < n ? new Markup(' class="on"') : ""}></i>`)}</div>`;

/** The one big thing of a page: a command, and what pressing return does. */
function command(text, { act, href, share, note, plain, small, off } = {}) {
  const inner = html`${share == null ? "" : cells(Math.round(share * 26))}<span class="t">${text}</span>${note ? html`<span class="pc">${note}</span>` : ""}${plain ? "" : html`<em>${RETURN}</em>`}`;
  const kind = `cmd${small ? " small" : ""}${off ? " off" : ""}`;
  if (href) return html`<a class="button ${kind}" href="${href}">${inner}</a>`;
  if (act) return html`<button class="${kind}" data-act="${act}">${inner}</button>`;
  return html`<div class="${kind}"${share == null ? "" : new Markup(` role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(share * 100)}" aria-label="${say(text)}"`)}>${inner}</div>`;
}

const top = (path, title) =>
  html`<div class="who ln"><b>$</b> get.prabhas.io${path}</div>${title ? html`<h1 class="ln">${title}</h1>` : ""}`;
const back = html`<a class="lnk ln" href="/apps" data-to>../apps</a>`;
const facts = (rows) =>
  html`<table class="facts ln"><tbody>${rows.filter(Boolean).map(([a, b]) => html`<tr><td>${a}</td><td>${b}</td></tr>`)}</tbody></table>`;
const box = (kind, title, text, link) =>
  html`<div class="box ${kind} ln"><b>${title}</b>${text}${link ? html` <a href="${link.url}">${link.name}</a>` : ""}</div>`;
const changes = (notes) =>
  html`<ul class="ls ln">${notes.map((n) => html`<li${n.fix ? new Markup(' class="fix"') : ""}>${n.text}</li>`)}</ul>`;

// ---- Where an app stands ----------------------------------------------------------------------------------

/** Everything the list and the app's own page say about it: a line, its colour, and what the command does. */
export function stand(app, now) {
  const { newest, here, sending, making } = app;
  const name = word(app.name);
  const install = `install:${app.id}`;
  if (app.ended && !here) return { is: "ended", line: "Ended" };
  if (!newest)
    return making
      ? { is: "making", line: "Its first version is being signed", bar: progress(making, app) }
      : { is: "none", line: "Nothing released yet" };
  const gone = here?.ends && over(here.ends, now);
  const old = here && here.version !== newest.version && here.build < newest.build;
  const renew =
    here && !old && newest.build > here.build && here.ends && days(here.ends, now) <= SOON;
  const verb = here && !old ? "renew" : "install";
  if (sending?.state === "sending" || sending?.state === "finishing") {
    const share = Math.min(1, sending.bytes / Math.max(1, sending.size));
    return {
      is: "sending",
      line: `${newest.version}, ${when(newest.at, now, true)}`,
      bar: command(`sending ${name}`, { share, note: `${Math.floor(share * 100)}%`, plain: true }),
      finishing: sending.state === "finishing",
    };
  }
  if (gone)
    return {
      is: "gone",
      line: `Doesn’t open since ${date(here.ends, now)}`,
      tone: "bad",
      bar: newest.build > here.build ? command(`${verb} ${name}`, { act: install }) : null,
    };
  if (!here)
    return {
      is: "new",
      line: `${newest.version}, not on this iPhone`,
      bar: command(`install ${name}`, { act: install }),
    };
  if (old)
    return {
      is: "old",
      line: `${newest.version} is out, you have ${here.version}`,
      bar: command(`install ${name}`, { act: install }),
    };
  if (renew)
    return {
      is: "renew",
      line: `Opens until ${date(here.ends, now)}`,
      tone: "warn",
      bar: command(`renew ${name}`, { act: install }),
    };
  if (here.ends && days(here.ends, now) <= SOON)
    return { is: "ending", line: `Opens until ${date(here.ends, now)}`, tone: "warn", open: true };
  return { is: "newest", line: `${here.version}, the newest`, open: true };
}

function progress(making, app) {
  const what = making.version ?? word(app.name);
  if (making.trouble) return null;
  return command(`${making.word} ${what}`, {
    share: making.step / making.of,
    note: making.step ? left(making.left) : "",
    plain: true,
  });
}

const opening = (bundle, name) => command(`open ${name}`, { href: `${bundle}://` });

// ---- The list ---------------------------------------------------------------------------------------------

function list(state, code) {
  const { now } = state;
  const stands = state.apps.map((app) => [
    app,
    code
      ? {
          is: "",
          line: app.newest
            ? `${app.newest.version}, ${when(app.newest.at, now, true)}`
            : stand(app, now).line,
        }
      : stand(app, now),
  ]);
  const urgent = { gone: 0, sending: 1, old: 2, renew: 3, making: 4, new: 5 };
  stands.sort(
    ([a, x], [b, y]) => (urgent[x.is] ?? 9) - (urgent[y.is] ?? 9) || a.name.localeCompare(b.name),
  );
  const n = (...kinds) => stands.filter(([, s]) => kinds.includes(s.is)).length;
  const sum = [
    n("old", "sending") && count(n("old", "sending"), "update", "updates"),
    n("renew", "gone") && `${n("renew", "gone")} to renew`,
  ]
    .filter(Boolean)
    .join(", ");
  return {
    title: "Your apps",
    kind: "list",
    body: html`${top("/apps", "Your apps")}
<p class="soft ln">${stands.length ? (code ? "They are installed on an iPhone, from this page." : sum ? `${sum}.` : "Everything is up to date.") : "No repository has one yet. standards iphone new makes the first."}</p>
<div class="rows">${stands.map(
      ([app, s]) =>
        html`<div class="app ln" data-key="${app.id}"><div class="top"><a class="button top" href="/apps/${app.id}" data-to>${icon(app)}<div><div class="nm">${app.name}</div><div class="st ${s.tone ?? ""}">${s.line}</div></div></a>${s.open && app.bundle ? html`<a class="open" href="${app.bundle}://">open</a>` : ""}</div>${s.bar}</div>`,
    )}</div>
<div class="app ln"><a class="lnk" href="/apps/phones" data-to>${code ? "Your iPhones" : "This iPhone and others"}</a></div>${code}`,
  };
}

// ---- One app ----------------------------------------------------------------------------------------------

const heading = (app, line, tone = "", more = "", name = app.name) =>
  html`<div class="top ln" data-key="top">${icon(app, `big ${more}`)}<div><div class="nm">${name}</div><div class="st ${tone}">${line}</div></div></div>`;

function one(state, app, code) {
  const { now } = state;
  const s = stand(app, now);
  const { newest, here, making, sending } = app;
  const made = newest && `${newest.version}, ${when(newest.at, now, true)}`;
  const line =
    {
      new: made,
      old: made,
      renew: `${newest?.version}, the newest`,
      newest: `${here?.version}, on this iPhone`,
      ending: `${here?.version}, on this iPhone`,
    }[s.is] ?? s.line;
  const failed = making?.trouble && making.version && !["gone", "sending"].includes(s.is);
  const tone = failed || s.is === "gone" ? "bad" : s.is === "newest" ? "ok" : "";
  const busy =
    making && !making.trouble && !["none", "sending"].includes(s.is) && s.is !== "making";
  const bar =
    busy && s.open
      ? progress(making, app)
      : s.open && app.bundle
        ? opening(app.bundle, word(app.name))
        : s.bar;
  const notes = [];
  if (making?.trouble)
    notes.push(box("bad", making.trouble.title, making.trouble.text, making.trouble.link));
  if (sending?.state === "stuck")
    notes.push(
      box(
        "warn",
        "iOS hasn’t fetched it",
        `You pressed Install ${count(Math.max(2, Math.round((now - sending.at) / 60_000)), "minute", "minutes")} ago. It stops without a word when storage is full, or in Low Data Mode. Press install again.`,
      ),
    );
  if (s.finishing)
    notes.push(
      box(
        "",
        "iOS puts it on your Home Screen",
        "The ring on its icon is Apple’s. This page knows that it is there once the app has opened.",
      ),
    );
  if (s.is === "renew")
    notes.push(
      box(
        "warn",
        `Opens until ${date(here.ends, now)}`,
        `Apple’s signature lasts a year. This one is new: renew, and ${app.name} opens until ${date(newest.ends, now, true)}. Nothing in it is lost.`,
      ),
    );
  if (s.is === "gone")
    notes.push(
      box(
        "bad",
        "The signature ran out",
        `Your data is still on the iPhone. ${newest.build > here.build ? "Renew" : "It is being signed again. Install it then"} and ${app.name} opens again, with everything in it.`,
      ),
    );
  if (app.ended)
    notes.push(
      box(
        "",
        "This app has ended",
        `Its repository has no iPhone app any more.${here ? ` It opens until ${date(here.ends, now, true)}.` : ""}`,
      ),
    );
  if (busy && !s.open) notes.push(html`<div class="ln">${progress(making, app)}</div>`);
  const open = app.previews.filter((p) => p.state === "open");
  return {
    title: app.name,
    kind: "one",
    body: html`<div>${back}${heading(app, failed ? `${making.version} couldn’t be signed` : line, tone)}
<div class="ln" data-key="bar">${code ? (making && !making.trouble ? progress(making, app) : "") : bar}</div>${notes}
${newest ? facts([!code && ["On this iPhone", here ? here.version : "Not installed"], ["Size", size(newest.size)], ["Opens until", date(here?.ends ?? newest.ends, now, true)]]) : html`<p class="ln gap">The first version comes with the first merge that has an app in it.</p>`}${code}</div>
<div class="side">${newest?.notes.length ? html`<h2 class="ln">New in ${newest.version}</h2>${changes(newest.notes)}` : ""}
${app.earlier.length ? html`<h2 class="ln">Earlier</h2><table class="facts near ln"><tbody>${app.earlier.map((v) => html`<tr><td>${v.version}</td><td>${date(v.at, now)}</td><td class="r"><button class="lnk" data-act="ask-back:${app.id}:${v.version}">go back</button></td></tr>`)}</tbody></table>` : ""}
${open.length ? html`<h2 class="ln">Not merged yet</h2>${open.map((p) => html`<div class="app ln" data-key="${p.pull}"><a class="button top" href="/apps/${app.id}/${p.pull}" data-to>${icon(app, "pr")}<div><div class="nm small">#${p.pull} ${p.title}</div><div class="st">${p.making && !p.making.trouble ? "Being signed" : p.ready && p.here ? "On this iPhone" : p.ready ? "Signed" : "Can be tried"}</div></div></a></div>`)}` : ""}</div>`,
  };
}

/** What going back does, before it does it. */
export function goBack(state, id, version) {
  const app = state.apps.find((a) => a.id === id);
  const [major, minor, patch] = app.newest.version.split(".").map(Number);
  return html`<div class="dim" data-act="close"></div><div class="sheet" role="dialog" aria-modal="true" aria-labelledby="back-title"><h1 id="back-title">Go back to ${version}?</h1><p>It comes out again as ${major}.${minor}.${patch + 1}, because iOS only installs a higher number. What you wrote since stays.</p>${command("go back", { act: `back:${id}:${version}` })}<button class="lnk no" data-act="close">Not now</button></div>`;
}

// ---- A pull request ---------------------------------------------------------------------------------------

function pull(state, app, p, code) {
  const { now } = state;
  const name = `${app.name} #${p.pull}`;
  const about = (line, tone) => heading(app, line, tone, "pr", name);
  if (p.state !== "open") {
    const s = stand(app, now);
    const merged = p.state === "merged";
    return {
      title: name,
      kind: "one",
      body: html`<div>${back}${about(merged ? (p.version ? `Merged, in ${p.version}` : "Merged") : "Closed, not merged", merged ? "ok" : "")}
<div class="ln" data-key="bar">${code ? "" : s.open && app.bundle ? opening(app.bundle, word(app.name)) : s.bar}</div>
<p class="soft ln gap">${p.here ? `You can delete ${name} from your Home Screen. ` : ""}${merged ? `${p.version ?? "The next version"} has everything it had.` : "Nothing of it came into the app."}</p></div>`,
    };
  }
  const small = word(name);
  const share =
    p.sending?.state === "sending" || p.sending?.state === "finishing"
      ? Math.min(1, p.sending.bytes / Math.max(1, p.sending.size))
      : null;
  const bar =
    code && !p.making
      ? null
      : share != null
        ? command(`sending ${small}`, { share, note: `${Math.floor(share * 100)}%`, plain: true })
        : p.making && !p.making.trouble
          ? command(`signing ${small}`, {
              share: p.making.step / p.making.of,
              note: p.making.step ? left(p.making.left) : "",
              plain: true,
            })
          : p.ready && p.here && p.here.build && !p.newer
            ? opening(p.bundle, small)
            : p.ready
              ? command(`install ${small}`, { act: `install:${app.id}:${p.pull}` })
              : command(`try ${small}`, { act: `try:${app.id}:${p.pull}` });
  return {
    title: name,
    kind: "one",
    body: html`<div>${back}${about(p.title)}
<div class="ln" data-key="bar">${bar}</div>
${p.making?.trouble ? box("bad", p.making.trouble.title, p.making.trouble.text, p.making.trouble.link) : ""}
${p.sending?.state === "stuck" ? box("warn", "iOS hasn’t fetched it", "It stops without a word when storage is full, or in Low Data Mode. Press install again.") : ""}
<p class="soft ln gap">It goes next to ${app.name}, with nothing of yours in it, and opens in its demo. The next preview takes its place.</p>
${facts([p.tests && ["Tests", p.tests], ["Built", when(p.at, now)], !code && ["On this iPhone", app.previewHere ? `${app.name} #${app.previewHere}` : "No preview"]])}${code}</div>
<div class="side">${p.notes.length ? html`<h2 class="ln">What changed</h2>${changes(p.notes)}` : ""}</div>`,
  };
}

// ---- iPhones ----------------------------------------------------------------------------------------------

const rows = (state) =>
  html`<h2 class="ln">Then you can install</h2>${state.apps.map((app) => html`<div class="app ln"><div class="top">${icon(app)}<div class="nm">${app.name}</div></div></div>`)}`;

function add(state) {
  return {
    title: "Add this iPhone",
    kind: "",
    body: html`${top("/apps", "This iPhone isn’t added yet")}<p class="ln">Apple lets an app open only on an iPhone that is on your list. Adding this one takes a minute, once.</p><div class="ln">${command("add this iphone", { act: "add" })}</div>${state.apps.length ? rows(state) : ""}`,
  };
}

function adding() {
  return {
    title: "Adding this iPhone",
    kind: "",
    body: html`${back}<h1 class="ln">Adding this iPhone</h1>
<div class="step done ln"><b>✓</b><div class="t"><strong>Profile downloaded</strong><span class="soft">It only tells this page the iPhone’s ID and model.</span></div></div>
<div class="step now ln"><b>2</b><div class="t"><strong>Install it in Settings</strong><div class="mini" aria-hidden="true"><div class="hot">Profile Downloaded <span>›</span></div><div class="soft">Aeroplane Mode</div><div class="soft">Wi-Fi</div></div><p class="soft gap">Settings, Profile Downloaded at the top, Install, your passcode. You come back here by yourself.</p></div></div>
<div class="step later ln"><b>3</b><div class="t"><strong>Your apps are signed for it</strong></div></div>`,
  };
}

function signing(state, me) {
  const at = (app) => {
    const m = app.making;
    if (me.state === "ready" || app.newest?.phones?.includes(me.id)) return [1, "ready"];
    return m && !m.trouble && m.step
      ? [m.step / m.of, "signing"]
      : [0, m?.trouble ? "waits" : "next"];
  };
  const apps = state.apps.filter((a) => a.newest && !a.ended);
  return {
    title: "Signing for this iPhone",
    kind: "",
    body: html`${back}<h1 class="ln">Signing for this iPhone</h1><p class="soft ln">${me.name}, iOS ${me.ios}. About ${Math.max(1, Math.ceil(apps.length * 0.6))} minutes. You can leave this page.</p>${apps.map(
      (app) => {
        const [share, note] = at(app);
        return html`<div class="app ln" data-key="${app.id}"><div class="top">${icon(app)}<div class="grow">${command(`sign ${word(app.name)}`, { share, note, plain: true, small: true })}</div></div></div>`;
      },
    )}`,
  };
}

function checking(state, me) {
  return {
    title: "Apple is checking this iPhone",
    kind: "",
    body: html`${back}<h1 class="ln">Apple is checking this iPhone</h1><p class="ln">With a new membership this can take up to 3 days. There is nothing to press, here or at Apple.</p>${box("", "You get a push when it’s done", "Your apps are signed by themselves then, and wait here.")}${facts([["Asked", when(me.added, state.now)], ["At the latest", date(me.added + 3 * DAY, state.now)], me.checked && ["Looked again", ago(state.now - me.checked)]])}`,
  };
}

function ago(ms) {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return `${count(minutes, "minute", "minutes")} ago`;
  return minutes < 48 * 60
    ? `${count(Math.round(minutes / 60), "hour", "hours")} ago`
    : `${Math.round(minutes / 1440)} days ago`;
}

function phones(state) {
  const { now } = state;
  const mine = [...state.phones].sort((a, b) => (b.id === state.phone) - (a.id === state.phone));
  return {
    title: "Your iPhones",
    kind: "",
    body: html`${back}<h1 class="ln">Your iPhones</h1>${mine.map(
      (p) =>
        html`<div class="app ln" data-key="${p.id}"><div class="nm">${p.name}</div><div class="st">${p.id === state.phone ? `This one. iOS ${p.ios}, added ${date(p.added, now)}` : now - p.seen > 7 * DAY ? `Not seen since ${date(p.seen, now)}` : `iOS ${p.ios}, added ${date(p.added, now)}`}</div>${p.id === state.phone ? "" : html`<button class="lnk bad" data-act="ask-remove:${p.id}">remove</button>`}</div>`,
    )}<p class="soft ln">Apple allows 100 a year. One that is removed keeps its place until your membership renews.</p>${state.computer ? "" : html`<div class="ln">${command("add another", { act: "another" })}</div>`}<p class="ln"><a class="lnk" href="/apps/developer-mode" data-to>If iOS asks for Developer Mode</a></p>`,
  };
}

export function removal(state, id) {
  const p = state.phones.find((x) => x.id === id);
  return html`<div class="dim" data-act="close"></div><div class="sheet" role="dialog" aria-modal="true" aria-labelledby="remove-title"><h1 id="remove-title">Remove ${p.name}?</h1><p>The next version of each app isn’t signed for it any more. What is on it goes on opening until its signature ends.</p>${command("remove it", { act: `remove:${id}` })}<button class="lnk no" data-act="close">Not now</button></div>`;
}

function developer() {
  return {
    title: "Developer Mode",
    kind: "",
    body: html`${back}<h1 class="ln">If iOS says Developer Mode</h1><p class="ln">Some iPhones want it before they open an app that isn’t from the App Store. You turn it on once.</p>
<div class="step ln"><b>1</b><div class="t"><strong>Settings, Privacy &amp; Security</strong><div class="mini" aria-hidden="true"><div class="soft">Lockdown Mode</div><div class="hot">Developer Mode <span>›</span></div></div></div></div>
<div class="step ln"><b>2</b><div class="t"><strong>Turn it on, Restart</strong></div></div>
<div class="step ln"><b>3</b><div class="t"><strong>After the restart: Enable, your passcode</strong></div></div>
<div class="ln">${command("see your apps", { href: "/apps" })}</div>`,
  };
}

// ---- Where nothing can be installed -----------------------------------------------------------------------

const plain = (path, title, text, bar) => ({
  title,
  kind: "",
  body: html`${top(path, title)}<p class="ln">${text}</p>${bar ? html`<div class="ln">${bar}</div>` : ""}`,
});

/** On a computer nothing is installed: what is newest, and a code that opens the same page on the iPhone. */
function computer(state, route, device) {
  const seen = {
    ...state,
    phone: null,
    computer: true,
    apps: state.apps.map((a) => ({ ...a, here: null, sending: null, previewHere: null })),
  };
  const app = seen.apps.find((a) => a.id === route.app);
  const p = app?.previews.find((x) => x.pull === route.pull);
  const path = app ? `/${app.id}${p ? `/${p.pull}` : ""}` : "";
  const code = html`<div class="ln"><div class="code" role="img" aria-label="A code that opens this page on your iPhone">${qr(`${device.origin}/apps${path}`)}</div><p class="soft">Point your iPhone at it to install.</p></div>`;
  if (route.at === "phones") return phones(seen);
  return p ? pull(seen, app, p, code) : app ? one(seen, app, code) : list(seen, code);
}

/** The page for where somebody is, with what they hold. */
export function view(state, route, device) {
  if (route.at === "setup")
    return plain(
      "/apps",
      "Not set up yet",
      html`Your own iPhone apps, installed from here without the App Store. <code>standards iphone setup</code> gets it ready; the demo shows how it looks.`,
      command("see the demo", { href: "/apps/demo" }),
    );
  if (!device.online)
    return plain(
      "/apps",
      "No connection",
      "Your apps go on working. Installing needs the internet.",
      command("try again", { act: "again" }),
    );
  if (!state)
    return {
      title: "Your apps",
      kind: "list",
      body: html`${top("/apps", "Your apps")}<div class="sk" id="sk" aria-label="Loading"></div>`,
    };
  const app = route.app && state.apps.find((a) => a.id === route.app);
  if (route.app && !app)
    return plain(
      `/apps/${route.app}`,
      "No such app",
      `There is no app called “${route.app}”.`,
      command("see your apps", { href: "/apps" }),
    );
  if (route.at === "developer-mode") return developer();
  if (device.is === "computer") return computer(state, route, device);
  if (device.is !== "iphone")
    return plain(
      "/apps",
      "iPhone only",
      "These apps are made for the iPhone. Open this page there.",
    );
  if (device.inside)
    return plain(
      "/apps",
      "Open this in Safari",
      "This page is open inside another app, and iOS installs only from Safari.",
      command("open in safari", { href: device.safari }),
    );
  const me = state.phones.find((p) => p.id === state.phone);
  if (route.at === "adding") return adding();
  if (route.at === "add" || !me) return add(state);
  if (route.at === "phones") return phones(state);
  if (me.state === "checking") return checking(state, me);
  if (me.state !== "ready" && state.apps.some((a) => a.newest)) return signing(state, me);
  if (!app) return list(state);
  const p = route.pull && app.previews.find((x) => x.pull === route.pull);
  if (route.pull && !p)
    return plain(
      `/apps/${app.id}/${route.pull}`,
      "No such preview",
      `${app.name} has no preview of pull request ${route.pull}. A day after one is merged or closed, it goes.`,
      command(`see ${word(app.name)}`, { href: `/apps/${app.id}` }),
    );
  return p ? pull(state, app, p) : one(state, app);
}

/** The blocks that run through the shape of what comes, at one moment. */
export function skeleton(t) {
  const shape = [14, 24, 30, 0, 11, 20, 30, 0, 13, 24, 30, 0, 12, 18];
  return html`${shape.map((n, i) => html`<div${n ? "" : new Markup(' class="gap"')}>${Array.from({ length: n }, (_, j) => "░▒▓"[Math.sin((j - t + i * 2) / 4) > 0.75 ? 2 : Math.sin((j - t + i * 2) / 4) > 0.2 ? 1 : 0]).join("")}</div>`)}`;
}

// ---- A QR code --------------------------------------------------------------------------------------------
// Bytes, error correction L, versions 1 to 5 (106 bytes): one block each, which is all an address needs.

export function modules(text) {
  const data = new TextEncoder().encode(text);
  const version = [17, 32, 53, 78, 106].findIndex((most) => data.length <= most) + 1;
  if (!version) throw new Error("too long for a code");
  const [codewords, checks] = [
    [19, 7],
    [34, 10],
    [55, 15],
    [80, 20],
    [108, 26],
  ][version - 1];
  const bits = [];
  const put = (value, n) => {
    for (let i = n - 1; i >= 0; i--) bits.push((value >> i) & 1);
  };
  put(4, 4);
  put(data.length, 8);
  data.forEach((b) => put(b, 8));
  put(0, Math.min(4, codewords * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  for (let i = 0; bits.length < codewords * 8; i++) put(i % 2 ? 0x11 : 0xec, 8);
  const words = Array.from({ length: codewords }, (_, i) =>
    parseInt(bits.slice(i * 8, i * 8 + 8).join(""), 2),
  );

  const exp = [],
    log = [];
  for (let i = 0, x = 1; i < 255; i++, x = (x << 1) ^ (x & 128 ? 0x11d : 0))
    [exp[i], log[x]] = [x, i];
  const times = (a, b) => (a && b ? exp[(log[a] + log[b]) % 255] : 0);
  let poly = [1];
  for (let i = 0; i < checks; i++)
    poly = [...poly, 0].map((c, j) => c ^ times(poly[j - 1] ?? 0, exp[i]));
  const rest = [...words, ...Array(checks).fill(0)];
  for (let i = 0; i < codewords; i++) {
    const f = rest[i];
    if (f) poly.forEach((c, j) => (rest[i + j] ^= times(c, f)));
  }
  const stream = [...words, ...rest.slice(codewords)].flatMap((w) =>
    Array.from({ length: 8 }, (_, i) => (w >> (7 - i)) & 1),
  );

  const n = 17 + 4 * version;
  const grid = Array.from({ length: n }, () => Array(n).fill(null));
  const square = (r, c, s, on) => {
    for (let i = 0; i < s; i++)
      for (let j = 0; j < s; j++)
        if (grid[r + i]?.[c + j] !== undefined) grid[r + i][c + j] = on(i, j) ? 1 : 0;
  };
  for (const [r, c] of [
    [-1, -1],
    [-1, n - 8],
    [n - 8, -1],
  ])
    square(
      r,
      c,
      9,
      (i, j) =>
        i > 0 &&
        i < 8 &&
        j > 0 &&
        j < 8 &&
        (i === 1 || i === 7 || j === 1 || j === 7 || (i > 2 && i < 6 && j > 2 && j < 6)),
    );
  if (version > 1)
    square(
      n - 9,
      n - 9,
      5,
      (i, j) => i === 0 || i === 4 || j === 0 || j === 4 || (i === 2 && j === 2),
    );
  for (let i = 8; i < n - 8; i++) grid[6][i] = grid[i][6] = (i + 1) % 2;
  // Mask 0, and what says so beside the corners.
  const format = [1, 1, 1, 0, 1, 1, 1, 1, 1, 0, 0, 0, 1, 0, 0];
  const beside = [
    [8, 0],
    [8, 1],
    [8, 2],
    [8, 3],
    [8, 4],
    [8, 5],
    [8, 7],
    [8, 8],
    [7, 8],
    [5, 8],
    [4, 8],
    [3, 8],
    [2, 8],
    [1, 8],
    [0, 8],
  ];
  format.forEach((b, i) => {
    grid[beside[i][0]][beside[i][1]] = b;
    if (i < 7) grid[n - 1 - i][8] = b;
    else grid[8][n - 15 + i] = b;
  });
  grid[n - 8][8] = 1;
  let at = 0;
  for (let right = n - 1, up = true; right > 0; right -= 2, up = !up) {
    if (right === 6) right--;
    for (let k = 0; k < n; k++) {
      const r = up ? n - 1 - k : k;
      for (const c of [right, right - 1])
        if (grid[r][c] === null) grid[r][c] = (stream[at++] ?? 0) ^ ((r + c) % 2 === 0 ? 1 : 0);
    }
  }
  return grid;
}

function qr(text) {
  const grid = modules(text);
  const path = grid
    .flatMap((row, r) => row.map((on, c) => (on ? `M${c} ${r}h1v1h-1z` : "")))
    .join("");
  return new Markup(
    `<svg viewBox="0 0 ${grid.length} ${grid.length}" shape-rendering="crispEdges"><path fill="#1c1b19" d="${path}"/></svg>`,
  );
}
