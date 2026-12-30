# winc-quick-hc

Winc 代码插件「快速打开 hc」：一键为当前文件夹创建 herdr-core（`hc`）后台 session 并 attach 进入，session 名自动用文件夹名清洗生成。

插件本体在 [`plugins/quick-hc/`](plugins/quick-hc/)，用法、设置与故障排查见那里的 [README](plugins/quick-hc/README.md)。

## 开发

```sh
node tests/mock-host.js            # 模拟宿主测试
python3 scripts/package.py --verify  # 校验 main.binaries 摘要
```

发布：推送 `v<版本>` 标签（或手动运行 Release workflow 并填标签），GitHub Actions 会测试、打包六个平台的预编译包（内容同为 `main.js`，确定性打包）并创建 GitHub Release。`plugin.json` 里的 `main.binaries` 摘要由 `python3 scripts/package.py --update-manifest` 生成，与 Actions 产物逐字节一致。
