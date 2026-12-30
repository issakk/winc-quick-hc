"use strict";
/* Mock Winc host: drives quick-hc/main.js over Content-Length framed JSON-RPC,
 * plus unit checks for the session-name cleaning. */
const { spawn } = require("child_process");
const path = require("path");
const assert = require("assert");

const fs = require("fs");
const PLUGIN = [
  path.join(__dirname, "..", "quick-hc"),
  path.join(__dirname, "..", "plugins", "quick-hc"),
  path.join(__dirname, ".."),
].find((dir) => fs.existsSync(path.join(dir, "main.js")));
const MAIN = path.join(PLUGIN, "main.js");
const { sessionBaseName, candidateName, samePath } = require(MAIN);

// --- name cleaning -------------------------------------------------------
assert.strictEqual(sessionBaseName("C:\\work\\ClipPlus"), "clipplus");
assert.strictEqual(sessionBaseName("C:\\work\\my project.v2\\"), "my-project-v2");
assert.strictEqual(sessionBaseName("/home/wong/C++ 笔记"), "c");
assert.strictEqual(sessionBaseName("D:\\code\\café-app"), "cafe-app");
assert.strictEqual(sessionBaseName("D:\\code\\t14"), "t14-term");
assert.strictEqual(sessionBaseName("D:\\code\\__weird--name__"), "weird-name");
assert.strictEqual(
  sessionBaseName("D:\\code\\a-very-long-project-name-that-keeps-going"),
  "a-very-long-project-name-that-ke",
);
const chinese = sessionBaseName("D:\\项目\\中文项目");
assert.match(chinese, /^hc-[a-z0-9]{6}$/);
assert.strictEqual(chinese, sessionBaseName("D:\\项目\\中文项目")); // stable
assert.notStrictEqual(chinese, sessionBaseName("D:\\项目\\另一个项目"));
assert.strictEqual(candidateName("app", 1), "app");
assert.strictEqual(candidateName("app", 2), "app-2");
assert.strictEqual(
  candidateName("a-very-long-project-name-that-ke", 12),
  "a-very-long-project-name-that-12",
);
assert.ok(samePath("C:\\Work\\App\\", "c:/work/app"));
assert.ok(!samePath("/home/wong/App", "/home/wong/app"));
console.log("ok - session name cleaning");

// --- mock host -----------------------------------------------------------
function frame(message) {
  const body = Buffer.from(JSON.stringify(message), "utf8");
  return Buffer.concat([
    Buffer.from(`Content-Length: ${body.length}\r\n\r\n`),
    body,
  ]);
}

class Host {
  constructor(replies) {
    this.replies = replies;
    this.received = [];
    this.waiters = [];
    this.buffer = Buffer.alloc(0);
    this.child = spawn("node", [MAIN], { stdio: ["pipe", "pipe", "inherit"] });
    this.child.stdout.on("data", (chunk) => this.onData(chunk));
  }
  onData(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    for (;;) {
      const end = this.buffer.indexOf("\r\n\r\n");
      if (end === -1) return;
      const length = Number(
        /content-length:\s*(\d+)/i.exec(
          this.buffer.subarray(0, end).toString("ascii"),
        )[1],
      );
      if (this.buffer.length < end + 4 + length) return;
      const message = JSON.parse(
        this.buffer.subarray(end + 4, end + 4 + length).toString("utf8"),
      );
      this.buffer = this.buffer.subarray(end + 4 + length);
      this.received.push(message);
      if (message.id !== undefined && message.method) {
        const reply = this.replies[message.method];
        const result =
          typeof reply === "function" ? reply(message.params) : reply;
        if (result instanceof Error) {
          this.send({
            jsonrpc: "2.0",
            id: message.id,
            error: { code: -32000, message: result.message },
          });
        } else {
          this.send({ jsonrpc: "2.0", id: message.id, result: result ?? {} });
        }
      }
      this.waiters = this.waiters.filter((w) => !w(message));
    }
  }
  send(message) {
    this.child.stdin.write(frame(message));
  }
  notify(method, params) {
    this.send({ jsonrpc: "2.0", method, params });
  }
  waitFor(predicate, what) {
    const found = this.received.find(predicate);
    if (found) return Promise.resolve(found);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`timeout waiting for ${what}`)),
        5000,
      );
      this.waiters.push((message) => {
        if (predicate(message)) {
          clearTimeout(timer);
          resolve(message);
          return true;
        }
        return false;
      });
    });
  }
  hcCalls() {
    return this.received
      .filter((m) => m.method === "winc/run")
      .map((m) => m.params.argv);
  }
  async stop() {
    this.notify("winc/exit", {});
    await new Promise((resolve) => this.child.on("exit", resolve));
  }
}

const ok = (stdout = "") => ({ code: 0, stdout, stderr: "" });
const fail = (stderr, code = 1) => ({ code, stdout: "", stderr });

/* A fake hc: `terminals` maps name -> { state, cwd }; run/rm mutate it. */
function fakeHc(terminals, extra) {
  return (params) => {
    const argv = params.argv;
    assert.strictEqual(argv[0], "hc");
    const args = argv.slice(1);
    if (extra) {
      const override = extra(args);
      if (override) return override;
    }
    if (args[0] === "get") {
      const name = args[args.length - 1];
      const found = terminals[name];
      return found
        ? ok(JSON.stringify({ name, ...found }))
        : fail(`error: no terminal named ${name}`);
    }
    if (args[0] === "rm") {
      delete terminals[args[1]];
      return ok();
    }
    if (args[0] === "run") {
      const name = args[args.indexOf("--name") + 1];
      const cwd = args[args.indexOf("--cwd") + 1];
      if (terminals[name]) return fail(`error: name ${name} is already taken`);
      terminals[name] = { state: "live", cwd };
      return ok(`t9 ${name}\n`);
    }
    return fail(`unknown command ${args[0]}`);
  };
}

async function scenario(name, { settings = {}, workspace, context, replies, locale }, check) {
  const host = new Host(replies);
  host.notify("winc/initialize", { settings, workspace, locale: locale || "zh-CN" });
  host.notify("winc/action", { action: "open", context: context || {} });
  try {
    await check(host);
    console.log(`ok - ${name}`);
  } finally {
    await host.stop();
  }
}

const attachOf = (host) =>
  host.waitFor((m) => m.method === "winc/openTerminal", "openTerminal");

(async () => {
  // 1. New session: name cleaned from the folder, bg create, then attach.
  await scenario(
    "creates a bg session named after the folder and attaches",
    {
      workspace: { path: "C:\\work\\My Project.v2" },
      replies: {
        "winc/run": fakeHc({}),
        "winc/openTerminal": { id: 1 },
      },
    },
    async (host) => {
      const attach = await attachOf(host);
      assert.deepStrictEqual(attach.params.argv, [
        "hc", "attach", "my-project-v2",
      ]);
      assert.strictEqual(attach.params.show, true);
      assert.deepStrictEqual(host.hcCalls(), [
        ["hc", "get", "--json", "my-project-v2"],
        [
          "hc", "run", "--bg", "--no-parent", "--no-notify",
          "--name", "my-project-v2", "--cwd", "C:\\work\\My Project.v2",
        ],
      ]);
    },
  );

  // 2. Live session for the same folder: attach only, no create.
  await scenario(
    "reuses a live session for the same folder",
    {
      workspace: { path: "C:\\work\\app" },
      replies: {
        "winc/run": fakeHc({
          app: { state: "live", cwd: "c:/work/app/" },
        }),
        "winc/openTerminal": { id: 1 },
      },
    },
    async (host) => {
      const attach = await attachOf(host);
      assert.deepStrictEqual(attach.params.argv, ["hc", "attach", "app"]);
      assert.deepStrictEqual(host.hcCalls(), [
        ["hc", "get", "--json", "app"],
      ]);
      const note = await host.waitFor(
        (m) => m.method === "winc/notify",
        "reuse notify",
      );
      assert.match(note.params.message, /已有的 hc session「app」/);
    },
  );

  // 3. Finished session for the same folder: removed, then recreated.
  await scenario(
    "recreates a finished session",
    {
      workspace: { path: "C:\\work\\app" },
      replies: {
        "winc/run": fakeHc({
          app: { state: "finished", cwd: "C:\\work\\app" },
        }),
        "winc/openTerminal": { id: 1 },
      },
    },
    async (host) => {
      await attachOf(host);
      assert.deepStrictEqual(
        host.hcCalls().map((argv) => argv[1]),
        ["get", "rm", "run"],
      );
    },
  );

  // 4. Same name, different folder: left alone, app-2 is created.
  await scenario(
    "same folder name elsewhere gets a -2 suffix",
    {
      workspace: { path: "E:\\other\\app" },
      replies: {
        "winc/run": fakeHc({
          app: { state: "live", cwd: "C:\\work\\app" },
        }),
        "winc/openTerminal": { id: 1 },
      },
    },
    async (host) => {
      const attach = await attachOf(host);
      assert.deepStrictEqual(attach.params.argv, ["hc", "attach", "app-2"]);
      const run = host.hcCalls().find((argv) => argv[1] === "run");
      assert.strictEqual(run[run.indexOf("--cwd") + 1], "E:\\other\\app");
    },
  );

  // 5. Purely Chinese folder name: stable hc-<hash> name.
  await scenario(
    "chinese folder name becomes hc-<hash>",
    {
      workspace: { path: "D:\\项目\\中文项目" },
      replies: {
        "winc/run": fakeHc({}),
        "winc/openTerminal": { id: 1 },
      },
    },
    async (host) => {
      const attach = await attachOf(host);
      assert.match(attach.params.argv[2], /^hc-[a-z0-9]{6}$/);
    },
  );

  // 6. Program setting: pi is started inside the new session.
  await scenario(
    "program setting starts pi in the session",
    {
      settings: { program: "pi" },
      workspace: { path: "C:\\work\\app" },
      replies: {
        "winc/run": fakeHc({}),
        "winc/openTerminal": { id: 1 },
      },
    },
    async (host) => {
      await attachOf(host);
      const run = host.hcCalls().find((argv) => argv[1] === "run");
      assert.deepStrictEqual(run.slice(-2), ["--", "pi"]);
    },
  );

  // 7. Reuse off: always a fresh session with the next suffix.
  await scenario(
    "reuse off always creates a new session",
    {
      settings: { reuseExisting: false },
      workspace: { path: "C:\\work\\app" },
      replies: {
        "winc/run": fakeHc({
          app: { state: "live", cwd: "C:\\work\\app" },
        }),
        "winc/openTerminal": { id: 1 },
      },
    },
    async (host) => {
      const attach = await attachOf(host);
      assert.deepStrictEqual(attach.params.argv, ["hc", "attach", "app-2"]);
    },
  );

  // 8. Folder context menu wins over the workspace root.
  await scenario(
    "folder menu uses that folder",
    {
      workspace: { path: "C:\\work\\app" },
      context: { target: "folder", path: "C:\\work\\app\\sub dir", remote: null },
      replies: {
        "winc/run": fakeHc({}),
        "winc/openTerminal": { id: 1 },
      },
    },
    async (host) => {
      const attach = await attachOf(host);
      assert.deepStrictEqual(attach.params.argv, ["hc", "attach", "sub-dir"]);
    },
  );

  // 9. Older hc without --no-parent: retry without the new flags.
  await scenario(
    "retries without --no-parent on old hc",
    {
      workspace: { path: "C:\\work\\app" },
      replies: {
        "winc/run": fakeHc({}, (args) =>
          args.includes("--no-parent")
            ? fail("error: unexpected argument '--no-parent'")
            : null,
        ),
        "winc/openTerminal": { id: 1 },
      },
    },
    async (host) => {
      await attachOf(host);
      const runs = host.hcCalls().filter((argv) => argv[1] === "run");
      assert.strictEqual(runs.length, 2);
      assert.ok(!runs[1].includes("--no-parent"));
    },
  );

  // 10. Core pipe denied: error notification with the fix, no attach.
  await scenario(
    "pipe denial explains how to restart the core",
    {
      workspace: { path: "C:\\work\\app" },
      replies: {
        "winc/run": fakeHc({}, (args) =>
          args[0] === "run"
            ? fail("core exists but this process cannot access its pipe: 拒绝访问。 (os error 5)")
            : null,
        ),
        "winc/openTerminal": { id: 1 },
      },
    },
    async (host) => {
      const note = await host.waitFor(
        (m) => m.method === "winc/notify" && m.params.level === "error",
        "error notify",
      );
      assert.match(note.params.message, /hc server stop/);
      assert.ok(
        !host.received.some((m) => m.method === "winc/openTerminal"),
      );
    },
  );

  // 11. Attach tab exits: released so it stops counting against the
  // 32-terminal limit for the plugin process.
  await scenario(
    "releases the terminal when the attach tab exits",
    {
      workspace: { path: "C:\\work\\app" },
      replies: {
        "winc/run": fakeHc({}),
        "winc/openTerminal": { id: 7 },
        "winc/releaseTerminal": {},
      },
    },
    async (host) => {
      await attachOf(host);
      host.notify("winc/terminalExited", { id: 7, code: 0, signal: null });
      const release = await host.waitFor(
        (m) => m.method === "winc/releaseTerminal",
        "releaseTerminal",
      );
      assert.deepStrictEqual(release.params, { id: 7 });
    },
  );

  // 12. English interface: notifications follow the initialize locale.
  await scenario(
    "english locale gets english messages",
    {
      workspace: { path: "C:\\work\\app" },
      locale: "en-US",
      replies: {
        "winc/run": fakeHc({
          app: { state: "live", cwd: "C:\\work\\app" },
        }),
        "winc/openTerminal": { id: 1 },
      },
    },
    async (host) => {
      await attachOf(host);
      const note = await host.waitFor(
        (m) => m.method === "winc/notify",
        "reuse notify",
      );
      assert.match(note.params.message, /Attached to the existing hc session/);
    },
  );

  console.log("all scenarios passed");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
