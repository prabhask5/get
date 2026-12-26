// The page on invented apps, for everybody: every state it can be in, from a list. Nothing here asks a server.

import { DAY, html } from "./view.js";

const MB = 1_000_000;
const art = (from, to, mark) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs><path fill="url(#g)" d="M0 0h100v100H0z"/>${mark}</svg>`)}`;
const ART = {
  fern: art(
    "#dff0d8",
    "#9ccf9a",
    '<path fill="none" stroke="#1f5a37" stroke-width="5" stroke-linecap="round" d="M50 82V24M50 70c-14 0-22-6-26-14M50 70c14 0 22-6 26-14M50 54c-11 0-17-5-20-12M50 54c11 0 17-5 20-12M50 38c-7 0-11-4-13-9M50 38c7 0 11-4 13-9"/>',
  ),
  harbour: art(
    "#1f3b57",
    "#0f2236",
    '<path fill="#f3c46b" d="M46 20h8v10h-8z"/><path fill="#f4f1ea" d="M42 32h16l4 36H38z"/><path fill="#d1495b" d="M41 44h18l1 10H40z"/><path fill="none" stroke="#7fb3d5" stroke-width="5" stroke-linecap="round" d="M20 78c8-6 14-6 20 0s14 6 20 0 14-6 20 0"/>',
  ),
  ledger: art(
    "#fbe9d0",
    "#f2c48d",
    '<path fill="#7a3b12" d="M28 24h44v52H28z"/><path stroke="#fbe9d0" stroke-width="4" stroke-linecap="round" d="M36 38h28M36 50h28M36 62h18"/>',
  ),
  orbit: art(
    "#2b2350",
    "#120d28",
    '<circle cx="50" cy="50" r="13" fill="#ffd27d"/><ellipse cx="50" cy="50" rx="34" ry="13" fill="none" stroke="#b9a7ff" stroke-width="4" transform="rotate(-24 50 50)"/><circle cx="80" cy="37" r="5" fill="#fff"/>',
  ),
  kettle: art(
    "#e9e4ff",
    "#b9aef0",
    '<path fill="#40318f" d="M28 44h38v22a10 10 0 0 1-10 10H38a10 10 0 0 1-10-10z"/><path fill="none" stroke="#40318f" stroke-width="6" d="M66 50h6a8 8 0 0 1 0 16h-6"/><path fill="none" stroke="#40318f" stroke-width="4" stroke-linecap="round" d="M40 36c-4-5 4-8 0-13M53 36c-4-5 4-8 0-13"/>',
  ),
};

export function begin({ draw, cover, acts }) {
  const now = new Date().setHours(21, 9, 0, 0);
  const at = (days, h = 20, m = 41) => new Date(now + days * DAY).setHours(h, m, 0, 0);
  const day = (n) => new Date(now + n * DAY).toLocaleDateString("sv-SE");
  const YEAR = day(364);
  const note = (text, fix = false) => ({ text, fix });

  const fern = {
    id: "fern",
    name: "Fern",
    bundle: "demo.fern",
    icon: ART.fern,
    ended: false,
    making: null,
    sending: null,
    previewHere: 38,
    newest: {
      version: "1.5.0",
      build: 21,
      at: at(0),
      ends: YEAR,
      size: 18 * MB,
      phones: [],
      notes: [
        note("Tap a day in the calendar to write into it"),
        note("Sketches open three times faster"),
        note("The keyboard no longer covers the last line", true),
      ],
    },
    here: { version: "1.4.0", build: 19, ends: day(352), at: at(-12) },
    earlier: [
      { version: "1.4.0", at: at(-12) },
      { version: "1.3.0", at: at(-24) },
    ],
    previews: [
      {
        pull: 41,
        title: "Write on a lined page",
        state: "open",
        tests: "All passed",
        at: at(0, 19, 20),
        ready: false,
        making: null,
        here: null,
        sending: null,
        bundle: "demo.fern.preview",
        notes: [
          note("Lines under the words, in the paper’s own colour"),
          note("Settings, Paper: lined or plain"),
        ],
      },
    ],
  };
  const other = (id, name, version, more = {}) => ({
    id,
    name,
    bundle: `demo.${id}`,
    icon: ART[id],
    ended: false,
    making: null,
    sending: null,
    previews: [],
    previewHere: null,
    earlier: [{ version: "1.0.0", at: at(-60) }],
    newest: {
      version,
      build: 9,
      at: at(-9),
      ends: YEAR,
      size: 24 * MB,
      phones: [],
      notes: [note("The first screen opens at once")],
    },
    here: { version, build: 9, ends: day(355), at: at(-9) },
    ...more,
  });
  const phone = {
    id: "this",
    name: "iPhone 18 Pro",
    ios: "27.2",
    added: at(0, 21, 4),
    seen: now,
    state: "ready",
    checked: now - 120_000,
  };
  const base = () => ({
    now,
    phone: "this",
    phones: [
      phone,
      {
        id: "old",
        name: "iPhone 15",
        ios: "26.4",
        added: at(-300),
        seen: at(-297),
        state: "ready",
        checked: null,
      },
    ],
    apps: [
      fern,
      other("harbour", "Harbour", "1.2.0", { here: null }),
      other("kettle", "Kettle", "0.4.0", {
        newest: { ...other("kettle", "Kettle", "0.4.0").newest, build: 10 },
        here: { version: "0.4.0", build: 9, ends: day(24), at: at(-340) },
      }),
      other("ledger", "Ledger", "1.0.3"),
      other("orbit", "Orbit", "1.9.2"),
    ],
  });
  /** The usual state with something else about Fern, or about everything. */
  const but = (change, all = {}) => {
    const s = { ...base(), ...all };
    return {
      ...s,
      apps: s.apps.map((a) =>
        a.id === "fern" ? { ...a, ...(typeof change === "function" ? change(a) : change) } : a,
      ),
    };
  };
  const theNewest = { here: { version: "1.5.0", build: 21, ends: YEAR, at: now } };
  const preview = (change) => but((a) => ({ previews: [{ ...a.previews[0], ...change }] }));
  const onFern = { at: "app", app: "fern" };
  const on41 = { at: "pull", app: "fern", pull: 41 };
  const step = (n, more = {}) => ({
    version: "1.5.1",
    step: n,
    of: 26,
    word: "signing",
    left: 60 - n * 2,
    trouble: null,
    ...more,
  });
  const dialog = html`<div class="dim ios"><div class="alert" role="dialog" aria-label="What iOS asks"><p>“get.prabhas.io” would like to install “Fern”</p><div><button data-act="show:app">Cancel</button><button class="go" data-act="show:send">Install</button></div></div></div>`;
  const home = (first, last) =>
    html`<div class="home" aria-label="The Home Screen">${[
      first,
      ...base()
        .apps.slice(1)
        .map((a) => [a.name, a.icon]),
      last,
    ]
      .filter(Boolean)
      .map(
        ([name, icon, more]) =>
          html`<div class="a"><div class="ic ${more ?? ""}"><img src="${icon}" alt=""></div>${name}</div>`,
      )}</div>`;

  const SCENES = {
    "First time": {
      first: [
        "This iPhone is new here",
        { state: but({}, { phone: null, phones: [] }), route: { at: "add" } },
      ],
      add1: [
        "Adding it: what to press in Settings",
        {
          state: but({}, { phone: null, phones: [] }),
          route: { at: "adding" },
          next: ["sign", 5200],
        },
      ],
      sign: ["Signing the apps for it", { state: signing(9), route: { at: "list" } }],
      apple: [
        "Apple takes its time",
        { state: but({}, { phones: [{ ...phone, state: "checking" }] }), route: { at: "list" } },
      ],
      dev: ["iOS asks for Developer Mode", { state: base(), route: { at: "developer-mode" } }],
    },
    Installing: {
      list: ["Your apps", { state: base(), route: { at: "list" } }],
      load: ["Loading", { state: null, route: { at: "list" } }],
      app: ["One app", { state: base(), route: onFern }],
      ask: ["iOS asks", { state: base(), route: onFern, over: dialog }],
      send: [
        "On its way",
        {
          state: but({ sending: { state: "sending", bytes: 11.2 * MB, size: 18 * MB } }),
          route: onFern,
          run: (n) =>
            but({ sending: { state: "sending", bytes: (18 * MB * n) / 26, size: 18 * MB } }),
          next: ["home", 0],
        },
      ],
      home: [
        "iOS finishes on the Home Screen",
        {
          state: base(),
          route: onFern,
          over: home(["Loading…", ART.fern, "wait"]),
          next: ["done", 2600],
        },
      ],
      done: ["It opened: installed", { state: but(theNewest), route: onFern }],
      stuck: [
        "iOS never fetched it",
        { state: but({ sending: { state: "stuck", at: now - 120_000 } }), route: onFern },
      ],
      loadlist: ["Updated: back in the list", { state: but(theNewest), route: { at: "list" } }],
    },
    Signing: {
      expiring: [
        "Runs out soon",
        {
          state: but((a) => ({
            newest: { ...a.newest, build: 22 },
            here: { version: "1.5.0", build: 21, ends: day(24), at: at(-341) },
          })),
          route: onFern,
        },
      ],
      expired: [
        "Ran out",
        {
          state: but((a) => ({
            newest: { ...a.newest, build: 22 },
            here: { version: "1.5.0", build: 21, ends: day(-3), at: at(-367) },
          })),
          route: onFern,
        },
      ],
      failed: [
        "A new version could not be signed",
        {
          state: but({
            ...theNewest,
            making: {
              version: "1.6.0",
              step: 4,
              of: 26,
              word: "signing",
              left: null,
              trouble: {
                title: "Apple wants new terms accepted",
                text: "1.5.0 goes on working. Accept them, and 1.6.0 is signed by itself.",
                link: { name: "developer.apple.com", url: "https://developer.apple.com/account" },
              },
            },
          }),
          route: onFern,
        },
      ],
      goback: [
        "Going back to an earlier version",
        { state: but(theNewest), route: onFern, act: ["ask-back", "fern", "1.3.0"] },
      ],
      sign1: [
        "Being made",
        {
          state: but({ ...theNewest, making: step(9) }),
          route: onFern,
          run: (n) => but({ ...theNewest, making: step(n) }),
          next: ["app151", 0],
        },
      ],
      app151: [
        "1.3.0 again, as 1.5.1",
        {
          state: but((a) => ({
            ...theNewest,
            newest: { ...a.newest, version: "1.5.1", build: 23, notes: [note("1.3.0 again")] },
            earlier: [{ version: "1.5.0", at: at(0) }, ...a.earlier],
          })),
          route: onFern,
        },
      ],
    },
    Previews: {
      preview: ["A pull request to try", { state: base(), route: on41 }],
      prmake: [
        "Being signed",
        {
          state: preview({ making: step(12, { version: null }) }),
          route: on41,
          run: (n) => preview({ making: step(n, { version: null }) }),
          next: ["prready", 0],
        },
      ],
      prready: [
        "Signed, to install",
        { state: preview({ ready: true, size: 18 * MB }), route: on41 },
      ],
      prhome: [
        "Both on the Home Screen",
        {
          state: base(),
          route: on41,
          over: home(["Fern", ART.fern], ["Fern #41", ART.fern, "pr"]),
        },
      ],
      prgone: [
        "Merged since",
        { state: preview({ state: "merged", version: "1.6.0", here: { build: 20 } }), route: on41 },
      ],
    },
    "Everything else": {
      phones: ["Your iPhones", { state: base(), route: { at: "phones" } }],
      none: [
        "Nothing released yet",
        {
          state: but((a) => ({ newest: null, here: null, earlier: [], previews: a.previews })),
          route: onFern,
        },
      ],
      off: ["No connection", { state: base(), route: { at: "list" }, device: { online: false } }],
      notsafari: [
        "Opened inside another app",
        {
          state: base(),
          route: { at: "list" },
          device: { inside: true, safari: "/apps/demo#list" },
        },
      ],
      ipad: [
        "On something that isn’t an iPhone",
        { state: base(), route: { at: "list" }, device: { is: "other" } },
      ],
      desk: ["On a computer", { state: base(), route: { at: "list" }, device: { is: "computer" } }],
      deskapp: [
        "On a computer: one app",
        { state: base(), route: onFern, device: { is: "computer" } },
      ],
      nope: ["No such app", { state: base(), route: { at: "app", app: "fren" } }],
    },
  };
  function signing(n) {
    const states = [["ready"], ["ready"], [n], [0], [0]];
    const s = but({}, { phones: [{ ...phone, state: "signing" }] });
    return {
      ...s,
      apps: s.apps.map((a, i) => ({
        ...a,
        newest: { ...a.newest, phones: states[i][0] === "ready" ? ["this"] : [] },
        making: states[i][0] > 0 ? step(n) : null,
      })),
    };
  }

  const all = Object.assign({}, ...Object.values(SCENES));
  const show = document.createElement("div");
  show.id = "show";
  document.body.append(show);
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const asked = new URLSearchParams(location.search);
  const frozen = asked.has("still");
  let open = false;
  let timers = [];
  let current = all[location.hash.slice(1)] ? location.hash.slice(1) : "list";
  let shown = all[current][1].state;

  function list() {
    show.hidden = frozen;
    show.innerHTML =
      html`${open ? html`<div class="list"><div class="two"><button data-act="light:day">Day</button><button data-act="light:night">Night</button><button data-act="show:${current}">Again</button></div>${Object.entries(SCENES).map(([group, scenes]) => html`<h2>${group}</h2>${Object.entries(scenes).map(([id, [name]]) => html`<button data-act="show:${id}"${id === current ? html` aria-current="true"` : ""}>${name}</button>`)}`)}</div>` : ""}<button data-act="list" aria-expanded="${open}">Show…</button>`.text;
  }
  function go(id, how = "print") {
    timers.forEach(clearTimeout);
    timers = [];
    current = id;
    const scene = all[id][1];
    shown = scene.state;
    history.replaceState(null, "", `${location.pathname}${location.search}#${id}`);
    cover(scene.over ?? null);
    if (scene.act) acts[scene.act[0]](...scene.act.slice(1));
    draw(frozen ? "still" : how);
    list();
    if (frozen) return;
    const [next, wait] = scene.next ?? [];
    if (scene.run && !still.matches) {
      let n = 0;
      const more = () => {
        shown = scene.run(n);
        draw("change");
        timers.push(
          setTimeout(
            n++ < 26 ? more : () => go(next, "change"),
            n > 26 ? 500 : 70 + Math.random() * 90,
          ),
        );
      };
      more();
    } else if (next) timers.push(setTimeout(() => go(next), wait || 1400));
  }

  // What is pressed leads on to the state it would.
  const theirs = { "ask-back": acts["ask-back"], "ask-remove": acts["ask-remove"] };
  Object.assign(acts, {
    show: (id) => go(id),
    list: () => ((open = !open), list()),
    light: (which) => (document.documentElement.className = which),
    install: (app, pull) => (pull ? go("prhome") : app === "fern" ? go("ask") : go("list")),
    try: () => go("prmake"),
    back: () => (cover(null), go("sign1")),
    remove: () => go("phones"),
    add: () => go("add1"),
    another: () => go("first"),
    again: () => go("list"),
    "ask-back": (app, version) => theirs["ask-back"](app, version, shown),
    "ask-remove": (id) => theirs["ask-remove"](id, shown),
  });
  document.addEventListener(
    "click",
    (event) => {
      const link = event.target.closest("#page a, .home");
      if (!link) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const [, , app, pull] = (link.getAttribute("href") ?? "").split("/");
      go(
        link.matches(".home")
          ? "done"
          : app === "phones"
            ? "phones"
            : app === "developer-mode"
              ? "dev"
              : pull
                ? "preview"
                : app === "fern"
                  ? all[current][1].state?.apps.find((a) => a.id === "fern")?.here?.build === 21
                    ? "done"
                    : "app"
                  : app === "kettle"
                    ? "expiring"
                    : "list",
      );
    },
    true,
  );
  document.addEventListener("click", (event) => {
    if (open && !event.target.closest("#show")) ((open = false), list());
  });
  addEventListener("hashchange", () => all[location.hash.slice(1)] && go(location.hash.slice(1)));
  if (asked.has("night")) document.documentElement.className = "night";
  if (asked.has("day")) document.documentElement.className = "day";
  globalThis.SCENES = Object.keys(all);
  queueMicrotask(() => go(current));
  return () => ({
    state: shown,
    route: all[current][1].route,
    device: {
      is: "iphone",
      inside: false,
      safari: "",
      origin: location.origin,
      online: true,
      ...all[current][1].device,
    },
  });
}
