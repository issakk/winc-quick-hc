# Changelog

## 0.1.2

- 图标改成 `hc` 字母款（小写粗体字母），替换 0.1.1 的终端窗口 + 闪电款。

## 0.1.1

- 「找不到程序 hc.exe」时给出明确排查提示：完全退出并重开 Winc（它继承启动时的 PATH），并用 `where.exe hc` 核对用户 PATH。README 增加对应故障排查一节。
- 按钮和插件图标换成自定义 SVG（终端窗口 + 闪电），和 Winc 内置终端图标区分开。

## 0.1.0

- 状态栏按钮、`Ctrl+Alt+H`（macOS `⌥⌘H`）和项目 / 文件夹 / 编辑器右键菜单，一键为当前文件夹创建 hc 后台 session 并 attach 进入。
- Session 名用文件夹名，自动清洗成 `hc run --name` 接受的形式（小写、非法字符段换成 `-`、截断到 32；纯中文名用 `hc-<路径哈希>`；形似终端编号的名字加 `-term`）。
- 同名同文件夹的活 session 直接进入，已结束的重建，同名不同文件夹的依次加 `-2`、`-3` 后缀。
- 设置：新建 session 里启动默认 shell / pi / Claude Code / Codex；是否复用已有 session。
