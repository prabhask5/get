// What the page says of an app, from what is known of it: no browser, no clock of its own.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";

import { goBack, modules, stand, view } from "../src/apps/page/view.js";

const now = new Date(2026, 11, 26, 21, 9).getTime();
const at = (days) => now + days * 86_400_000;
const day = (n) => new Date(at(n)).toLocaleDateString("sv-SE");
const notes = (more = {}) => ({
  id: "notes",
  name: "Notes",
  bundle: "com.example.notes",
  icon: null,
  ended: false,
  making: null,
  sending: null,
  previews: [],
  previewHere: null,
  earlier: [],
  newest: {
    version: "1.5.0",
    build: 9,
    at: at(-1),
    ends: day(360),
    size: 18e6,
    notes: [{ text: "One" }],
    phones: [],
  },
  here: { version: "1.5.0", build: 9, ends: day(360), at: at(-1) },
  ...more,
});
const phone = {
  id: "p",
  name: "iPhone 18 Pro",
  ios: "27.2",
  added: at(0),
  seen: now,
  state: "ready",
};
const state = (app, more = {}) => ({ now, phone: "p", phones: [phone], apps: [app], ...more });
const iphone = { is: "iphone", inside: false, online: true, origin: "https://get.example.com" };
const show = (app, route = { at: "app", app: "notes" }, more, device = {}) =>
  view(state(app, more), route, { ...iphone, ...device }).body.text.replace(
    /<svg[\s\S]*?<\/svg>/g,
    "",
  );
const old = (version, build, ends) => ({ here: { version, build, ends: day(ends), at: at(-300) } });

describe("where an app stands", () => {
  const cases = [
    ["is the newest", {}, "newest", "1.5.0, the newest", null],
    ["is not installed", { here: null }, "new", "1.5.0, not on this iPhone", "install notes"],
    [
      "has a newer version",
      old("1.4.0", 7, 200),
      "old",
      "1.5.0 is out, you have 1.4.0",
      "install notes",
    ],
    ["can be renewed", old("1.5.0", 8, 24), "renew", "Opens until 19 January 2027", "renew notes"],
    ["is not renewed before it is time", old("1.5.0", 8, 46), "newest", "1.5.0, the newest", null],
    [
      "ends soon, and its new signature is not there yet",
      old("1.5.0", 9, 10),
      "ending",
      "Opens until 5 January 2027",
      null,
    ],
    [
      "opens on its last day",
      old("1.5.0", 8, 0),
      "renew",
      "Opens until 26 December",
      "renew notes",
    ],
    ["ran out", old("1.5.0", 8, -1), "gone", "Doesn’t open since 25 December", "renew notes"],
    [
      "ran out, with a newer version there",
      old("1.4.0", 7, -1),
      "gone",
      "Doesn’t open since 25 December",
      "install notes",
    ],
    [
      "is on its way",
      { here: null, sending: { state: "sending", bytes: 9e6, size: 18e6 } },
      "sending",
      "1.5.0, yesterday at 21:09",
      "sending notes",
    ],
    ["has no version", { newest: null, here: null }, "none", "Nothing released yet", null],
    ["has ended", { ended: true, here: null }, "ended", "Ended", null],
  ];
  for (const [name, more, is, line, bar] of cases)
    it(name, () => {
      const s = stand(notes(more), now);
      assert.deepEqual([s.is, s.line.replace(/ 2027$/, "")], [is, line.replace(/ 2027$/, "")]);
      assert.equal(/<span class="t">(.*?)<\/span>/.exec(s.bar?.text ?? "")?.[1] ?? null, bar);
    });
});

describe("the page", () => {
  it("never lets a name or a note be markup", () => {
    const evil = '<img src=x onerror="alert(1)">';
    for (const app of [
      notes({ name: evil }),
      notes({ newest: { ...notes().newest, notes: [{ text: evil }] } }),
      notes({ previews: [{ pull: 4, title: evil, notes: [], state: "open", at: now }] }),
    ])
      for (const route of [{ at: "app", app: "notes" }, { at: "list" }])
        assert.ok(!show(app, route).includes("<img src=x"));
    assert.ok(!show(notes(), { at: "app", app: evil }).includes("<img"));
  });

  it("goes back under a higher number", () => {
    assert.match(goBack(state(notes()), "notes", "1.3.0").text, /comes out again as 1\.5\.1/);
  });

  it("says what is wrong, and goes on offering what works", () => {
    const trouble = {
      title: "Apple wants new terms accepted",
      text: "1.5.0 goes on working.",
      link: { name: "developer.apple.com", url: "https://developer.apple.com/account" },
    };
    const page = show(
      notes({ making: { version: "1.6.0", step: 4, of: 26, word: "signing", trouble } }),
    );
    assert.match(page, /1\.6\.0 couldn’t be signed/);
    assert.match(page, /open notes/);
    assert.match(page, /https:\/\/developer\.apple\.com\/account/);
  });

  it("has an iPhone that is not on the list added first, wherever it goes", () => {
    for (const route of [{ at: "list" }, { at: "app", app: "notes" }, { at: "phones" }])
      assert.match(show(notes(), route, { phone: null }), /add this iphone/);
  });

  it("waits for Apple and for the signing", () => {
    assert.match(
      show(notes(), { at: "list" }, { phones: [{ ...phone, state: "checking" }] }),
      /Apple is checking this iPhone/,
    );
    assert.match(
      show(notes(), { at: "list" }, { phones: [{ ...phone, state: "signing" }] }),
      /Signing for this iPhone/,
    );
  });

  it("offers nothing that cannot work", () => {
    assert.match(show(notes(), { at: "list" }, {}, { online: false }), /No connection/);
    assert.match(
      show(notes(), { at: "list" }, {}, { inside: true, safari: "x-safari-https://x" }),
      /href="x-safari-https/,
    );
    assert.match(show(notes(), { at: "list" }, {}, { is: "other" }), /iPhone only/);
    const desk = show(notes(), { at: "app", app: "notes" }, {}, { is: "computer" });
    assert.ok(!/class="cmd/.test(desk) && /Point your iPhone/.test(desk));
    assert.match(show(notes(), { at: "app", app: "nots" }), /no app called “nots”/);
    assert.match(show(notes(), { at: "pull", app: "notes", pull: 9 }), /No such preview/);
  });

  it("shows a preview from being built to being merged", () => {
    const p = (more) =>
      show(
        notes({
          previews: [
            {
              pull: 4,
              title: "Lines",
              notes: [],
              state: "open",
              at: now,
              tests: "All passed",
              ready: false,
              making: null,
              here: null,
              sending: null,
              bundle: "com.example.notes.preview",
              ...more,
            },
          ],
        }),
        { at: "pull", app: "notes", pull: 4 },
      );
    assert.match(p({}), /try notes #4/);
    assert.match(
      p({ making: { step: 3, of: 26, word: "signing", left: 50 } }),
      /signing notes #4[\s\S]*about 1 min/,
    );
    assert.match(p({ ready: true }), /install notes #4/);
    assert.match(p({ ready: true, here: { build: 12 } }), /com\.example\.notes\.preview:\/\//);
    assert.match(p({ ready: true, here: { build: 12 }, newer: true }), /install notes #4/);
    assert.match(
      p({ state: "merged", version: "1.6.0", here: { build: 12 } }),
      /You can delete Notes #4 .* 1\.6\.0 has everything/,
    );
  });
});

describe("the code for the iPhone", () => {
  it("is the one a camera read", () => {
    // It was read back with OpenCV.
    const grid = modules("https://get.example.com/apps/notes");
    assert.equal(grid.length, 29);
    assert.equal(
      createHash("sha256").update(JSON.stringify(grid)).digest("hex").slice(0, 16),
      "10a6dfe13f2a3808",
    );
    assert.throws(() => modules("x".repeat(107)));
  });
});
