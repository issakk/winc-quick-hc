# Changelog

## 0.2.3

- 中文报错里的阶段名改成中文说法（运行 hc / 打开终端 / 读取当前文档），不再显示 `runHc时被拒绝` 这类内部名称（感谢 Winc Registry 维护者 Niox1337 的提醒）。

## 0.2.2

- 提示文案（通知与报错排查提示）按 Winc 界面语言切换中英文（读 `winc/initialize` 的 `locale`），英文界面不再显示中文。

## 0.2.1

- attach 标签页退出后调用 `winc/releaseTerminal` 释放终端：Winc 每个插件进程最多保留 32 个终端、已结束的也计入，不释放的话开满 32 个标签后按钮会失效（感谢 Winc Registry 维护者 Niox1337 的提醒）。

## 0.2.0

- 按 Winc Registry 发布规范重组仓库：插件移到 `plugins/quick-hc/`，主程序改为分平台预编译包（`main.binaries`，六个平台内容同为 `main.js`，由 GitHub Actions 确定性打包并发布到 GitHub Release），Winc 从市场安装时下载并校验摘要后解压到 `.winc-bin/` 运行。
- 分类改为 `tools`。

## 0.1.3

- 修复右键菜单图标报错：菜单图标只能用 Winc 内置图标，改回 `winc:terminal`（状态栏按钮仍是自定义 `hc` 字母 SVG）。
- `hc` 字母图标重绘：笔画调细、比例对齐基线与 x 高度，平头笔画更利落。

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
