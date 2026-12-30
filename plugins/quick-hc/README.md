# 快速打开 hc（Quick hc）

[English](README.en.md)

Winc 代码插件：一键为当前文件夹创建 [herdr-core](https://github.com/herdrdev/herdr-core)（`hc`）后台 session，并立刻在 Winc 终端标签里进入。分离后 session 继续在后台跑，手机 Herdr App 和电脑都能接管同一个 session。

灵感来自 [winc-quick-agent](https://github.com/dongge2003/winc-quick-agent) 的一键启动，但这里启动的是 hc 后台 session，而不是绑在 Winc 窗口上的普通终端进程；session 名要按文件夹名动态生成并清洗，声明式插件做不到，所以这是代码插件。

## 用法

- 状态栏按钮「快速打开 hc」，或快捷键 `Ctrl+Alt+H`（macOS `⌥⌘H`），或项目名 / 文件夹 / 编辑器右键菜单。
- 当前文件夹取项目根目录；从文件夹右键菜单触发时用那个文件夹；没有打开项目时用当前文件所在目录。
- 实际执行的等价命令：

  ```bash
  hc run --bg --no-parent --no-notify --name <名字> --cwd <当前文件夹>
  hc attach <名字>   # 在新开的 Winc 终端标签里
  ```

- 分离按 `Ctrl+\`，session 继续后台运行；再点一次按钮就重新进入同一个 session。

## Session 名怎么定

名字用当前文件夹的名字，自动编辑成 `hc run --name` 接受的形式（1–32 个字符，只允许 `a-z 0-9 - _`）：

- 转小写，去掉重音符号；空格、点、`+`、中文等不合法字符的连续段替换成一个 `-`；首尾的 `-`、`_` 去掉；超过 32 个字符截断。
  - `ClipPlus` → `clipplus`
  - `my project.v2` → `my-project-v2`
  - `C++ 笔记` → `c`
- 名字里一个可用字符都没有时（如纯中文文件夹名 `项目`），用 `hc-<路径哈希>`，同一文件夹每次得到同一个名字。
- 名字长得像终端编号时（如文件夹叫 `t14`）加 `-term` 后缀，避免 `hc attach` 把它当编号。

已有 session 时的处理：

- 同名、同一文件夹、还在运行：直接进入，不新建（设置里可以关掉，关掉后每次新建，名字加 `-2`、`-3` 后缀）。
- 同名、同一文件夹、已经结束：删掉旧记录后重建。
- 同名但属于别的文件夹（如两个都叫 `app` 的项目）：不碰它，依次试 `app-2`、`app-3`……

## 设置

在「设置 → 插件 → 快速打开 hc」里调整：

- **新建 session 里启动**：默认 shell（默认）/ pi / Claude Code / Codex。选 shell 就是只开 shell，进去再自己跑程序；选 Agent 则新建时直接在 session 里启动它。重新进入已有 session 时不重新启动。
- **已有 session 时直接进入**：默认开启。

快捷键可以在「设置 → 快捷键」里改。

## 要求

- Winc 0.4.0 或更高（代码插件与 `winc/run`、`winc/openTerminal` 接口），终端模块要开启。
- Node.js 在 `PATH` 上（插件主进程是 `main.js`）。
- herdr-core 已安装，`hc` 在 `PATH` 上，且本机 core 能正常启动（普通终端里 `hc ls` 能跑）。
- 首次启用时批准权限：运行 `node main.js`、运行 `hc`、工作区文件读取。文件读取只用于没有打开项目时取当前文件所在目录；插件不写入任何文件。远程（SSH）工作区暂不支持，会直接提示。

## 安装

- **插件市场**：「设置 → 插件 → 浏览」，搜「快速打开 hc」安装（社区代码插件需 Winc 高于 0.4.0）。
- **Git**：「设置 → 插件 → 添加插件」，填仓库地址 `https://github.com/issakk/winc-quick-hc` 并选 `plugins/quick-hc` 目录，之后可在已安装页更新。
- **ZIP**：「设置 → 插件 → 添加插件 → 选择 ZIP 压缩包」，选发布包 ZIP，启用时批准上面的权限。
- **开发目录**：解压后在「设置 → 插件 → 添加插件 → 加载开发插件」里选本目录，改完代码实时生效。

## 故障排查

**报「找不到程序 hc.exe」，但 Git Bash 里 hc 能跑**：Winc 继承的是它启动时的 PATH，如果 Winc 是在安装 herdr-core 之前启动的，它看不到安装器新加进用户 PATH 的 `%LOCALAPPDATA%\Programs\herdr-core`。完全退出 Winc 再重新打开即可。还不行就新开 PowerShell 跑 `where.exe hc`：找不到但 `%LOCALAPPDATA%\Programs\herdr-core\hc.exe` 存在，说明用户 PATH 里缺了该目录，补上后重开 Winc；文件也不存在则重跑 herdr-core 安装器。插件没法写 hc 的全路径绕过 PATH，Winc 的程序权限只允许按名字在 PATH 里查找。

## 数据说明

插件只在你触发时读取当前工作区/文件夹路径，并通过 Winc 运行 `hc get / run / rm / attach`。不保存任何数据，不联网，不向任何服务发送数据。主程序源码就是本目录的 `main.js`，分平台预编译包由仓库的 GitHub Actions 从该源码确定性打包。
