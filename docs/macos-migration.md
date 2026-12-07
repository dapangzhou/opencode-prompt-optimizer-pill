# OpenCode 提示词优化插件（`prompt-optimizer-pill`）功能、结构与 macOS 移植分析

> **分析对象**：`C:\Users\<user>\.config\opencode\prompt-optimizer-pill`  
> **原环境**：Windows + OpenCode Desktop 2.4.5 + Node.js 24.19.0 + Prompt Optimizer Desktop 2.18.1 + `@prompt-optimizer/mcp-server` 2.18.0  
> **说明**：本报告分析的是 OpenCode 的“药丸插件”，不是 Prompt Optimizer 官方桌面应用本身；后者是本插件的下游模型服务。macOS 专属信息无法从现有 Windows 环境直接验证的，均标注“待确认”。

## 结论摘要

- 核心插件由三部分组成：GUI 三药丸、服务端 HTTP Bridge、`optimize.mjs` MCP 客户端。
- GUI 不直接调用 Prompt Optimizer，而是通过 `127.0.0.1:32123` 调用 Bridge。
- `opencode.json` 中的 `prompt-optimizer` MCP 条目是给 Agent 用的，**不是药丸插件的运行时依赖**。
- 移植到 macOS 的主要工作量：路径常量、Node 运行时、进程树终止、可选热键。
- 最大不确定项：macOS 版 OpenCode Desktop 的 `@opencode/plugin/gui` 实验性 API 是否与 2.4.5 一致。
- 不建议直接迁移 PowerShell 热键；优先保留三药丸。

---

## 1. 核心功能

### 1.1 架构总览

```text
OpenCode Desktop 窗口
  └─ gui-experimental.cjs
       ├─ ComposerPill × 3（提示词优化 / 撤销 / 功能选择）
       ├─ Solid signals：busy/history/extra/quality/undoStack/preview
       └─ dialogs / toast / composer.setText / session.prompt
              │ HTTP JSON，127.0.0.1:32123
  └─ index.js（OpenCode 服务端插件 + 本地 Bridge）
       ├─ /optimize、/settings、/undo/*、/history/*、/state、/health
       ├─ 单飞锁、200 秒超时、取消、进程树终止
       └─ state.json（设置、历史、撤销栈）
              │ spawn Node
  └─ optimize.mjs（MCP stdio 客户端）
       └─ @prompt-optimizer/mcp-server 2.18.0
              │ 读取 Prompt Optimizer 桌面 profile / SQLite
  └─ Prompt Optimizer Desktop → 模型服务商
```

关键结构点：

- 同一个包有两个入口：`index.js` 是服务端 ESM 插件，`gui-experimental.cjs` 是 GUI CommonJS 插件；`package.json` 的 `exports` 分别导出。
- GUI **不直接调用** OpenCode 的 MCP 配置，也不直接调用 Prompt Optimizer；它只调用本地 HTTP Bridge。
- `opencode.json` 里的 `prompt-optimizer` MCP 条目是给 OpenCode Agent 调用的，**不是药丸插件的运行时依赖**。药丸通过 `optimize.mjs` 自行启动 MCP Server。
- 药丸插件与 `prompt-optimizer-hotkey` 目录存在耦合：`index.js` 硬编码引用 `prompt-optimizer-hotkey\optimize.mjs`，因此不能只复制 `prompt-optimizer-pill` 一个目录。

### 1.2 功能模块

| 模块 | 作用 | 触发方式 | 在整体流程中的位置 |
|---|---|---|---|
| 三药丸 UI | 在 composer 上方显示“提示词优化 / 撤销 / 功能选择”三个按钮 | 插件加载后常驻显示 | 前端展示层；所有用户操作的入口 |
| 提示词优化 | 读取当前草稿，调用优化服务，替换草稿或发送 | 点击“提示词优化”药丸 | 主流程：读取 → 优化 → 预览/替换 |
| 功能选择菜单 | 切换简洁/平衡/详细模式，执行优化并发送、自定义要求、预览开关、刷新状态、历史记录、清空历史 | 点击“功能选择”药丸展开菜单 | 配置与扩展操作层 |
| 质量模式 | 通过前缀指令控制优化力度 | 菜单选择 `简洁/平衡/详细` | 在 `/optimize` 请求前决定 `quality` |
| 自定义要求 | 追加用户专属优化要求 | 菜单“自定义要求…”对话框；非空时可“清除自定义要求” | 与 `quality` 一起拼入优化前缀 |
| 优化并发送 | 优化后直接以当前会话发送，而不是替换草稿 | 菜单“优化并发送” | 主流程的发送分支 |
| 差异预览 | 展示原稿与优化结果的行级差异，确认后替换 | 优化完成后，`preview=true` 时弹确认框 | 结果返回后、写入草稿前 |
| 撤销 | 按会话恢复上一次优化前文本，支持多步 | 点击“撤销”药丸 | 结果写入后；数据来自 Bridge 的 undo 栈 |
| 历史记录 | 查看最近优化结果并恢复 | 菜单“历史记录…” | 结果持久化后的回看/恢复 |
| 取消/超时/单飞 | 优化中可取消；200 秒超时；同时只允许一个任务 | busy 时点击“取消优化”；服务端自动控制 | 优化请求生命周期 |
| 状态同步 | 启动时读取状态；菜单可手动刷新 | 初始化自动执行；菜单“刷新状态” | 配置/历史/撤销状态的一致性维护 |
| 错误与日志 | Toast、HTTP 状态码、`optimize.log` | 自动 | 全流程可观测性 |
| 可选 Windows 热键 | `Ctrl+Alt+O` 读取 composer、优化、写回 | 全局快捷键或快捷方式 | 独立于药丸的旧入口；macOS 不可直接复用 |

### 1.3 主流程

1. 用户在 OpenCode composer 中输入草稿。
2. 点击“提示词优化”，或从“功能选择”中点击“优化并发送”。
3. GUI 读取 `ctx.screen.current()?.composer.text()`，清理零宽字符并 `trim`，记录当前 `sessionID`。
4. GUI 向 `POST http://127.0.0.1:32123/optimize` 发送 `{ text, quality, extra, sessionID }`。
5. Bridge 检查单飞锁，将质量说明和自定义要求拼成前缀，写入临时输入文件，`spawn` Node 执行 `optimize.mjs`。
6. `optimize.mjs` 启动 Prompt Optimizer MCP Server，执行：
   - `po_sources_open({ access: "write" })`
   - `po_query` 查询 `models.getEnabledModels`
   - `po_runs_start` 启动 `kind: "optimize"` 运行
   - 轮询 `po_runs_get`，直到 `succeeded/failed/cancelled/interrupted`
7. 结果写入临时输出文件；Bridge 读取结果，写入 `state.json` 的 `history`，返回 `{ optimized, original, quality, extra, at }`。
8. GUI 若 `preview=true`，用行级 LCS 差异弹确认框；确认后把当前草稿压入 undo 栈，并 `composer.setText(optimized)`。
9. 若选择“优化并发送”，则调用 `session.server.client.session.prompt({ sessionID, text: optimized })`，随后压入 undo，并在草稿仍等于原稿时清空 composer。
10. 用户可点击“撤销”按会话逐步回退；历史记录可恢复旧结果；设置/历史/撤销均持久化在 `state.json`。

---

## 2. 输入输出参数

### 2.1 HTTP Bridge 输入参数

所有请求均为 JSON；`Content-Type: application/json`。服务端监听 `127.0.0.1:32123`，请求体上限 `2,000,000` 字节。

| 接口 | 参数 | 类型 | 必填 | 默认值 | 取值范围 / 约束 | 业务含义 |
|---|---|---|---|---|---|---|
| `POST /optimize` | `text` | string | 是 | 无 | 去除 `U+200B–U+200D`、`U+FEFF` 并 `trim` 后必须非空 | 待优化的草稿正文 |
| `POST /optimize` | `quality` | enum | 否 | `balanced` | `concise` / `balanced` / `detailed`；非法值回退 `balanced` | 优化力度：简洁、平衡、详细 |
| `POST /optimize` | `extra` | string | 否 | `""` | `trim` 后拼入优化前缀；受 2MB 请求体限制 | 自定义优化要求 |
| `POST /optimize` | `sessionID` | string | 否 | `""` | OpenCode 会话 ID；用于 undo 隔离 | 标识当前会话，防止跨会话撤销 |
| `POST /settings` | `extra` | string | 否 | 不修改原值 | `trim`；空字符串表示清除 | 持久化自定义要求 |
| `POST /settings` | `quality` | enum | 否 | 不修改原值 | `concise` / `balanced` / `detailed` | 持久化默认优化模式 |
| `POST /settings` | `preview` | boolean | 否 | 不修改原值 | `true` / `false` | 是否在替换前弹出差异预览 |
| `POST /undo/push` | `original` | string | 是 | 无 | 允许空字符串，表示撤销到空草稿 | 优化前文本；撤销目标 |
| `POST /undo/push` | `optimized` | string | 是 | 无 | 必须非空 | 优化后文本；用于校验当前草稿 |
| `POST /undo/push` | `sessionID` | string | 否 | `""` | 会话 ID | undo 归属会话 |
| `POST /undo/push` | `at` | number | 否 | 服务端忽略 | 客户端可传，但服务端使用 `Date.now()` | 时间戳；实际由服务端生成 |
| `POST /undo/pop` | `sessionID` | string | 否 | `""` | 会话 ID；按该会话 LIFO 弹出 | 指定要撤销的会话 |
| `POST /undo/clear` | `sessionID` | string | 否 | `""` | 为空时清空全部 undo；非空只清该会话 | 清理撤销栈 |
| `POST /optimize/cancel` | 无 | — | — | — | 仅取消当前活动任务 | 取消正在执行的优化 |
| `POST /history/clear` | 无 | — | — | — | 清空全部历史 | 清空历史记录 |
| `GET /state` | 无 | — | — | — | — | 读取设置、历史、撤销栈 |
| `GET /health` | 无 | — | — | — | — | 健康检查与 Bridge 版本 |

注意：

- `/settings` 是部分更新，未提供的字段保持原值。
- `/optimize` 的 `quality` 非法时不会报错，而是静默回退到 `balanced`。
- 空输入返回 `400`；非法 JSON 返回 `400`；请求体过大返回 `413`；已有任务返回 `409`；取消返回 `499`；超时返回 `504`。
- `sessionID` 为空时，所有空会话的记录会共享同一个 undo 作用域。

### 2.2 `optimize.mjs` CLI 输入参数

Bridge 实际只传 `--in`、`--out`、`--log`，其余参数使用默认值。

| 参数 | 类型 | 必填 | 默认值 | 约束 | 业务含义 |
|---|---|---|---|---|---|
| `--in` | string/path | 是 | 无 | 必须是可读文件 | 输入文件，内容为“质量前缀 + 用户草稿” |
| `--out` | string/path | 是 | 无 | 可写路径 | 优化结果输出文件 |
| `--log` | string/path | 否 | `last-error.log`（相对 `optimize.mjs`） | 可写 | 运行日志 |
| `--server` | string/path | 否 | 当前硬编码为 Windows 下的 `@prompt-optimizer/mcp-server/bin/prompt-optimizer-product-mcp.cjs` | 文件必须存在 | MCP Server 入口 |
| `--model` | string | 否 | `PROMPT_OPTIMIZER_MODEL` 或第一个启用模型 | 匹配模型 `id` 或 `name` | 指定优化模型 |
| `--mode` | enum | 否 | 环境变量为 `system` 时用 `system`，否则 `user` | `user` / `system` | MCP 的 `optimizationMode` |
| `--timeout` | number | 否 | `180000` 毫秒 | 正整数 | `optimize.mjs` 整体轮询超时 |
| 环境变量 | `PROMPT_OPTIMIZER_MODEL` | 否 | `""` | 模型 id 或名称 | 指定模型 |
| 环境变量 | `PROMPT_OPTIMIZER_MODE` | 否 | `user` | `system` 时切换为 system | 指定优化模式 |

补充：

- `optimize.mjs` 使用 `process.execPath` 启动 MCP Server，因此它自身必须由 Node 执行；如果被 Bun/Electron 直接执行，`process.execPath` 可能不是 Node。
- 当前 `index.js` 不传 `--model`、`--mode`、`--timeout`，所以模型选择实际依赖环境变量或“第一个启用模型”。
- `--timeout=180000` 小于 Bridge 的 200 秒超时；长任务可能先被脚本判超时。

### 2.3 GUI 组件契约

三药丸通过 `ctx.add(ComposerPill, { id, order, show })` 注册；`show()` 由宿主响应式重算。

| 字段 | 类型 | 必填 | 默认值 | 约束 / 说明 |
|---|---|---|---|---|
| `id` | string | 是 | 无 | 唯一标识；当前为 `prompt-optimize` / `prompt-undo` / `prompt-features` |
| `order` | number | 否 | 宿主决定 | 当前为 100 / 101 / 102，数值越小越靠左 |
| `show(input)` | function | 是 | 无 | 返回视图对象；`input` 当前未使用 |
| `label` | string | 是 | 无 | 药丸可见文字 |
| `icon` | string | 否 | 无 | 当前使用 `"status"`；省略则纯文字 |
| `tone` | enum | 否 | 无 | 仅 `success` / `warning` / `danger` |
| `title` | string | 否 | `label` | 同时作为菜单标题和可访问名 |
| `rows` | array | 否 | 无 | 有 `rows` 时点击展开菜单；无 `rows` 时执行 `run` |
| `rows[].id` | string | 是 | 无 | 菜单项唯一标识 |
| `rows[].label` | string | 是 | 无 | 菜单项文字 |
| `rows[].detail` | string | 否 | 无 | 行尾灰色说明，如“当前”“推荐”“开/关” |
| `rows[].tone` | enum | 否 | 无 | 菜单项色调 |
| `rows[].run` | function | 否 | 无 | 点击菜单项执行 |

当前三个药丸的 `show()` 行为：

- **`prompt-optimize`**：非 busy 时点击执行 `runOptimize(quality(), false)`；busy 时变为“取消优化”，点击执行取消。
- **`prompt-undo`**：点击执行 `undo()`；标题显示当前会话可撤销步数。
- **`prompt-features`**：有 `rows`，点击展开 8–10 项菜单；busy 时无菜单。

### 2.4 输出参数

| 接口 / 层 | 输出字段 | 类型 | 说明 |
|---|---|---|---|
| `POST /optimize` 200 | `optimized` | string | 优化后的提示词 |
| 同上 | `original` | string | 清理后的原始草稿 |
| 同上 | `quality` | enum | 实际使用的质量模式 |
| 同上 | `extra` | string | 实际使用的自定义要求 |
| 同上 | `at` | number | 服务端写入历史的毫秒时间戳 |
| `GET /state` 200 | `extra` | string | 当前自定义要求 |
| 同上 | `quality` | enum | 当前模式 |
| 同上 | `preview` | boolean | 预览开关 |
| 同上 | `history` | array | 历史记录，最多 30 条 |
| 同上 | `undo` | array | 撤销栈，按会话最多 10 条、总计最多 50 条 |
| 同上 | `version` | number | Bridge 版本，当前 `3` |
| `POST /settings` 200 | 完整 state | object | `extra`、`quality`、`preview`、`history`、`undo` |
| `POST /undo/push` 200 | `undo` | array | 更新后的完整撤销栈 |
| `POST /undo/pop` 200 | `entry` | object/null | 弹出的条目；无匹配时为 `null` |
| 同上 | `undo` | array | 更新后的撤销栈 |
| `POST /undo/clear` 200 | `undo` | array | 清理后的撤销栈 |
| `POST /history/clear` 200 | 完整 state | object | `history` 已清空 |
| `POST /optimize/cancel` 200 | `cancelled` | boolean | 是否确实取消了活动任务 |
| `GET /health` 200 | `ok` | boolean | 服务是否可用 |
| 同上 | `version` | number | Bridge 版本 |
| 错误响应 | `error` | string | 错误描述；不包含堆栈 |
| `optimize.mjs` | 输出文件 | UTF-8 文本 | 优化结果；空结果会失败 |
| `optimize.mjs` | 退出码 | number | `0` 成功，`1` 失败 |
| `optimize.mjs` | `--log` 文件 | 文本 | 连接、模型、run、成功/失败记录 |
| MCP | `connectionId` | string | `po_sources_open` 返回 |
| MCP | `revision` | string | `po_query` 返回的 workspace revision |
| MCP | `runId` | string | `po_runs_start` 返回 |
| MCP | `status` | enum | `queued/running/succeeded/failed/cancelled/interrupted` 等 |
| MCP | `output` / `partial` | string | 最终或部分优化结果 |

HTTP 状态码：

| 状态码 | 含义 |
|---|---|
| `200` | 成功 |
| `204` | CORS 预检成功 |
| `400` | 空输入、非法 JSON、缺少必填字段 |
| `404` | 未知路由 |
| `409` | 已有优化任务进行中 |
| `413` | 请求体超过 2,000,000 字节 |
| `499` | 客户端取消（非标准状态码，插件自定义） |
| `500` | 内部错误、子进程失败、MCP 错误 |
| `504` | 超时 |

### 2.5 `state.json` 数据模型

| 字段 | 类型 | 默认值 | 约束 | 说明 |
|---|---|---|---|---|
| `extra` | string | `""` | `trim` | 自定义要求 |
| `quality` | enum | `balanced` | `concise/balanced/detailed` | 当前模式 |
| `preview` | boolean | `true` | `true/false` | 替换前是否预览 |
| `history` | array | `[]` | 最多 30 条 | 全局历史，不按会话过滤 |
| `undo` | array | `[]` | 每会话最多 10 条，总计最多 50 条 | 按会话隔离的撤销栈 |

`history[]` 条目：

| 字段 | 类型 | 说明 |
|---|---|---|
| `at` | number | 毫秒时间戳 |
| `quality` | enum | 使用的模式 |
| `extra` | string | 使用的自定义要求 |
| `original` | string | 原稿 |
| `optimized` | string | 优化结果 |
| `sessionID` | string/可选 | 服务端写入时包含；GUI 本地即时追加的记录可能省略 |

`undo[]` 条目：

| 字段 | 类型 | 说明 |
|---|---|---|
| `original` | string | 撤销目标；可为空字符串 |
| `optimized` | string | 优化后文本，用于判断当前草稿是否被改过 |
| `sessionID` | string | 所属会话；旧版本可能为空 |
| `at` | number | 毫秒时间戳 |

> 本次读取时 `state.json` 实际为 `quality=concise`、`preview=false`、`history=5`、`undo=6`。这是运行数据，不是代码默认值；迁移时建议以 `balanced + preview=true + 空历史` 重新开始。

---

## 3. 依赖项

### 3.1 运行时与桌面端

| 依赖 | 版本 / 要求 | 用途 | 移植备注 |
|---|---|---|---|
| Windows | Windows 10/11（当前环境） | 原运行平台 | macOS 版本要求待确认 |
| OpenCode Desktop | 2.4.5（当前 Windows 构建） | 宿主应用、插件加载、GUI API | macOS 构建版本待确认 |
| `@opencode/plugin` | 宿主提供 | 服务端插件 `Plugin.define` | 不在 `package.json` 中声明；由 OpenCode 提供 |
| `@opencode/plugin/gui` | 宿主提供，实验性 | `ComposerPill`、`ctx.dialogs`、`ctx.toast`、`ctx.screen`、`ctx.sessions` | macOS 版本兼容性待确认 |
| `solid-js` | 宿主共享模块 | GUI 响应式信号 | 当前通过 `require("solid-js")` 使用 |
| Node.js | 24.19.0（当前） | 执行 `optimize.mjs`、启动 MCP Server | MCP 要求 `>=24 <27`；macOS 需安装 Node 24–26 |

### 3.2 第三方应用与库

| 依赖 | 版本 / 许可 | 用途 | 移植备注 |
|---|---|---|---|
| Prompt Optimizer Desktop | 2.18.1，AGPL-3.0 | 提供模型配置、工作区、SQLite profile | macOS 安装包/架构待确认 |
| `@prompt-optimizer/mcp-server` | 2.18.0，`AGPL-3.0-only` | 通过 stdio 提供 `po_*` MCP 工具 | 要求 Node `>=24 <27`；需在 macOS 重新安装 |
| 模型服务商 | 当前为 Chrome AI / `deepseek-flash` | 实际执行提示词优化 | macOS 上可在 Prompt Optimizer 中改配其他模型 |
| Node 内置模块 | `http`、`child_process`、`fs`、`path`、`os`、`crypto`、`url` | Bridge、进程、文件、临时目录 | 跨平台可用 |
| MCP 协议 | `2025-06-18` | `initialize` 握手 | 由 `optimize.mjs` 固定 |

### 3.3 系统组件与网络

| 依赖 | 要求 | 用途 | 移植备注 |
|---|---|---|---|
| 本地 TCP 端口 | `127.0.0.1:32123` | GUI ↔ Bridge | 固定端口；macOS 需检查占用 |
| 临时目录 | 系统 `os.tmpdir()` | 存取 `po-pill-*.txt` 输入/输出 | macOS 为 `/var/folders/...`，路径 API 兼容 |
| 文件系统写权限 | 插件目录可写 | `state.json`、`optimize.log`、临时文件 | 建议 `chmod 600` |
| `taskkill` | Windows 命令 | 终止 `optimize.mjs` 进程树 | macOS 不存在，必须替换 |
| `windowsHide` | Node spawn 选项 | 隐藏子进程窗口 | macOS 上无实际作用，可保留/忽略 |
| 本地回环网络 | 可用 | GUI fetch Bridge | macOS 应用防火墙可能提示 |
| 模型服务商网络 | Prompt Optimizer 可访问 | 调用 LLM | 非插件直接发起 |

### 3.4 可选 Windows 热键依赖

| 依赖 | 用途 | 是否核心 |
|---|---|---|
| PowerShell 5.1 | 运行 `hotkey.ps1` | 否 |
| .NET `UIAutomationClient` / `UIAutomationTypes` | 读取/聚焦 composer | 否 |
| `user32.dll` 的 `SendInput`、`SetForegroundWindow`、`ShowWindow` | 绕过 IME 输入、激活窗口 | 否 |
| `System.Windows.Forms` / `Microsoft.VisualBasic` | 消息框、剪贴板、窗口激活 | 否 |
| `wscript.exe` + `launch.vbs` | 隐藏启动 PowerShell | 否 |
| Windows `.lnk` 热键 | `Ctrl+Alt+O` | 否 |

这些组件全部是 Windows 专属；macOS 移植时应优先保留三药丸，不建议直接迁移热键脚本。

---

## 4. 配置要求

### 4.1 配置文件与运行文件

| 文件 / 项 | 当前值 | 作用 | macOS 建议 |
|---|---|---|---|
| `~/.config/opencode/opencode.json` | 当前含 Windows 绝对路径 | 注册插件、可选 MCP | 改为 macOS 绝对路径 |
| `package.json` | `type: module`、`main: ./index.js`、`exports: ./gui-experimental` | 定义服务端/GUI 入口 | 保持不变 |
| `index.js` | 489 行，ESM | 服务端 Bridge | 修改路径常量 |
| `gui-experimental.cjs` | 700 行，CommonJS | 三药丸 UI | 基本不变 |
| `optimize.mjs` | 255 行 | MCP 客户端 | 修改 `serverBin` 默认路径 |
| `state.json` | 插件目录下 | 设置/历史/撤销持久化 | 重新生成或清理迁移 |
| `optimize.log` | 插件目录下 | 优化日志，1MB 轮转 | `chmod 600` |
| `hotkey.ps1` / `launch.vbs` | 插件同级 hotkey 目录 | Windows 可选热键 | 不迁移或改写为 Hammerspoon/Automator |
| Prompt Optimizer profile | 由桌面应用管理 | 模型凭据/工作区 | macOS 路径待确认 |

### 4.2 `opencode.json` 配置示例

macOS 上应保留原有插件和 MCP，仅替换路径。不要使用 `~`，OpenCode/Node 不保证展开。

```json
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    "/Users/<MAC_USER>/.config/opencode/prompt-optimizer-pill"
  ],
  "mcp": {
    "servers": {
      "prompt-optimizer": {
        "type": "local",
        "command": [
          "/opt/homebrew/bin/node",
          "/Users/<MAC_USER>/.config/opencode/mcp/prompt-optimizer/node_modules/@prompt-optimizer/mcp-server/bin/prompt-optimizer-product-mcp.cjs"
        ],
        "enabled": true
      }
    }
  }
}
```

说明：

- `plugins` 中的绝对路径指向包含 `package.json`、`index.js`、`gui-experimental.cjs` 的目录。
- `mcp.servers.prompt-optimizer` 不是药丸运行所必需；保留它可让 OpenCode Agent 也能直接调用 Prompt Optimizer 工具。
- 若使用 Intel Mac，Node 路径可能是 `/usr/local/bin/node`；Apple Silicon 通常为 `/opt/homebrew/bin/node`。
- 如果使用 `nvm`，应填入具体的 `.../versions/node/v24.x.x/bin/node`，不要依赖 GUI 继承 shell PATH。

### 4.3 环境变量

| 变量 | 读取方 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `PROMPT_OPTIMIZER_MODEL` | `optimize.mjs` | 否 | 空 | 模型 `id` 或 `name`；为空则取第一个启用模型 |
| `PROMPT_OPTIMIZER_MODE` | `optimize.mjs` | 否 | `user` | 值为 `system` 时使用 system 模式 |
| `HOME` | Node / OS | 是 | 用户目录 | 解析 `~/.config` 等路径 |
| `XDG_CONFIG_HOME` | OpenCode 可能读取 | 否 | `~/.config` | 若设置，配置根目录随之变化 |
| `PATH` | 启动环境 | 否 | 系统默认 | 若使用 `node` 相对命令则必须包含 Node |
| `PORT` | 当前未读取 | 否 | 固定 `32123` | 代码常量，暂不支持环境变量覆盖 |

注意：`index.js` 目前没有把 `--model`、`--mode` 传给 `optimize.mjs`，所以 `PROMPT_OPTIMIZER_MODEL` 需要在 OpenCode 进程环境中生效，或修改 `index.js` 的 `spawn` 参数/`env`。`opencode.json` 的 MCP `environment` 只作用于 MCP Server，不会自动作用于药丸插件启动的 `optimize.mjs`。

### 4.4 初始化步骤（macOS）

1. 安装 Node 24–26：
   ```bash
   brew install node@24
   node -v
   ```
   确认版本在 `>=24 <27`。
2. 安装并打开 Prompt Optimizer Desktop，进入“设置 → 模型管理”，添加模型服务商 API Key，启用至少一个模型。
3. 安装 MCP Server：
   ```bash
   mkdir -p ~/.config/opencode/mcp/prompt-optimizer
   npm install --prefix ~/.config/opencode/mcp/prompt-optimizer \
     @prompt-optimizer/mcp-server@2.18.0
   ```
4. 复制插件目录，并把 `optimize.mjs` 放到插件包内或保留原目录结构：
   ```bash
   mkdir -p ~/.config/opencode/prompt-optimizer-pill
   # 复制 package.json、index.js、gui-experimental.cjs
   # 复制 optimize.mjs 到同一目录，或保留 ~/.config/opencode/prompt-optimizer-hotkey/optimize.mjs
   ```
5. 修改 `index.js` 的 `NODE`、`OPTIMIZE`、`DIR` 常量。
6. 修改 `optimize.mjs` 的默认 `serverBin` 为 macOS 路径。
7. 编辑 `~/.config/opencode/opencode.json`，加入插件路径和可选 MCP 条目。
8. 重启或重载 OpenCode Desktop，检查：
   ```bash
   curl -s http://127.0.0.1:32123/health
   # 期望：{"ok":true,"version":3}
   ```
9. 打开会话，确认 composer 上方出现三个药丸；用短提示词测试预览、替换、撤销、取消。

### 4.5 权限要求

| 权限 / 设置 | 是否核心需要 | 说明 |
|---|---|---|
| 插件目录读写 | 是 | `state.json`、`optimize.log`、临时文件 |
| 本地端口监听 | 是 | Bridge 绑定 `127.0.0.1:32123` |
| 子进程执行 | 是 | `spawn` Node 运行 `optimize.mjs` |
| 网络访问 | 是 | Prompt Optimizer/MCP 访问模型服务商 |
| 完全磁盘访问 | 否 | 仅访问 `~/.config`，通常不需要 |
| 辅助功能（Accessibility） | 否 | 仅迁移热键时需要 |
| 自动化（Automation） | 否 | 仅 AppleScript/Hammerspoon 控制窗口时需要 |
| Gatekeeper 放行 | 视安装包 | Prompt Optimizer 若未签名/未公证需手动允许 |
| 管理员权限 | 否 | 用户目录安装即可 |

推荐权限：

```bash
chmod 700 ~/.config/opencode/prompt-optimizer-pill
chmod 600 ~/.config/opencode/prompt-optimizer-pill/state.json
chmod 600 ~/.config/opencode/prompt-optimizer-pill/optimize.log
```

### 4.6 推荐配置值

| 配置项 | 推荐值 | 理由 |
|---|---|---|
| `quality` | `balanced` | 兼顾结构与长度，适合日常编码提示词 |
| `preview` | `true` | 避免无确认覆盖草稿 |
| `extra` | `""` | 先保持默认，按需追加 |
| Bridge 端口 | `32123` 或可配置端口 | 当前固定；多实例/冲突时需改 |
| Node | 24.x LTS | 满足 MCP `>=24 <27` |
| MCP Server | 2.18.0 | 与当前客户端契约一致 |
| 模型 | 任一已启用模型 | 不依赖特定模型名；`modelKey` 动态 |
| 历史保留 | 30 条 | 当前实现上限 |
| 撤销保留 | 每会话 10 条 / 总 50 条 | 当前实现上限 |

---

## 5. 移植适配要点

### 5.1 替换 `index.js` 中的 Windows 绝对路径

**问题**：`index.js` 顶部硬编码了 `C:\Program Files\nodejs\node.exe`、`C:\Users\...\optimize.mjs`、`C:\Users\...\prompt-optimizer-pill`。  
**做法**：改为 `os.homedir()` + `path.join()`；服务端 ESM 可用 `fileURLToPath(import.meta.url)` 定位插件目录。建议新增 `PROMPT_OPTIMIZER_NODE` 环境变量覆盖 Node 路径。  
**验证**：启动后 `GET /health` 返回 200，且日志中 Bridge 能正常监听。

### 5.2 修改 `optimize.mjs` 的 `serverBin` 默认路径

**问题**：`optimize.mjs` 默认 `serverBin` 是 Windows 下的绝对路径。  
**做法**：改为 `path.join(os.homedir(), ".config/opencode/mcp/prompt-optimizer/node_modules/@prompt-optimizer/mcp-server/bin/prompt-optimizer-product-mcp.cjs")`，或通过 `--server` / `PROMPT_OPTIMIZER_MCP` 显式传入。  
**验证**：直接运行 `node optimize.mjs --in ... --out ...`，确认能连接 MCP 并输出结果。

### 5.3 解决 `prompt-optimizer-hotkey` 目录耦合

**问题**：`index.js` 引用的是兄弟目录 `prompt-optimizer-hotkey\optimize.mjs`，只复制 `prompt-optimizer-pill` 会启动失败。  
**做法**：把 `optimize.mjs` 移入 `prompt-optimizer-pill/lib/optimize.mjs`，更新 `OPTIMIZE` 常量；或迁移时同时复制两个目录。推荐前者，减少对 Windows 热键目录的依赖。  
**验证**：删除/重命名 hotkey 目录后，药丸仍能优化。

### 5.4 重新安装 macOS Node 运行时

**问题**：当前 `NODE` 指向 Windows 的 Node；macOS 上不存在该路径。  
**做法**：安装 Node 24–26；Apple Silicon 用 `/opt/homebrew/bin/node`，Intel 用 `/usr/local/bin/node`；若用 nvm，使用具体版本绝对路径。不要依赖 GUI 的 PATH。  
**验证**：`/opt/homebrew/bin/node -v` 输出 24.x/25.x/26.x；`file $(which node)` 显示 arm64（Apple Silicon）。

### 5.5 替换 `taskkill` 进程树终止逻辑

**问题**：`killTree()` 在 Windows 使用 `taskkill /T /F`，macOS 上只回退到 `child.kill("SIGKILL")`；`optimize.mjs` 还会启动 MCP Server 子进程，可能导致孙进程残留。  
**做法**：POSIX 下以 `detached: true` 启动 `optimize.mjs`，取消/超时时执行 `process.kill(-child.pid, "SIGKILL")` 终止整个进程组；或先 `pkill -P <pid>` 再杀父进程。  
**验证**：执行取消/超时后，用 `ps -ax | grep prompt-optimizer-product-mcp` 确认没有残留 MCP 进程。

### 5.6 处理 `windowsHide` 等 Windows 专属 spawn 选项

**问题**：`spawn(..., { windowsHide: true })` 在 macOS 上无实际作用，但保留通常无害。  
**做法**：保留或按平台条件添加；不要依赖它隐藏窗口。若未来添加 `shell: true`，注意 macOS shell 与 Windows 的差异。  
**验证**：macOS 上不会因未知选项报错；子进程正常启动。

### 5.7 不要直接迁移 PowerShell 热键

**问题**：`hotkey.ps1`、`launch.vbs`、`.lnk`、`UIAutomation`、`SendInput`、`user32.dll`、`Set-Clipboard` 都是 Windows 专属。  
**做法**：优先保留三药丸；若确实需要全局热键，使用 Hammerspoon、skhd、Automator Quick Action、Shortcuts 或 AppleScript。Hammerspoon 可通过 `hs.task` 调用 `node optimize.mjs`，但读写 composer 需要 Accessibility API 或剪贴板模拟。  
**验证**：macOS 上授权“辅助功能”后，热键能触发；若无法稳定读写 composer，建议放弃热键，仅保留药丸。

### 5.8 验证 macOS 版 OpenCode GUI API

**问题**：插件依赖 `ComposerPill`、`ctx.dialogs`、`ctx.toast`、`ctx.screen.current()`、`ctx.sessions.current()`、`session.server.client.session.prompt`，这些属于实验性 GUI API。  
**做法**：在目标 macOS OpenCode Desktop 版本上先做一个最小 `ComposerPill` 插件，确认 `show()`、菜单 `rows`、`run`、`ctx.dialogs.confirm` 均可用；若 API 不同，调整 GUI bundle 或降级为命令/外部入口。  
**验证**：三个药丸能显示、点击能触发；`setText` 和 `session.prompt` 均生效。

### 5.9 适配 macOS 的 UI 布局与字体宽度

**问题**：三个药丸是相邻 `ComposerPill`，没有分组容器；macOS 字体/缩放可能导致宽度变化或截断。  
**做法**：保留 `order` 100/101/102；必要时缩短可见文字（“优化”“撤销”“功能”），把完整说明放入 `title`；在窄窗口下测试是否挤压 quota 药丸。  
**验证**：1296px 及更窄窗口下三个按钮仍可点击，不遮挡输入框。

### 5.10 适配 Prompt Optimizer 的 macOS profile 与模型发现

**问题**：`optimize.mjs` 调用 `po_sources_open({ access: "write" })` 不传 `sourceId`，依赖 MCP Server 自动发现桌面 profile；macOS 的 profile 路径可能不同于 Windows。  
**做法**：先在 macOS 上运行 MCP 的 `po_sources_list`，确认默认桌面源可用；若不可用，给 `optimize.mjs` 增加 `--desktop-profile` 或环境变量支持，并把参数传给 MCP Server。  
**验证**：`po_query models.getEnabledModels` 返回非空；至少一个模型可用。

### 5.11 处理固定端口与本地安全问题

**问题**：Bridge 固定监听 `32123`，且 CORS 为 `*`、无鉴权；任何本地进程/网页都可能读取历史或触发优化。  
**做法**：把端口改为可配置（`PORT` 环境变量）；增加随机 token 校验（GUI 与 Bridge 共享），或限制 `Origin`；仅绑定 `127.0.0.1`。  
**验证**：无 token 的请求返回 401；GUI 带 token 正常工作；`lsof -nP -iTCP:32123` 只显示本机监听。

### 5.12 迁移或清理 `state.json`

**问题**：当前 `state.json` 含 Windows 会话 ID、测试历史、旧 undo；macOS 会话 ID 不同，旧 undo 不会出现在当前会话。  
**做法**：推荐只迁移 `extra`/`quality`/`preview`，清空 `history`/`undo`；若要保留历史，至少清理旧 `undo`。不要直接复制整个文件到生产环境。  
**验证**：`/state` 的 `history`/`undo` 符合预期；撤销按钮不显示旧 Windows 记录。

### 5.13 处理 macOS Gatekeeper、防火墙与权限

**问题**：Prompt Optimizer 安装包可能未签名/未公证；本地监听可能触发防火墙提示；热键需要辅助功能权限。  
**做法**：从官方 release 安装并校验；必要时在“系统设置 → 隐私与安全性”允许；不要无差别执行 `xattr -d com.apple.quarantine`，仅在确认来源可信时使用。  
**验证**：应用能启动；`curl 127.0.0.1:32123/health` 成功；系统未拦截 Node/OpenCode。

### 5.14 处理文本编码、IME 与附件

**问题**：GUI 使用 `setText` 写入 Unicode；Windows 测试中 UIA 注入曾受中文 IME 影响，但正常键盘输入/`setText` 无问题。优化并发送只发送 `text`，不携带附件；`@mentions` 是否保留取决于模型输出。  
**做法**：macOS 上测试中文草稿、换行、列表、`@文件` 提及；如需保留附件，改为“替换草稿”而不是“发送”，或扩展发送逻辑。  
**验证**：中文优化结果写入 composer 后无乱码；附件/提及行为符合预期。

### 5.15 对齐超时与错误映射

**问题**：Bridge 超时为 200 秒，`optimize.mjs` 默认整体超时为 180 秒；长任务可能先被脚本判失败。  
**做法**：把 `optimize.mjs --timeout` 调到 190–200 秒，或在 `index.js` 中显式传参；保持 GUI/Bridge/脚本三层超时递增。  
**验证**：模拟慢模型时，错误信息为“超时”，而不是模糊的 MCP 退出错误。

---

## 6. 移植限制与风险

### 6.1 实验性 GUI API 版本锁定

`ComposerPill`、`ctx.dialogs`、`ctx.sessions` 属于 OpenCode 实验性 GUI API，和 Desktop 版本强耦合。macOS 版 OpenCode 若不是 2.4.5，可能出现 API 缺失、字段变化或渲染差异。  
**规避**：先锁定并验证目标 macOS OpenCode 版本；做一个最小药丸测试；保留“命令/外部脚本”降级路径。

### 6.2 硬编码路径导致启动失败

`index.js` 的 `NODE`、`OPTIMIZE`、`DIR` 和 `optimize.mjs` 的 `serverBin` 都是 Windows 路径。未修改时，Bridge 可能在 `spawn` 阶段直接 `ENOENT`，或 MCP Server 找不到。  
**规避**：按 5.1–5.3 全部改为 `path.join(os.homedir(), ...)`，并做启动自检。

### 6.3 Node 版本或架构不匹配

MCP Server 要求 Node `>=24 <27`；Node 27 可能拒绝启动。Apple Silicon 上使用 x64 Node（Rosetta）可能带来性能/原生模块问题。  
**规避**：固定 Node 24.x 或 25/26；Apple Silicon 使用 arm64 Node；用绝对路径启动。

### 6.4 macOS 进程树终止不完整

当前 POSIX 分支只 `SIGKILL` `optimize.mjs`，其 MCP Server 子进程可能残留。取消/超时后可能继续占用模型连接或工作区。  
**规避**：使用进程组终止（`detached: true` + `process.kill(-pid)`）或 `pkill -P`；在取消测试后检查 `ps`。

### 6.5 固定端口与无鉴权

`32123` 固定端口可能被其他软件占用；CORS `*` + 无 token 使本地网页/进程可以读取历史或触发优化。  
**规避**：端口可配置；增加 token/Origin 校验；必要时改用 Unix socket；至少保持 `127.0.0.1` 绑定。

### 6.6 Prompt Optimizer profile 发现失败

`po_sources_open` 省略 `sourceId`，依赖自动发现。macOS 的桌面 profile 路径/权限可能与 Windows 不同，可能返回空源或无模型。  
**规避**：先用 `po_sources_list` 确认；必要时传 `--desktop-profile`；在 Prompt Optimizer 中重新启用模型。

### 6.7 Windows 热键不可直接移植

`hotkey.ps1`/`launch.vbs`/`.lnk` 依赖 UIAutomation、Win32 `SendInput`、PowerShell 和 Windows 快捷方式；macOS 没有对应实现。  
**规避**：不迁移热键，保留药丸；或用 Hammerspoon/Automator/Shortcuts 重写，并接受辅助功能权限与 IME 差异。

### 6.8 历史与状态包含敏感提示词

`state.json` 保存完整 `original`/`optimized`，`optimize.log` 可能包含错误详情；这些可能包含代码、业务信息或密钥片段。  
**规避**：`chmod 600`；不要提交到 Git；迁移时清理；考虑加密或缩短保留期。

### 6.9 `writeState` 非原子写入

`fs.writeFileSync` 直接覆盖 `state.json`，进程崩溃/断电可能留下损坏 JSON。  
**规避**：改为“写临时文件 + `fs.renameSync` 原子替换”；启动时对损坏 JSON 做备份恢复。

### 6.10 历史在预览确认前写入

Bridge 在返回结果时已写入 `history`；用户即使点“保留原稿”，历史仍会增加。  
**规避**：如果希望“取消预览不记历史”，把 history 写入移到 GUI 确认之后，或增加 `committed` 字段；当前行为需在迁移文档中明确。

### 6.11 超时层级不一致

Bridge 200 秒、`optimize.mjs` 180 秒；脚本可能先退出，Bridge 只能得到子进程失败而不是明确的超时。  
**规避**：统一为 190–200 秒；或让脚本把超时错误码/消息透传给 Bridge。

### 6.12 附件、@mentions 与上下文不完整

普通优化只替换 `text`，`composer.setText` 可保留附件；但“优化并发送”只发送纯文本，不带附件；优化请求也不包含会话上下文、项目上下文或图片。  
**规避**：对附件场景强制使用“替换草稿”；如需上下文，扩展 MCP 请求的 `advancedContext`；不要承诺“保留所有 @mentions”。

### 6.13 旧会话 ID 导致 undo 不可见

`undo` 按 `sessionID` 隔离；从 Windows 迁移的旧 undo 条目在 macOS 新会话中不会显示。  
**规避**：迁移时清空 `undo`；只保留 `history` 作为参考，或给历史恢复重新建立 undo。

### 6.14 AGPL 许可与分发风险

`@prompt-optimizer/mcp-server` 为 `AGPL-3.0-only`；插件包本身 `private: true` 且未声明 `license`。若对外分发或提供网络服务，可能触发 AGPL 义务。  
**规避**：个人使用无碍；分发前做许可证审查，保留 NOTICE，避免把 AGPL 代码与闭源分发混合。

### 6.15 UI 空间不足与按钮截断

三个药丸与 quota 药丸同一行；macOS 字体、缩放、窗口宽度不同，可能导致“功能选择·详细”等文字被截断。  
**规避**：缩短 label，完整文案放 `title`；窄窗口测试；必要时合并为一个“优化”药丸 + 菜单。

### 6.16 macOS 安装与防火墙不确定性

Prompt Optimizer 的 macOS 包是否签名/公证、MCP Server 是否能访问其 SQLite、`127.0.0.1:32123` 是否触发防火墙，均需实机验证。  
**规避**：按 5.13 逐项验证；保留 `health` 检查和日志；失败时先排除 Gatekeeper/防火墙，再排查插件。

### 6.17 待确认清单

以下信息无法从当前 Windows 环境确认，需要在 MacBook 上补充：

1. **macOS OpenCode Desktop 的确切版本**，以及 `@opencode/plugin/gui` 是否导出 `ComposerPill`、`ctx.dialogs`、`ctx.sessions`、`session.server.client.session.prompt`。需要：应用“关于”/`opencode --version`、最小插件测试。
2. **macOS 上 OpenCode Desktop 是否读取 `~/.config/opencode/opencode.json`**，还是使用其他 Application Support 路径。需要：官方文档或启动日志确认。
3. **macOS 上 Prompt Optimizer Desktop 的 profile/SQLite 路径**，以及 MCP Server 默认发现是否可用。需要：`po_sources_list` 输出、官方 MCP 文档。
4. **macOS 上 OpenCode 服务端插件进程的运行时**（Node/Bun/Electron），以及 `process.execPath` 指向什么。需要：插件内日志或进程检查。
5. **macOS 上 Node 的实际路径**（Apple Silicon `/opt/homebrew/bin/node` / Intel `/usr/local/bin/node` / nvm 路径）。需要：`which node`、`node -v`。
6. **macOS 应用防火墙对 `127.0.0.1:32123` 的行为**。需要：首次启动时是否弹窗、`curl` 是否成功。
7. **Prompt Optimizer macOS 安装包是否签名/公证、是否支持当前模型服务商**。需要：release 说明与实机模型测试。
8. **插件对外分发时的许可证策略**。需要：确认 `prompt-optimizer-pill` 的 license、AGPL 合规意见。

---

## 7. 移植优先级建议

1. 先完成 5.1–5.5：路径、Node、进程树。
2. 跑通 `/health` 与一次“优化 → 预览 → 替换 → 撤销”。
3. 验证 5.8（GUI API）和 5.10（MCP profile）。
4. 最后处理 5.11–5.13（端口鉴权、状态清理、Gatekeeper）。
5. Windows 热键建议不迁移，直接使用三药丸作为 macOS 的主入口。
