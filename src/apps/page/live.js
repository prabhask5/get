// The page in a browser: where somebody is, what they press, and what changes by itself.

import { view, skeleton, goBack, removal } from "./view.js";

const root = document.getElementById("page");
const overlay = document.getElementById("over");
const kind = document.body.dataset.kind;
const still = matchMedia("(prefers-reduced-motion: reduce)");
let state = JSON.parse(document.getElementById("state").textContent);
let online = navigator.onLine !== false;
let asked = false; // the profile was asked for on this page
let socket = null;
let tries = 0;
let turning = 0;

const agent = navigator.userAgent;
const iphone = /iPhone/.test(agent);
const device = () => ({
  is: iphone
    ? "iphone"
    : /iPad|Android/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1)
      ? "other"
      : "computer",
  // Apps open links in a browser of their own, whose name has no Safari, or somebody else's.
  inside:
    iphone &&
    !navigator.standalone &&
    (!/Safari\//.test(agent) || /CriOS|FxiOS|EdgiOS|GSA|Instagram|FBAN|FBAV|Line\//.test(agent)),
  safari: `x-safari-${location.href}`,
  origin: location.origin,
  online,
});

function route() {
  const [, , app, pull] = location.pathname.replace(/\/+$/, "").split("/");
  if (["phones", "add", "adding", "developer-mode"].includes(app)) return { at: app };
  return app ? { at: pull ? "pull" : "app", app, pull: Number(pull) || 0 } : { at: "list" };
}

let place = () => ({
  state,
  route: asked && route().at === "list" ? { at: "adding" } : route(),
  device: device(),
});

/** Draws the page. `how`: "print" from the top, line after line; "change" only the lines that are not the same. */
export function draw(how = "print") {
  const { state: s, route: r, device: d } = place();
  const { title, kind: layout, body } = view(s, r, d);
  document.title = title;
  root.className = layout;
  if (how === "change") {
    const next = document.createElement("div");
    next.innerHTML = body.text;
    const [old, now] = [root, next].map((x) =>
      [...x.querySelectorAll(".ln")].filter((e) => !e.parentElement.closest(".ln")),
    );
    if (old.length === now.length && old.every((e, i) => e.tagName === now[i].tagName)) {
      root.classList.remove("print");
      old.forEach((e, i) => {
        if (e.outerHTML === now[i].outerHTML || bare(e) === bare(now[i])) return;
        // A bar that only fills is filled, not printed again.
        const [a, b] = [e, now[i]].map((x) => x.querySelector(".cells"));
        if (a && b && words(e) === words(now[i])) return fill(e, now[i]);
        now[i].classList.add("changed");
        e.replaceWith(now[i]);
      });
      return;
    }
  }
  root.innerHTML = body.text;
  root.classList.toggle("print", how === "print");
  if (how === "print")
    root.querySelectorAll(".ln").forEach((e, i) => e.style.setProperty("--i", i));
  clearInterval(turning);
  const sk = document.getElementById("sk");
  if (sk) {
    let t = 0;
    const turn = () => (sk.innerHTML = skeleton(t++).text);
    turn();
    if (!still.matches) turning = setInterval(turn, 90);
  }
}

const bare = (e) => {
  const c = e.cloneNode(true);
  c.removeAttribute("style");
  c.classList.remove("changed");
  return c.outerHTML;
};
const words = (e) => [...e.querySelectorAll(".t, .nm, .st")].map((x) => x.textContent).join("|");
function fill(e, next) {
  const on = [...next.querySelectorAll(".cells i")].map((i) => i.className);
  // Never backwards: what was said late does not take back what is there.
  e.querySelectorAll(".cells i").forEach((i, n) => on[n] && (i.className = on[n]));
  const [a, b] = [e, next].map((x) => x.querySelector(".pc"));
  if (a && b) a.textContent = b.textContent;
}

function cover(markup) {
  overlay.innerHTML = markup?.text ?? "";
  root.inert = Boolean(markup);
  overlay.querySelector(".sheet button")?.focus({ preventScroll: true });
}

async function send(path, body) {
  const res = await fetch(`/apps/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (res.status === 403) location.reload(); // signed out: the sign-in comes with the page
  return res.ok ? res.json() : null;
}

export const acts = {
  async install(app, pull) {
    const got = await send("install", { app, pull: Number(pull) || 0 });
    if (got?.link) location.href = got.link;
  },
  try: (app, pull) => send("try", { app, pull: Number(pull) }),
  back(app, version) {
    cover(null);
    return send("back", { app, version });
  },
  remove(phone) {
    cover(null);
    return send("remove", { phone });
  },
  add() {
    asked = true;
    location.href = "/apps/profile";
    setTimeout(() => draw(), 600);
  },
  another: () => go("/apps/add"),
  again: () => location.reload(),
  "ask-back": (app, version, of = state) => cover(goBack(of, app, version)),
  "ask-remove": (phone, of = state) => cover(removal(of, phone)),
  close: () => cover(null),
};

function go(path) {
  history.pushState(null, "", path);
  scrollTo(0, 0);
  draw();
}

/** From the list to an app and back, its icon flies to its place. */
function fly(icon, change) {
  if (!document.startViewTransition || still.matches || !icon) return change();
  icon.style.viewTransitionName = "ic";
  const name = icon.closest("a")?.getAttribute("href");
  const moving = document.startViewTransition(() => {
    change();
    root.classList.remove("print");
    const to =
      root.querySelector(".ic.big") ?? root.querySelector(`a[href="${name ?? before}"] .ic`);
    if (to) to.style.viewTransitionName = "ic";
  });
  moving.ready.catch(() => {});
  moving.finished
    .catch(() => {})
    .then(() => root.querySelectorAll(".ic").forEach((i) => (i.style.viewTransitionName = "")));
}
let before = "";

document.addEventListener("click", (event) => {
  const act = event.target.closest("[data-act]");
  if (act) {
    const [name, ...more] = act.dataset.act.split(":");
    return acts[name]?.(...more);
  }
  const to = event.target.closest("a[data-to]");
  if (!to || event.metaKey || event.ctrlKey || event.shiftKey || event.button) return;
  event.preventDefault();
  before = location.pathname;
  fly(to.querySelector(".ic") ?? root.querySelector(".ic.big"), () => go(to.getAttribute("href")));
});
addEventListener("popstate", () => draw());
addEventListener("keydown", (event) => event.key === "Escape" && cover(null));

// The sheet follows the finger down, and goes when it was pulled far or fast enough.
let pulled = null;
overlay.addEventListener("pointerdown", (event) => {
  const sheet = event.target.closest(".sheet");
  if (sheet && !event.target.closest("button")) {
    pulled = { sheet, y: event.clientY, t: event.timeStamp };
    sheet.setPointerCapture(event.pointerId);
  }
});
overlay.addEventListener("pointermove", (event) => {
  if (pulled)
    pulled.sheet.style.setProperty("--pull", `${Math.max(0, event.clientY - pulled.y)}px`);
});
for (const end of ["pointerup", "pointercancel"])
  overlay.addEventListener(end, (event) => {
    if (!pulled) return;
    const far = event.clientY - pulled.y;
    const fast = far / Math.max(1, event.timeStamp - pulled.t);
    if (end === "pointerup" && (far > 120 || (far > 24 && fast > 0.6))) cover(null);
    else pulled.sheet.style.setProperty("--pull", "0px");
    pulled = null;
  });

/** What is new, the moment it is. */
function listen() {
  if (kind !== "live") return;
  socket = new WebSocket(`${location.origin.replace(/^http/, "ws")}/apps/live`);
  socket.onopen = () => (tries = 0);
  socket.onmessage = ({ data }) => {
    const first = !state;
    state = JSON.parse(data);
    if (!online) {
      online = true;
      return draw();
    }
    if (state.phone) asked = false;
    draw(first ? "print" : "change");
  };
  socket.onclose = () => {
    socket = null;
    if (document.visibilityState === "visible")
      setTimeout(() => socket ?? listen(), Math.min(30_000, 500 * 2 ** tries++));
  };
}
addEventListener("offline", () => kind === "live" && ((online = false), draw()));
addEventListener("online", () => {
  if (kind !== "live") return;
  tries = 0;
  if (!socket) listen();
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && !socket) {
    tries = 0;
    listen();
  }
});
// What is said in minutes and days is said again as they pass.
setInterval(() => {
  if (kind !== "live" || !state || document.visibilityState !== "visible") return;
  state = { ...state, now: Date.now() };
  draw("change");
}, 30_000);

if (kind === "demo") place = begin({ draw, cover, acts });
else if (kind === "setup")
  place = () => ({
    state: { now: Date.now(), phone: null, phones: [], apps: [] },
    route: { at: "setup" },
    device: { ...device(), is: "setup" },
  });
draw();
listen();
