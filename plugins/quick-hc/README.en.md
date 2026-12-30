# Quick hc

[中文](README.md)

A Winc code plugin: create a [herdr-core](https://github.com/herdrdev/herdr-core) (`hc`) background session for the current folder and attach to it in a Winc terminal tab, in one click. Detach and the session keeps running in the background; the Herdr phone app and your desktop can both take over the same session.

Inspired by [winc-quick-agent](https://github.com/dongge2003/winc-quick-agent), except this starts an hc background session instead of a plain terminal process tied to the Winc window. The session name is derived from the folder name and cleaned up dynamically, which a declarative plugin cannot do, hence a code plugin.

## Usage

- The "Quick hc" status-bar button, `Ctrl+Alt+H` (`⌥⌘H` on macOS), or the project / folder / editor context menu.
- The folder is the project root; from a folder's context menu it is that folder; with no project open it is the current file's directory.
- Equivalent commands:

  ```bash
  hc run --bg --no-parent --no-notify --name <name> --cwd <folder>
  hc attach <name>   # in the new Winc terminal tab
  ```

- Detach with `Ctrl+\`; the session keeps running. Click again to re-enter the same session.

## How the session name is chosen

The folder's name, edited into what `hc run --name` accepts (1-32 characters of `a-z`, `0-9`, `-`, `_`): lowercased, accents folded, runs of other characters (spaces, dots, `+`, CJK, ...) become one `-`, leading/trailing separators dropped, truncated to 32. A name with nothing usable left becomes `hc-<hash of the full path>`, stable for the same folder. A name that looks like a terminal id (`t14`) gets a `-term` suffix.

Existing sessions: a live one with the same name and folder is re-entered (can be turned off in settings, then each click creates `name-2`, `name-3`, ...); a finished one for the same folder is removed and recreated; a live one belonging to a different folder is left alone and the next suffix is tried.

## Settings

Under Settings → Plugins → Quick hc:

- **Start in new sessions**: default shell / pi / Claude Code / Codex.
- **Re-enter existing session**: on by default.

## Requirements

- Winc 0.4.0 or later with the Terminal module enabled, Node.js on `PATH`, and herdr-core installed with `hc` on `PATH` and its local core working (`hc ls` in a normal terminal).
- On first enable, approve: running `node main.js`, running `hc`, and workspace file reading (only used to find the current file's folder when no project is open; nothing is written). Remote (SSH) workspaces are not supported yet.

## Install

- **ZIP**: Settings → Plugins → Add Plugin → Choose ZIP Archive.
- **Development folder**: unzip, then Settings → Plugins → Add Plugin → Load Development Plugin and pick this folder.
