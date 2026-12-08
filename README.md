# OpenCode Prompt Optimizer Pill

在 OpenCode Desktop 的输入框上方增加三个药丸按钮，用 [Prompt Optimizer](https://github.com/linshenkx/prompt-optimizer) 优化当前草稿：

- **提示词优化**：按当前模式优化输入框草稿，结果写回输入框，不自动发送。
- **撤销**：按会话恢复优化前的文本，支持多步撤销。
- **功能选择**：切换简洁/平衡/详细模式，优化并发送，自定义要求，预览开关，历史记录与历史操作，中英文界面。

> 这是社区插件，依赖 OpenCode 实验性的 GUI 插件 API。Windows 已实测；macOS 需要按 [迁移报告](docs/macos-migration.md) 验证路径、Node 和 GUI API。

## 功能

| 功能 | 说明 |
|---|---|
| 优化草稿 | 读取当前 composer，调用 Prompt Optimizer，结果替换草稿 |
| 三种模式 | `concise` 压缩冗余、`balanced` 平衡、`detailed` 补全结构 |
| 差异预览 | 默认替换前显示行级 diff，可关闭 |
| 撤销 | 按会话隔离，最多 10 步/会话，持久化到 `state.json` |
| 历史 | 最近 30 条优化记录，可搜索、恢复、恢复原稿、复制、删除、导入导出 |
| 界面语言 | 中文 / English，保存到 `state.json`，默认中文 |
| 自定义要求 | 例如“保留技术术语，输出中文”，会拼入优化指令 |
| 优化并发送 | 优化后直接发送到当前会话 |
| 取消/超时 | 优化中可取消；200 秒硬超时；同时只允许一个任务 |
| 状态刷新 | 菜单“刷新状态”同步 Bridge 端设置/历史/撤销 |

## 架构

```text
OpenCode Desktop
  └─ gui-experimental.cjs
       ├─ ComposerPill × 3
       └─ fetch http://127.0.0.1:32123
  └─ index.js（OpenCode 服务端插件 + 本地 HTTP Bridge）
       ├─ state.json（设置/历史/撤销）
       └─ spawn Node lib/optimize.mjs
  └─ @prompt-optimizer/mcp-server
       └─ Prompt Optimizer Desktop → 模型
```

`opencode.json` 中的 `prompt-optimizer` MCP 条目是给 OpenCode Agent 用的，**不是药丸插件的运行时依赖**。药丸通过 `lib/optimize.mjs` 自行启动 MCP Server。

## 环境要求

| 依赖 | 要求 |
|---|---|
| OpenCode Desktop | 需要支持 `ComposerPill` / `ctx.dialogs` / `ctx.sessions` 的版本；Windows 2.4.5 已验证 |
| Node.js | `>=24 <27`（MCP Server 要求） |
| Prompt Optimizer Desktop | 2.18.x，已配置并启用至少一个模型 |
| `@prompt-optimizer/mcp-server` | 2.18.0 |
| 网络 | Prompt Optimizer 能访问模型服务商 |

## 安装

### 1. 安装 Prompt Optimizer Desktop

从 [linshenkx/prompt-optimizer releases](https://github.com/linshenkx/prompt-optimizer/releases) 安装桌面版，打开“设置 → 模型管理”，添加服务商 API Key，并启用至少一个模型。

### 2. 安装 MCP Server

macOS / Linux：

```bash
mkdir -p ~/.config/opencode/mcp/prompt-optimizer
npm install --prefix ~/.config/opencode/mcp/prompt-optimizer \
  @prompt-optimizer/mcp-server@2.18.0
```

Windows PowerShell：

```powershell
New-Item -ItemType Directory -Force "$env:USERPROFILE\.config\opencode\mcp\prompt-optimizer"
npm install --prefix "$env:USERPROFILE\.config\opencode\mcp\prompt-optimizer" @prompt-optimizer/mcp-server@2.18.0
```

### 3. 获取插件

```bash
git clone https://github.com/dapangzhou/opencode-prompt-optimizer-pill.git \
  ~/.config/opencode/prompt-optimizer-pill
```

Windows 可克隆到 `C:\Users\<you>\.config\opencode\prompt-optimizer-pill`。

### 4. 注册插件

编辑 `~/.config/opencode/opencode.json`，把插件目录加入 `plugins`。使用**绝对路径**：

```json
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    "/Users/<you>/.config/opencode/prompt-optimizer-pill"
  ]
}
```

Windows 示例：

```json
{
  "plugins": [
    "C:\\Users\\<you>\\.config\\opencode\\prompt-optimizer-pill"
  ]
}
```

如果还需要让 OpenCode Agent 直接调用 Prompt Optimizer 工具，可额外添加 MCP 条目（可选）：

```json
{
  "mcp": {
    "servers": {
      "prompt-optimizer": {
        "type": "local",
        "command": [
          "/opt/homebrew/bin/node",
          "/Users/<you>/.config/opencode/mcp/prompt-optimizer/node_modules/@prompt-optimizer/mcp-server/bin/prompt-optimizer-product-mcp.cjs"
        ],
        "enabled": true
      }
    }
  }
}
```

### 5. 重载并检查

保存 `opencode.json` 后 OpenCode 会自动热加载；必要时重启桌面窗口。然后：

```bash
curl -s http://127.0.0.1:32123/health
# {"ok":true,"version":3}
```

打开一个会话，输入框上方应出现三个药丸。

## 环境变量

插件自身读取以下变量；GUI 固定使用 `127.0.0.1:32123`。

| 变量 | 默认值 | 用途 |
|---|---|---|
| `PROMPT_OPTIMIZER_NODE` | 自动探测 | 指定 Node 可执行文件绝对路径 |
| `PROMPT_OPTIMIZER_OPTIMIZE` | `<插件目录>/lib/optimize.mjs` | 指定 `optimize.mjs` 路径 |
| `PROMPT_OPTIMIZER_PILL_HOME` | `<插件目录>` | `state.json` / `optimize.log` 的目录 |
| `PROMPT_OPTIMIZER_TIMEOUT_MS` | `200000` | Bridge 超时；脚本超时自动比它少 10 秒 |
| `PROMPT_OPTIMIZER_MCP_SERVER` | 自动探测 | 指定 MCP Server 入口 `.cjs` |
| `PROMPT_OPTIMIZER_MODEL` | 空 | 模型 `id` 或 `name`；为空取第一个启用模型 |
| `PROMPT_OPTIMIZER_MODE` | `user` | 设为 `system` 时使用 system 优化模式 |

`opencode.json` 里的 `mcp.servers.prompt-optimizer.environment` 只作用于 Agent 使用的 MCP Server，不会自动传给插件启动的 `optimize.mjs`。

## 使用

- 点击“提示词优化”：优化当前草稿；默认弹出差异预览，确认后替换。
- 点击“功能选择”：
  - 简洁/平衡/详细：只切换模式，不立即优化。
  - 优化并发送：优化后直接发送到当前会话。
  - 自定义要求…：输入额外要求；设置后可清除。
  - 替换前预览：开/关。
  - 刷新状态：重新读取 Bridge 状态。
  - 历史记录…：选择一条历史结果恢复。
  - 清空历史…：清空全部历史。
- 点击“撤销”：恢复当前会话上一次优化前的文本；若草稿被改过会先确认。

## 安全与隐私

- Bridge 只监听 `127.0.0.1:32123`，但**没有鉴权**，CORS 为 `*`。任何本机进程/网页都可能读取 `/state` 或触发优化。不要在共享机器上使用，也不要把端口暴露到局域网。
- `state.json` 保存完整原稿和优化结果；`optimize.log` 可能包含错误详情。建议：

  ```bash
  chmod 600 ~/.config/opencode/prompt-optimizer-pill/state.json
  chmod 600 ~/.config/opencode/prompt-optimizer-pill/optimize.log
  ```

- 不要把 `state.json`、`optimize.log`、API Key 提交到 Git。仓库的 `.gitignore` 已忽略这些文件。
- 模型请求由 Prompt Optimizer 发起，API Key 保存在 Prompt Optimizer 自己的 profile 中。

## 故障排查

| 现象 | 排查 |
|---|---|
| 药丸不显示 | 确认插件路径正确、OpenCode 版本支持 `ComposerPill`；查看 OpenCode 日志 |
| `curl /health` 失败 | 检查端口占用：`lsof -nP -iTCP:32123`（macOS）或 `netstat -ano | findstr 32123`（Windows） |
| `MCP server not found` | 设置 `PROMPT_OPTIMIZER_MCP_SERVER`，或重新执行第 2 步 |
| `No enabled model` | 在 Prompt Optimizer 设置中启用模型 |
| `spawn ... ENOENT` | 设置 `PROMPT_OPTIMIZER_NODE` 为 Node 绝对路径 |
| 优化超时 | 检查模型服务商；可提高 `PROMPT_OPTIMIZER_TIMEOUT_MS` |
| 撤销恢复旧内容 | `undo` 按 `sessionID` 隔离；迁移时清空 `state.json` 的 `undo` |

日志位置：插件目录下的 `optimize.log`；OpenCode 自身日志在 `~/.local/share/opencode/log/` 或桌面端日志目录。

## macOS 迁移

完整的 macOS 适配分析、参数表、风险清单见 [docs/macos-migration.md](docs/macos-migration.md)。重点：

1. 路径改为 `~/.config/opencode/...`。
2. Node 使用 `/opt/homebrew/bin/node`（Apple Silicon）或 `/usr/local/bin/node`（Intel）。
3. POSIX 进程组终止已实现；取消后建议用 `ps` 检查是否有残留 MCP 进程。
4. 先验证 macOS OpenCode 的 `@opencode/plugin/gui` API 是否兼容。
5. 不要迁移 Windows PowerShell 热键。

## 开发

```bash
node --check index.js
node --check gui-experimental.cjs
node --check lib/optimize.mjs
```

`gui-experimental.cjs` 必须保持 CommonJS；GUI 中文使用 `\u` 转义，避免编码问题。

## 许可

插件代码采用 [MIT](LICENSE)。

第三方依赖：

- [Prompt Optimizer](https://github.com/linshenkx/prompt-optimizer) 及其 `@prompt-optimizer/mcp-server` 为 **AGPL-3.0-only**，本仓库不包含其源代码，需单独安装。分发或提供网络服务前请自行评估 AGPL 义务。
- OpenCode 的插件 API 由 OpenCode 提供，遵循其自身许可。

详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
