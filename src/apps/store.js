// Everything the apps' page knows, in one Durable Object: the apps and their files, the iPhones, what each has,
// and who is looking right now. One object, so nothing here can be half true, and every open page hears of a
// change the moment it is made.

import { DurableObject } from "cloudflare:workers";
import { hash, keypair, secret, signed } from "./proof.js";

const CHUNK = 1 << 20;
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
export const LINK_MS = 10 * MINUTE;
export const STUCK_MS = 2 * MINUTE;
const KEPT = 10; // versions of each app
const PREVIEW_DAYS = 30;
const SAID_EVERY_MS = 250; // how often a page hears of bytes
const REPORT_MS = 1000;
const AGAIN_MINUTES = [1, 5, 15, 60];

const TABLES = `
create table if not exists apps (id text primary key, number integer, repo text, repo_id integer, name text, icon blob, icon_at integer, ended integer default 0, builds integer default 0);
create table if not exists chunks (file text, n integer, data blob, primary key (file, n));
create table if not exists files (file text primary key, size integer, sha text, at integer);
create table if not exists built (app text, pull integer, commit_ text, version text, title text, notes text, at integer, file text, primary key (app, pull, commit_));
create table if not exists versions (app text, version text, build integer, commit_ text, at integer, signed integer, ends text, size integer, notes text, file text, gone integer default 0, bundle text, phones text, primary key (app, version));
create table if not exists previews (app text, pull integer, title text, notes text, commit_ text, at integer, state text, version text, over integer, build integer, ends text, size integer, file text, signed_commit text, bundle text, tests text, primary key (app, pull));
create table if not exists making (app text, pull integer, version text, step integer, of_ integer, word text, left_ integer, trouble text, at integer, primary key (app, pull));
create table if not exists keys (hash text primary key, app text, pull integer);
create table if not exists phones (id text primary key, udid text unique, model text, name text, ios text, added integer, seen integer, state text, checked integer);
create table if not exists devices (device text primary key, phone text);
create table if not exists here (phone text, app text, pull integer, version text, build integer, at integer, primary key (phone, app, pull));
create table if not exists links (token text primary key, app text, pull integer, file text, build integer, phone text, made integer, asked integer, bytes integer default 0, size integer, ended integer);
create table if not exists invites (token text primary key, until integer);
create table if not exists arrivals (token text primary key, phone text, until integer);
create table if not exists builds (app text, build integer, ends text, primary key (app, build));
create table if not exists wanted (app text, what text, at integer, primary key (app, what));
create table if not exists own (name text primary key, value text);
`;

export class Apps extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.saidAt = 0;
    ctx.blockConcurrencyWhile(async () => {
      this.sql.exec(TABLES);
    });
  }

  all(query, ...values) {
    return this.sql.exec(query, ...values).toArray();
  }

  one(query, ...values) {
    return this.all(query, ...values)[0] ?? null;
  }

  // ---- Files ------------------------------------------------------------------------------------------

  async write(stream) {
    const file = secret(12);
    let size = 0;
    let n = 0;
    let rest = [];
    let held = 0;
    const keep = () => {
      const whole = new Uint8Array(held);
      let at = 0;
      for (const piece of rest) {
        whole.set(piece, at);
        at += piece.length;
      }
      for (at = 0; at + CHUNK <= whole.length; at += CHUNK)
        this.sql.exec(
          "insert into chunks values (?, ?, ?)",
          file,
          n++,
          whole.slice(at, at + CHUNK).buffer,
        );
      rest = at < whole.length ? [whole.slice(at)] : [];
      held = whole.length - at;
    };
    const digest = new crypto.DigestStream("SHA-256");
    const summing = digest.getWriter();
    try {
      for await (const piece of stream) {
        await summing.write(piece);
        rest.push(piece);
        held += piece.length;
        size += piece.length;
        if (held >= CHUNK) keep();
      }
    } catch (error) {
      this.drop(file);
      throw error;
    }
    keep();
    if (held) this.sql.exec("insert into chunks values (?, ?, ?)", file, n, rest[0].buffer);
    await summing.close();
    const sha = [...new Uint8Array(await digest.digest)]
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    this.sql.exec("insert into files values (?, ?, ?, ?)", file, size, sha, Date.now());
    return { file, size, sha };
  }

  drop(file) {
    if (!file) return;
    this.sql.exec("delete from chunks where file = ?", file);
    this.sql.exec("delete from files where file = ?", file);
  }

  /** The bytes of a file from `from` to `to`, a piece at a time and only as fast as they are taken. */
  read(file, from, to, taken = () => {}) {
    const { readable, writable } = new FixedLengthStream(to + 1 - from);
    const pour = async () => {
      const out = writable.getWriter();
      for (let at = from; at <= to; ) {
        const n = Math.floor(at / CHUNK);
        const row = this.one("select data from chunks where file = ? and n = ?", file, n);
        if (!row) return out.abort(new Error("the file is gone"));
        const piece = new Uint8Array(row.data).subarray(
          at - n * CHUNK,
          Math.min(CHUNK, to + 1 - n * CHUNK),
        );
        await out.write(piece);
        at += piece.length;
        taken(at);
      }
      await out.close();
    };
    // An iPhone that stops in the middle ends the stream; what it has is known already.
    this.ctx.waitUntil(pour().catch(() => {}));
    return readable;
  }

  // ---- What a page shows ------------------------------------------------------------------------------

  state(phone) {
    const now = Date.now();
    const me = phone ? this.one("select * from phones where id = ?", phone) : null;
    const apps = this.all("select * from apps order by name collate nocase");
    return {
      now,
      phone: me?.id ?? null,
      phones: this.all("select * from phones order by added").map(
        ({ id, name, ios, added, seen, state, checked }) => ({
          id,
          name,
          ios,
          added,
          seen,
          state,
          checked,
        }),
      ),
      apps: apps.map((app) => this.app(app, me, now)),
    };
  }

  app(app, me, now) {
    const versions = this.all(
      "select * from versions where app = ? and gone = 0 order by build desc",
      app.id,
    );
    const newest = [...versions].sort((a, b) => order(b.version, a.version))[0];
    const here = (pull) =>
      me &&
      this.one(
        "select version, build, at from here where phone = ? and app = ? and pull = ?",
        me.id,
        app.id,
        pull,
      );
    const has = here(0);
    // The end of what this iPhone has is the end of what was signed as that build, not of what is newest.
    const ends =
      has &&
      this.one("select ends from builds where app = ? and build = ?", app.id, has.build)?.ends;
    const making = (pull) => {
      const m = this.one("select * from making where app = ? and pull = ?", app.id, pull);
      return (
        m && {
          version: m.version,
          step: m.step,
          of: m.of_,
          word: m.word,
          left: m.left_,
          trouble: m.trouble ? JSON.parse(m.trouble) : null,
          at: m.at,
        }
      );
    };
    const previews = this.all("select * from previews where app = ? order by at desc", app.id);
    const latest =
      me &&
      this.one(
        "select pull from here where phone = ? and app = ? and pull > 0 order by at desc limit 1",
        me.id,
        app.id,
      );
    return {
      id: app.id,
      name: app.name,
      repo: app.repo,
      icon: app.icon_at ? `/apps/icon/${app.id}?${app.icon_at}` : null,
      ended: Boolean(app.ended),
      bundle: newest?.bundle ?? null,
      newest: newest
        ? {
            version: newest.version,
            build: newest.build,
            at: newest.at,
            ends: newest.ends,
            size: newest.size,
            notes: JSON.parse(newest.notes ?? "[]"),
            phones: JSON.parse(newest.phones ?? "[]"),
          }
        : null,
      earlier: versions
        .filter((v) => v !== newest)
        .sort((a, b) => order(b.version, a.version))
        .map(({ version, at }) => ({ version, at })),
      making: making(0),
      here: has ? { ...has, ends } : null,
      sending: this.sending(app.id, 0, me, now),
      previews: previews.map((p) => ({
        pull: p.pull,
        title: p.title,
        notes: JSON.parse(p.notes ?? "[]"),
        state: p.state,
        version: p.version,
        tests: p.tests,
        at: p.at,
        ready: Boolean(p.file) && p.signed_commit === p.commit_,
        bundle: p.bundle,
        newer: Boolean(here(p.pull)) && p.build > here(p.pull).build,
        size: p.size,
        making: making(p.pull),
        here: here(p.pull),
        sending: this.sending(app.id, p.pull, me, now),
      })),
      previewHere: latest?.pull ?? null,
    };
  }

  /** What became of the last press on install. */
  sending(app, pull, me, now) {
    const link =
      me &&
      this.one(
        "select * from links where app = ? and pull = ? and phone = ? order by made desc limit 1",
        app,
        pull,
        me.id,
      );
    if (!link || now - link.made > DAY) return null;
    const has = this.one(
      "select build from here where phone = ? and app = ? and pull = ?",
      me.id,
      app,
      pull,
    );
    if (has && has.build >= link.build) return null;
    if (link.ended)
      return now - link.ended < LINK_MS
        ? { state: "finishing", bytes: link.size, size: link.size }
        : null;
    if (link.bytes)
      return now - link.made < 60 * MINUTE
        ? { state: "sending", bytes: link.bytes, size: link.size }
        : null;
    if (now - link.made >= STUCK_MS)
      return now - link.made < 60 * MINUTE ? { state: "stuck", at: link.made } : null;
    return { state: "asked", at: link.made };
  }

  tell(now = true) {
    if (!now && Date.now() - this.saidAt < SAID_EVERY_MS) return;
    this.saidAt = Date.now();
    if (now) this.ctx.waitUntil(this.report());
    const words = new Map();
    for (const socket of this.ctx.getWebSockets()) {
      const phone = socket.deserializeAttachment() ?? "";
      if (!words.has(phone)) words.set(phone, JSON.stringify(this.state(phone)));
      try {
        socket.send(words.get(phone));
      } catch {
        // It is gone, and closes by itself.
      }
    }
  }

  webSocketMessage() {}

  webSocketClose(socket) {
    socket.close();
  }

  async alarm() {
    this.sql.exec("delete from invites where until < ?", Date.now());
    this.sql.exec("delete from arrivals where until < ?", Date.now());
    this.sql.exec("delete from links where made < ?", Date.now() - DAY);
    this.tell();
    await this.reporting();
  }

  async later(ms) {
    const set = await this.ctx.storage.getAlarm();
    const at = Date.now() + ms;
    if (!set || set > at || set < Date.now()) await this.ctx.storage.setAlarm(at);
  }

  // ---- What the dashboard hears -----------------------------------------------------------------------

  own(name, value) {
    if (value === undefined)
      return JSON.parse(this.one("select value from own where name = ?", name)?.value ?? "null");
    this.sql.exec("insert or replace into own values (?, ?)", name, JSON.stringify(value));
  }

  /** What signs for this page: made once, and it never leaves. */
  async key() {
    if (!this.own("key")) this.own("key", await keypair());
    return this.own("key");
  }

  async keys() {
    const { kty, n, e, kid } = await this.key();
    return { keys: [{ kty, n, e, kid, alg: "RS256", use: "sig" }] };
  }

  /** Everything but who looks at the page: the standards dashboard shows it, and pushes what is new in it. */
  board() {
    return {
      phones: this.all("select id, name, state, added from phones order by added"),
      apple: this.own("apple") ?? {},
      apps: this.all("select * from apps order by name collate nocase").map((app) => {
        const { newest, earlier, making, previews, bundle } = this.app(app, null, 0);
        return {
          id: app.id,
          number: app.number,
          name: app.name,
          repo: app.repo,
          icon: app.icon_at ?? 0,
          ended: Boolean(app.ended),
          bundle,
          newest,
          earlier,
          making,
          here: this.all(
            "select phone, pull, version, build, at, (select ends from builds where builds.app = here.app and builds.build = here.build) as ends from here where app = ? order by at",
            app.id,
          ),
          previews: previews.map(({ pull, state, version, ready, at, size, making }) => ({
            pull,
            state,
            version,
            ready,
            at,
            size,
            making,
          })),
        };
      }),
    };
  }

  /** What changed is told within a second or so, several changes at once. While the dashboard does not answer, a
   *  change has it asked again at once, but not more than every minute. */
  async report() {
    if (!this.env.DASHBOARD) return;
    const due = this.own("due");
    const now = Date.now();
    if (due && (due.at < now + REPORT_MS || now - (due.asked ?? 0) < MINUTE)) return;
    this.own("due", { at: now + REPORT_MS, tries: due?.tries ?? 0 });
    await this.later(REPORT_MS);
  }

  async reporting() {
    const due = this.own("due");
    if (!due) return;
    if (due.at > Date.now() + 100) return this.later(due.at - Date.now());
    const said = JSON.stringify(this.board());
    const mark = await hash(said);
    this.own("due", null); // what changes from here on is told again
    try {
      if (mark !== this.own("reported")) await this.post(said);
      this.own("reported", mark);
    } catch (error) {
      console.log(`the dashboard did not take it: ${error}`);
      const wait = AGAIN_MINUTES[Math.min(due.tries, AGAIN_MINUTES.length - 1)] * MINUTE;
      this.own("due", { at: Date.now() + wait, tries: due.tries + 1, asked: Date.now() });
      await this.later(wait);
    }
  }

  async post(said) {
    const at = `${this.env.DASHBOARD}/hooks/iphone`;
    const send = async (address, type, body) => {
      const now = Math.floor(Date.now() / 1000);
      const word = await signed(
        { iss: this.env.PAGE, aud: "standards-dashboard", iat: now, exp: now + 300 },
        await this.key(),
      );
      const res = await fetch(address, {
        method: "POST",
        headers: { authorization: `Bearer ${word}`, "content-type": type },
        body,
      });
      if (!res.ok) throw new Error(`it answered ${res.status}`);
      return res.json();
    };
    // It answers which icons it does not have as they are now.
    for (const id of (await send(at, "application/json", said)).icons ?? []) {
      const icon = this.icon(id);
      if (icon) await send(`${at}?icon=${encodeURIComponent(id)}`, "image/png", icon);
    }
  }

  icon(id) {
    return this.one("select icon from apps where id = ?", id)?.icon ?? null;
  }

  // ---- The iPhones ------------------------------------------------------------------------------------

  invite() {
    const token = secret();
    this.sql.exec("insert into invites values (?, ?)", token, Date.now() + 30 * MINUTE);
    return token;
  }

  invited(token) {
    return Boolean(
      this.one("select 1 from invites where token = ? and until > ?", token, Date.now()),
    );
  }

  /** An iPhone answered its profile. Where Safari goes on, with a word that is good once. */
  added(token, { udid, model, ios, name }) {
    if (!this.invited(token)) return null;
    this.sql.exec("delete from invites where token = ?", token);
    let phone = this.one("select id from phones where udid = ?", udid)?.id;
    if (phone)
      this.sql.exec(
        "update phones set ios = ?, name = ?, seen = ? where id = ?",
        ios,
        name,
        Date.now(),
        phone,
      );
    else {
      phone = secret(9);
      this.sql.exec(
        "insert into phones values (?, ?, ?, ?, ?, ?, ?, 'new', null)",
        phone,
        udid,
        model,
        name,
        ios,
        Date.now(),
        Date.now(),
      );
    }
    const arrival = secret();
    this.sql.exec("insert into arrivals values (?, ?, ?)", arrival, phone, Date.now() + LINK_MS);
    this.tell();
    return arrival;
  }

  arrived(token) {
    const found = this.one(
      "select phone from arrivals where token = ? and until > ?",
      token,
      Date.now(),
    );
    this.sql.exec("delete from arrivals where token = ?", token);
    return found?.phone ?? null;
  }

  remove(phone) {
    for (const table of ["here", "links", "devices"])
      this.sql.exec(`delete from ${table} where phone = ?`, phone);
    this.sql.exec("delete from phones where id = ?", phone);
    this.tell();
  }

  // ---- Installing -------------------------------------------------------------------------------------

  async link(id, pull, phone) {
    const file = pull
      ? this.one(
          "select file, build, size from previews where app = ? and pull = ? and file is not null",
          id,
          pull,
        )
      : this.all(
          "select version, file, build, size from versions where app = ? and gone = 0 and file is not null",
          id,
        ).sort((a, b) => order(b.version, a.version))[0];
    if (!file) return null;
    const token = secret();
    this.sql.exec(
      "insert into links (token, app, pull, file, build, phone, made, size) values (?, ?, ?, ?, ?, ?, ?, ?)",
      token,
      id,
      pull,
      file.file,
      file.build,
      phone,
      Date.now(),
      file.size,
    );
    await this.later(STUCK_MS + 500);
    this.tell();
    return token;
  }

  linked(token) {
    const link = this.one(
      "select * from links where token = ? and made > ?",
      token,
      Date.now() - LINK_MS,
    );
    if (!link) return null;
    const app = this.one("select * from apps where id = ?", link.app);
    const signed = link.pull
      ? this.one(
          "select '0.0.0' as version, bundle from previews where app = ? and file = ?",
          link.app,
          link.file,
        )
      : this.one(
          "select version, bundle from versions where app = ? and file = ?",
          link.app,
          link.file,
        );
    if (!signed) return null;
    return {
      ...signed,
      app: link.app,
      name: app.name + (link.pull ? ` #${link.pull}` : ""),
      file: link.file,
    };
  }

  /** What the app says when it opens, and what it is told. */
  async asked(key, said) {
    const known = this.one("select app, pull from keys where hash = ?", await hash(key));
    if (!known) return null;
    const phone = this.who(said, known);
    if (phone) {
      const now = Date.now();
      this.sql.exec("update phones set seen = ? where id = ?", now, phone);
      const had = this.one(
        "select build from here where phone = ? and app = ? and pull = ?",
        phone,
        known.app,
        known.pull,
      );
      if (known.pull)
        this.sql.exec(
          "delete from here where phone = ? and app = ? and pull > 0 and pull <> ?",
          phone,
          known.app,
          known.pull,
        );
      if (had?.build !== said.build) {
        this.sql.exec(
          "insert or replace into here values (?, ?, ?, ?, ?, ?)",
          phone,
          known.app,
          known.pull,
          said.version,
          said.build,
          now,
        );
        this.tell();
      }
    }
    const newest = known.pull
      ? this.one(
          "select '0.0.0' as version, build, notes, file from previews where app = ? and pull = ?",
          known.app,
          known.pull,
        )
      : this.all(
          "select version, build, notes, file from versions where app = ? and gone = 0 and file is not null",
          known.app,
        ).sort((a, b) => order(b.version, a.version))[0];
    if (!newest?.file) return { version: said.version, build: said.build, notes: [] };
    const answer = {
      version: newest.version,
      build: newest.build,
      notes: JSON.parse(newest.notes ?? "[]").map((n) => n.text),
    };
    if (said.install) answer.link = await this.link(known.app, known.pull, phone);
    return answer;
  }

  /** Which iPhone it is. Apps don't know the ID it is on the list with, so it is the one that fetched this app. */
  who({ phone: device, model }, { app, pull }) {
    if (!device) return null;
    const known = this.one("select phone from devices where device = ?", device)?.phone;
    if (known) return known;
    const fetched = this.one(
      "select phone from links where app = ? and pull = ? and ended is not null and phone in (select id from phones where model = ?) order by ended desc limit 1",
      app,
      pull,
      model,
    )?.phone;
    const alike = this.all("select id from phones where model = ?", model);
    const phone = fetched ?? (alike.length === 1 ? alike[0].id : null);
    if (phone) this.sql.exec("insert or replace into devices values (?, ?)", device, phone);
    return phone;
  }

  want(app, what) {
    this.sql.exec(
      "insert or replace into wanted values (?, ?, ?)",
      app,
      JSON.stringify(what),
      Date.now(),
    );
    this.sql.exec(
      "insert or replace into making values (?, ?, ?, 0, 26, 'waiting', null, null, ?)",
      app,
      what.pull ?? 0,
      what.back ?? null,
      Date.now(),
    );
    this.tell();
  }

  // ---- What runs of standards say ---------------------------------------------------------------------

  /** An app that was built and is not signed yet. The first one ties its name to its repository. */
  async built(about, repository, stream) {
    const app = this.one("select * from apps where id = ?", about.app);
    if (app && app.repo_id !== repository.id) {
      await read(stream);
      return { refused: `${about.app} is ${app.repo}'s` };
    }
    const { file, size, sha } = await this.write(stream);
    if (!app) {
      const number = (this.one("select max(number) as n from apps")?.n ?? 0) + 1;
      this.sql.exec(
        "insert into apps (id, number, repo, repo_id, name) values (?, ?, ?, ?, ?)",
        about.app,
        number,
        repository.name,
        repository.id,
        about.name,
      );
    }
    this.sql.exec("update apps set repo = ?, ended = 0 where id = ?", repository.name, about.app);
    const pull = about.pull ?? 0;
    if (!pull) this.sql.exec("update apps set name = ? where id = ?", about.name, about.app);
    for (const old of this.all(
      "select file from built where app = ? and pull = ? and (pull > 0 or commit_ = ?)",
      about.app,
      pull,
      about.commit,
    ))
      this.drop(old.file);
    this.sql.exec(
      "delete from built where app = ? and pull = ? and (pull > 0 or commit_ = ?)",
      about.app,
      pull,
      about.commit,
    );
    this.sql.exec(
      "insert into built values (?, ?, ?, ?, ?, ?, ?, ?)",
      about.app,
      pull,
      about.commit,
      null,
      about.title ?? null,
      JSON.stringify(about.notes ?? []),
      Date.now(),
      file,
    );
    if (pull)
      this.sql.exec(
        "insert into previews (app, pull, title, notes, commit_, at, tests, state) values (?, ?, ?, ?, ?, ?, ?, 'open') on conflict (app, pull) do update set title = excluded.title, tests = excluded.tests, notes = excluded.notes, commit_ = excluded.commit_, at = excluded.at, state = 'open', over = null",
        about.app,
        pull,
        about.title ?? `Pull request ${pull}`,
        JSON.stringify(about.notes ?? []),
        about.commit,
        Date.now(),
        about.tests ?? null,
      );
    this.prune(about.app);
    this.tell();
    return { file, size, sha };
  }

  /** The picture of its icon: main's, or a pull request's while there is no other. */
  picture(id, repository, pull, bytes) {
    const app = this.one("select repo_id, icon_at from apps where id = ?", id);
    if (app?.repo_id !== repository || (pull && app.icon_at)) return;
    this.sql.exec("update apps set icon = ?, icon_at = ? where id = ?", bytes, Date.now(), id);
    this.tell();
  }

  /** All that signing has to know to see what is due. It asks every hour, and as often the dashboard is told
   *  everything, whatever it has: it may have lost what it had. */
  async work() {
    this.own("reported", null);
    await this.report();
    return {
      apple: this.own("apple") ?? {},
      phones: this.all("select id, udid, name, state from phones"),
      wanted: this.all("select * from wanted").map((w) => ({ app: w.app, ...JSON.parse(w.what) })),
      apps: this.all("select * from apps").map((a) => ({
        id: a.id,
        number: a.number,
        repo: a.repo,
        name: a.name,
        ended: Boolean(a.ended),
        builds: a.builds,
        built: this.all(
          "select pull, commit_ as 'commit', title, notes, file, (select sha from files where files.file = built.file) as sha from built where app = ? order by at",
          a.id,
        ).map((b) => ({ ...b, notes: JSON.parse(b.notes) })),
        versions: this.all(
          "select version, build, commit_ as 'commit', at, ends, file, gone, notes, phones, (select sha from files where files.file = versions.file) as sha from versions where app = ?",
          a.id,
        ).map((v) => ({ ...v, notes: JSON.parse(v.notes), phones: JSON.parse(v.phones) })),
        previews: this.all(
          "select pull, state, build, ends, commit_ as 'commit', signed_commit as signed, file from previews where app = ?",
          a.id,
        ),
      })),
    };
  }

  number(app) {
    this.sql.exec("update apps set builds = builds + 1 where id = ?", app);
    return this.one("select builds from apps where id = ?", app)?.builds ?? null;
  }

  told(said) {
    const now = Date.now();
    if (said.apple) this.own("apple", { ...this.own("apple"), ...said.apple });
    if (said.making) {
      const m = said.making;
      if (m.trouble) {
        const had = this.one(
          "select trouble from making where app = ? and pull = ?",
          m.app,
          m.pull ?? 0,
        )?.trouble;
        const was = had ? JSON.parse(had) : null;
        const same = was?.title === m.trouble.title;
        m.trouble = {
          ...m.trouble,
          since: same ? was.since : now,
          tries: (same ? was.tries : 0) + 1,
        };
      }
      this.sql.exec(
        "insert or replace into making values (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        m.app,
        m.pull ?? 0,
        m.version ?? null,
        m.step ?? 0,
        m.of ?? 26,
        m.word ?? "signing",
        m.left ?? null,
        m.trouble ? JSON.stringify(m.trouble) : null,
        now,
      );
    }
    if (said.made)
      this.sql.exec(
        "delete from making where app = ? and pull = ?",
        said.made.app,
        said.made.pull ?? 0,
      );
    if (said.unwanted)
      this.sql.exec(
        "delete from wanted where app = ? and what = ?",
        said.unwanted.app,
        JSON.stringify(said.unwanted.what),
      );
    for (const p of said.phones ?? [])
      this.sql.exec("update phones set state = ?, checked = ? where id = ?", p.state, now, p.id);
    if (said.pull)
      this.sql.exec(
        "update previews set state = ?, version = coalesce(?, version), over = coalesce(over, ?) where app = ? and pull = ?",
        said.pull.state,
        said.pull.version ?? null,
        said.pull.state === "open" ? null : now,
        said.pull.app,
        said.pull.pull,
      );
    if (said.withdrawn)
      this.sql.exec(
        "update versions set gone = ? where app = ? and version = ?",
        said.withdrawn.gone ? 1 : 0,
        said.withdrawn.app,
        said.withdrawn.version,
      );
    if (said.ended) this.sql.exec("update apps set ended = 1 where id = ?", said.ended.app);
    this.tell();
  }

  /** A signed app: the newest of its version, or of its pull request. */
  async signed(about, stream) {
    const app = this.one("select * from apps where id = ?", about.app);
    if (!app) {
      await read(stream);
      return { refused: "no such app" };
    }
    const { file, size, sha } = await this.write(stream);
    if (about.sha && about.sha !== sha) {
      this.drop(file);
      return { refused: "it arrived broken" };
    }
    const now = Date.now();
    this.sql.exec(
      "insert or replace into keys values (?, ?, ?)",
      about.key,
      about.app,
      about.pull ?? 0,
    );
    this.sql.exec(
      "insert or replace into builds values (?, ?, ?)",
      about.app,
      about.build,
      about.ends,
    );
    if (about.pull) {
      this.drop(
        this.one("select file from previews where app = ? and pull = ?", about.app, about.pull)
          ?.file,
      );
      this.sql.exec(
        "update previews set build = ?, ends = ?, size = ?, file = ?, signed_commit = ?, bundle = ? where app = ? and pull = ?",
        about.build,
        about.ends,
        size,
        file,
        about.commit,
        about.bundle,
        about.app,
        about.pull,
      );
    } else {
      const old = this.one(
        "select * from versions where app = ? and version = ?",
        about.app,
        about.version,
      );
      this.drop(old?.file);
      this.sql.exec(
        "insert or replace into versions values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)",
        about.app,
        about.version,
        about.build,
        about.commit,
        old?.at ?? now,
        now,
        about.ends,
        size,
        JSON.stringify(about.notes ?? []),
        file,
        about.bundle,
        JSON.stringify(about.phones ?? []),
      );
      for (const b of this.all(
        "select file from built where app = ? and pull = 0 and commit_ = ?",
        about.app,
        about.commit,
      ))
        this.drop(b.file);
      this.sql.exec(
        "delete from built where app = ? and pull = 0 and commit_ = ?",
        about.app,
        about.commit,
      );
    }
    this.sql.exec("delete from making where app = ? and pull = ?", about.app, about.pull ?? 0);
    this.prune(about.app);
    this.tell();
    return { file, size, sha };
  }

  /** Files nobody can ask for any more. */
  prune(app, now = Date.now()) {
    const versions = this.all(
      "select version, file, build from versions where app = ? and file is not null",
      app,
    ).sort((a, b) => order(b.version, a.version));
    for (const v of versions.slice(KEPT)) {
      if (this.one("select 1 from here where app = ? and pull = 0 and version = ?", app, v.version))
        continue;
      this.drop(v.file);
      this.sql.exec("delete from versions where app = ? and version = ?", app, v.version);
    }
    for (const p of this.all(
      "select pull, file from previews where app = ? and ((over is not null and over < ?) or at < ?)",
      app,
      now - DAY,
      now - PREVIEW_DAYS * DAY,
    )) {
      this.drop(p.file);
      for (const b of this.all("select file from built where app = ? and pull = ?", app, p.pull))
        this.drop(b.file);
      this.sql.exec("delete from built where app = ? and pull = ?", app, p.pull);
      this.sql.exec("delete from previews where app = ? and pull = ?", app, p.pull);
      this.sql.exec("delete from making where app = ? and pull = ?", app, p.pull);
    }
    // What main built and never became a version: the last three.
    for (const b of this.all(
      "select commit_, file from built where app = ? and pull = 0 order by at desc",
      app,
    ).slice(3)) {
      this.drop(b.file);
      this.sql.exec("delete from built where app = ? and pull = 0 and commit_ = ?", app, b.commit_);
    }
  }

  // ---- What only a stream can say ---------------------------------------------------------------------

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/live") {
      const [theirs, ours] = Object.values(new WebSocketPair());
      const phone = url.searchParams.get("phone") ?? "";
      this.ctx.acceptWebSocket(ours);
      ours.serializeAttachment(phone);
      ours.send(JSON.stringify(this.state(phone)));
      return new Response(null, { status: 101, webSocket: theirs });
    }
    const token = url.searchParams.get("link");
    const file = token ? this.linked(token)?.file : url.searchParams.get("file");
    const about = file && this.one("select size from files where file = ?", file);
    if (!about) return new Response(null, { status: 404 });
    const m = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get("range") ?? "");
    const from = m ? Number(m[1]) : 0;
    const to = m?.[2] ? Math.min(Number(m[2]), about.size - 1) : about.size - 1;
    if (from > to)
      return new Response(null, {
        status: 416,
        headers: { "content-range": `bytes */${about.size}` },
      });
    const headers = { "content-length": String(to - from + 1), "accept-ranges": "bytes" };
    if (m) headers["content-range"] = `bytes ${from}-${to}/${about.size}`;
    if (request.method === "HEAD") return new Response(null, { headers });
    const taken = (at) => {
      if (!token) return;
      this.sql.exec(
        "update links set bytes = max(bytes, ?), asked = coalesce(asked, ?), ended = case when ? >= size then coalesce(ended, ?) else ended end where token = ?",
        at,
        Date.now(),
        at,
        Date.now(),
        token,
      );
      this.tell(at >= about.size);
    };
    return new Response(this.read(file, from, to, taken), { status: m ? 206 : 200, headers });
  }
}

/** Below, equal or above zero, as the first version is older, the same or newer. */
export function order(a, b) {
  const [x, y] = [a, b].map((v) => v.split(".").map(Number));
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

/** To the end, for nothing: who is still sending hears no answer. */
const read = (stream) => stream.pipeTo(new WritableStream());
