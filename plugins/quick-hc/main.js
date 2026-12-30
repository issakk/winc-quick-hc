"use strict";
/*
 * Quick hc — Winc code plugin main process.
 *
 * One click (status-bar button, Ctrl+Alt+H, or the project / folder /
 * editor menu) opens a herdr-core (`hc`) background session for the
 * current folder and attaches to it in a Winc terminal tab:
 *
 *   hc run --bg --no-parent --no-notify --name <name> --cwd <folder>
 *   hc attach <name>            (in the new Winc terminal tab)
 *
 * The session name is the folder's base name, cleaned up to what
 * `hc run --name` accepts: 1-32 characters of a-z, 0-9, "-" and "_".
 * Clicking again reuses the live session for the same folder instead
 * of creating a duplicate; a finished session with the same name is
 * removed and recreated; a live session with the same name but a
 * different folder is left alone and the next name (name-2, name-3,
 * ...) is tried.
 *
 * Winc starts this script with Node.js and exchanges JSON-RPC 2.0
 * messages with it over stdin/stdout, each framed with a
 * Content-Length header (the Language Server Protocol framing).
 * Host requests used: winc/run (run `hc` in the background and read
 * its exit code and output), winc/openTerminal (open the attach tab),
 * winc/releaseTerminal (free each attach tab once it exits; Winc
 * keeps at most 32 terminals per plugin process, finished ones
 * included) and, only as a fallback when no folder is open,
 * winc/getEditor.
 */

const state = {
  settings: {},
  locale: "zh-CN",
  workspacePath: null, // folder of the window
  workspaceRemote: false,
  nextId: 1,
  pending: new Map(), // request id -> { resolve, reject }
  queue: Promise.resolve(), // actions run one at a time, in arrival order
};

// ---------------------------------------------------------------------------
// Session names
// ---------------------------------------------------------------------------

/** Last path segment, for both Windows and POSIX paths. */
function baseName(path) {
  const trimmed = String(path).replace(/[\\/]+$/, "");
  const parts = trimmed.split(/[\\/]+/).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : "";
}

/** Parent folder of a file path, keeping a drive root intact. */
function dirName(path) {
  const trimmed = String(path).replace(/[\\/]+$/, "");
  const cut = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
  if (cut === -1) return null;
  if (cut === 0) return trimmed.slice(0, 1);
  const parent = trimmed.slice(0, cut);
  return /^[A-Za-z]:$/.test(parent) ? parent + "\\" : parent;
}

/** Short deterministic hash, for folder names with no usable letters. */
function hash6(text) {
  let hash = 0x811c9dc5;
  for (const ch of String(text)) {
    hash ^= ch.codePointAt(0);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36).padStart(6, "0").slice(0, 6);
}

/**
 * A folder name cleaned up for `hc run --name` (1-32 chars of
 * a-z, 0-9, "-" and "_"): lowercased, accents folded, every run of
 * other characters (spaces, dots, "+", CJK, ...) becomes one "-",
 * leading/trailing separators dropped, truncated to 32. A name with
 * nothing usable left (e.g. a purely Chinese folder name) becomes
 * "hc-<hash of the full path>", and a name that looks like a
 * terminal id ("t14") gets a "-term" suffix so `hc attach` cannot
 * mistake it for an id.
 */
function sessionBaseName(folderPath) {
  const raw = baseName(folderPath);
  let name = raw
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "") // combining accents left by NFKD
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[-_]+|[-_]+$/g, "");
  if (!name) name = `hc-${hash6(folderPath)}`;
  if (/^t\d+$/.test(name)) name = `${name}-term`;
  return name.slice(0, 32).replace(/[-_]+$/, "") || `hc-${hash6(folderPath)}`;
}

/** The nth candidate for a base name: name, name-2, name-3, ... */
function candidateName(base, n) {
  if (n <= 1) return base;
  const suffix = `-${n}`;
  return base.slice(0, 32 - suffix.length).replace(/[-_]+$/, "") + suffix;
}

/** Whether two folder paths name the same folder. */
function samePath(a, b) {
  const norm = (p) => String(p).replace(/\\/g, "/").replace(/\/+$/, "");
  let left = norm(a);
  let right = norm(b);
  const windowsish = /^[A-Za-z]:/.test(left) || /^[A-Za-z]:/.test(right) ||
    String(a).includes("\\") || String(b).includes("\\");
  if (windowsish) {
    left = left.toLowerCase();
    right = right.toLowerCase();
  }
  return left === right;
}

// ---------------------------------------------------------------------------
// Messages, in the language Winc's interface uses (winc/initialize locale)
// ---------------------------------------------------------------------------

const STRINGS = {
  zh: {
    reused: (name) => `已进入已有的 hc session「${name}」，分离按 Ctrl+\\。`,
    remote: "当前是远程（SSH）工作区，快速打开 hc 只支持本机文件夹。",
    noFolder: "先打开一个项目文件夹，再快速打开 hc。",
    tooMany: (base) =>
      `同名的 hc session 太多了（${base}、${base}-2、…），先清理几个再试。`,
    failed: (message) => `快速打开 hc 失败：${message}`,
    permissionHint:
      "请在「设置 → 插件 → 快速打开 hc」的权限列表里，确认启动 hc、node 和文件读取都已打开。",
    pipeHint:
      "herdr-core 可能被管理员终端或 SSH 会话先启动了：在管理员终端里 hc server stop，再在普通终端里 hc server start。",
    notFoundHint:
      "Winc 没在 PATH 里找到 hc：先完全退出并重开 Winc（它继承启动时的 PATH，装 hc 之前启动的看不到新 PATH）；还不行就在 PowerShell 里跑 where.exe hc 核对，并确认 %LOCALAPPDATA%\\Programs\\herdr-core 在用户 PATH 里。",
    stageRejected: (stage, message) => `${stage}时被拒绝：${message}`,
    runHc: "runHc",
    openTerminal: "openTerminal",
    readDocument: "readDocument",
  },
  en: {
    reused: (name) =>
      `Attached to the existing hc session "${name}". Detach with Ctrl+\\.`,
    remote: "This is a remote (SSH) workspace; Quick hc only supports local folders.",
    noFolder: "Open a project folder first, then use Quick hc.",
    tooMany: (base) =>
      `Too many hc sessions share this name (${base}, ${base}-2, ...). Remove a few and try again.`,
    failed: (message) => `Quick hc failed: ${message}`,
    permissionHint:
      "In Settings → Plugins → Quick hc, check that the permissions to run hc, node and read files are all on.",
    pipeHint:
      "herdr-core may have been started first from an administrator terminal or an SSH session: run hc server stop in an administrator terminal, then hc server start in a normal terminal.",
    notFoundHint:
      "Winc could not find hc on PATH: fully quit and reopen Winc (it inherits the PATH from when it started, so one started before hc was installed cannot see the new PATH). If that does not help, run where.exe hc in PowerShell and check that %LOCALAPPDATA%\\Programs\\herdr-core is on your user PATH.",
    stageRejected: (stage, message) => `${stage} was refused: ${message}`,
    runHc: "Running hc",
    openTerminal: "Opening the terminal",
    readDocument: "Reading the current document",
  },
};

function t(key, ...args) {
  const table = /^zh/i.test(state.locale || "") ? STRINGS.zh : STRINGS.en;
  const value = table[key];
  return typeof value === "function" ? value(...args) : value;
}

// ---------------------------------------------------------------------------
// Transport
// ---------------------------------------------------------------------------

function send(message) {
  const body = Buffer.from(JSON.stringify(message), "utf8");
  process.stdout.write(`Content-Length: ${body.length}\r\n\r\n`);
  process.stdout.write(body);
}

function notify(message, error) {
  const params = { message };
  if (error) params.level = "error";
  send({ jsonrpc: "2.0", method: "winc/notify", params });
}

function request(method, params, stage) {
  const id = state.nextId++;
  return new Promise((resolve, reject) => {
    state.pending.set(id, {
      resolve,
      reject: (error) => {
        if (stage) error.message = t("stageRejected", t(stage), error.message);
        reject(error);
      },
    });
    send({ jsonrpc: "2.0", id, method, params: params || {} });
  });
}

function handle(message) {
  // A reply to one of our requests.
  if (message.id !== undefined && message.method === undefined) {
    const pending = state.pending.get(message.id);
    if (!pending) return;
    state.pending.delete(message.id);
    if (message.error) {
      const text =
        (message.error && message.error.message) || "Winc request failed";
      pending.reject(new Error(text));
    } else {
      pending.resolve(message.result);
    }
    return;
  }
  const params = message.params || {};
  switch (message.method) {
    case "winc/initialize":
      state.settings = params.settings || {};
      if (typeof params.locale === "string") state.locale = params.locale;
      setWorkspace(params.workspace);
      break;
    case "winc/settingsChanged":
      state.settings = params.settings || {};
      break;
    case "winc/workspaceChanged":
      setWorkspace(params);
      break;
    case "winc/action":
      if (params.action === "open") {
        const context = params.context || {};
        state.queue = state.queue.then(() => open(context)).catch(() => {});
      }
      break;
    case "winc/terminalExited":
      // Free the finished attach tab, or it counts against the
      // 32-terminal limit for this plugin process forever.
      if (typeof params.id === "number" && params.id >= 1) {
        request("winc/releaseTerminal", { id: params.id }).catch(() => {});
      }
      break;
    case "winc/exit":
      process.exit(0);
      break;
    default:
      break;
  }
}

/** Remember the window folder from a workspace / place object. */
function setWorkspace(place) {
  if (!place || typeof place !== "object") {
    state.workspacePath = null;
    state.workspaceRemote = false;
    return;
  }
  if (place.remote && typeof place.remote.path === "string") {
    state.workspacePath = place.remote.path;
    state.workspaceRemote = true;
    return;
  }
  state.workspacePath = typeof place.path === "string" ? place.path : null;
  state.workspaceRemote = false;
}

function startTransport() {
  let buffer = Buffer.alloc(0);
  process.stdin.on("data", (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    for (;;) {
      const headerEnd = buffer.indexOf("\r\n\r\n");
      if (headerEnd === -1) return;
      const header = buffer.subarray(0, headerEnd).toString("ascii");
      const match = /content-length:\s*(\d+)/i.exec(header);
      if (!match) {
        buffer = buffer.subarray(headerEnd + 4);
        continue;
      }
      const length = Number(match[1]);
      const start = headerEnd + 4;
      if (buffer.length < start + length) return;
      const body = buffer.subarray(start, start + length).toString("utf8");
      buffer = buffer.subarray(start + length);
      let message;
      try {
        message = JSON.parse(body);
      } catch {
        continue;
      }
      handle(message);
    }
  });
  process.stdin.on("end", () => process.exit(0));
}

// ---------------------------------------------------------------------------
// Talking to hc through Winc
// ---------------------------------------------------------------------------

function setting(key, fallback) {
  const value = state.settings[key];
  return value === undefined || value === null ? fallback : value;
}

/** Run `hc` in the background; resolves to { code, stdout, stderr }. */
async function hc(argv) {
  const result = await request(
    "winc/run",
    { argv: ["hc", ...argv], timeout: 30 },
    "runHc",
  );
  return {
    code: result && typeof result.code === "number" ? result.code : null,
    stdout: (result && result.stdout) || "",
    stderr: (result && result.stderr) || "",
  };
}

/** The hc terminal called `name`, or null when there is none. */
async function getTerminal(name) {
  const result = await hc(["get", "--json", name]);
  if (result.code !== 0) return null;
  try {
    const parsed = JSON.parse(result.stdout);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

/** Create the background session; returns the hc result. */
async function createSession(name, folder) {
  const program = setting("program", "shell");
  const tail = program && program !== "shell" ? ["--", program] : [];
  const base = ["run", "--bg", "--name", name, "--cwd", folder, ...tail];
  // --no-parent: the session must not die with whatever terminal
  // happened to launch Winc. --no-notify: no exit note is owed to
  // anyone. Older hc builds may not know these flags; retry without.
  let result = await hc([
    "run", "--bg", "--no-parent", "--no-notify",
    "--name", name, "--cwd", folder, ...tail,
  ]);
  const text = `${result.stderr}\n${result.stdout}`;
  if (
    result.code !== 0 &&
    /unknown|unexpected|unrecogni[sz]ed|invalid argument|未知|无法识别/i.test(text)
  ) {
    result = await hc(base);
  }
  return result;
}

// hc reports a clash as: a live terminal is already named "app".
// Keep this narrow: other errors contain words like "exists" too
// ("core exists but this process cannot access its pipe: ...").
const NAME_TAKEN = /name_taken|already named|name .*already|already taken/i;

/** Attach to `name` in a new Winc terminal tab. */
async function attach(name, folder, reused) {
  const params = {
    argv: ["hc", "attach", name],
    title: `hc · ${name}`,
    show: true,
  };
  try {
    await request("winc/openTerminal", params, "openTerminal");
  } catch (first) {
    // Without a workspace folder Winc may need the folder spelled out.
    try {
      await request(
        "winc/openTerminal",
        { ...params, cwd: { path: folder } },
        "openTerminal",
      );
    } catch {
      throw first;
    }
  }
  if (reused) {
    notify(t("reused", name));
  }
}

/** The folder the session should start in, or a reason there is none. */
async function targetFolder(context) {
  if (context.target === "folder" && context.path && !context.remote) {
    return { folder: context.path };
  }
  if (context.remote) return { remote: true };
  if (state.workspacePath) {
    return state.workspaceRemote
      ? { remote: true }
      : { folder: state.workspacePath };
  }
  if (context.path) {
    const folder = dirName(context.path);
    if (folder) return { folder };
  }
  try {
    const editor = await request("winc/getEditor", {}, "readDocument");
    if (editor && editor.remote) return { remote: true };
    if (editor && editor.path) {
      const folder = dirName(editor.path);
      if (folder) return { folder };
    }
  } catch {
    // No document, or no file permission: fall through to the hint.
  }
  return {};
}

async function open(context) {
  try {
    const { folder, remote } = await targetFolder(context || {});
    if (remote) {
      notify(t("remote"), true);
      return;
    }
    if (!folder) {
      notify(t("noFolder"), true);
      return;
    }
    const reuse = setting("reuseExisting", true) !== false;
    const base = sessionBaseName(folder);

    for (let n = 1; n <= 20; n++) {
      const name = candidateName(base, n);
      const existing = await getTerminal(name);
      if (existing && existing.state === "live") {
        const sameFolder = !existing.cwd || samePath(existing.cwd, folder);
        if (reuse && sameFolder) {
          await attach(name, folder, true);
          return;
        }
        continue; // someone else's session, or a fresh one was asked for
      }
      if (existing && existing.state === "finished") {
        if (existing.cwd && !samePath(existing.cwd, folder)) continue;
        await hc(["rm", name]).catch(() => {}); // clear the dead record
      }
      let result = await createSession(name, folder);
      if (result.code === 0) {
        await attach(name, folder, false);
        return;
      }
      const text = `${result.stderr}\n${result.stdout}`.trim();
      if (NAME_TAKEN.test(text)) {
        // Lost a race, or a finished record still holds the name.
        const again = await getTerminal(name);
        if (again && again.state === "live" && reuse) {
          await attach(name, folder, true);
          return;
        }
        if (again && again.state === "finished") {
          await hc(["rm", name]).catch(() => {});
          result = await createSession(name, folder);
          if (result.code === 0) {
            await attach(name, folder, false);
            return;
          }
        }
        continue;
      }
      throw new Error(text || `hc run 退出码 ${result.code}`);
    }
    notify(t("tooMany", base), true);
  } catch (error) {
    notify(t("failed", explain(error)), true);
  }
}

/** An error message with the hint that actually unblocks the user. */
function explain(error) {
  const message = String((error && error.message) || error)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);
  let hint = "";
  if (/权限|permission/i.test(message)) {
    hint = t("permissionHint");
  } else if (/pipe|os error 5|拒绝访问|access.*denied/i.test(message)) {
    hint = t("pipeHint");
  } else if (/not found|no such|找不到|不存在.*程序|无法启动/i.test(message)) {
    hint = t("notFoundHint");
  }
  return hint ? `${message} ${hint}` : message;
}

if (require.main === module) startTransport();

module.exports = { baseName, dirName, sessionBaseName, candidateName, samePath };
