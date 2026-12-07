# Third-Party Notices

This repository contains only the OpenCode plugin code. It does not bundle the
source code of Prompt Optimizer or its MCP server.

## Prompt Optimizer

- Project: https://github.com/linshenkx/prompt-optimizer
- License: AGPL-3.0
- Usage: desktop application and model workspace, installed separately by the user.

## @prompt-optimizer/mcp-server

- Package: `@prompt-optimizer/mcp-server`
- Version: 2.18.0 (tested)
- License: AGPL-3.0-only
- Usage: installed separately via npm; invoked as a child process by `lib/optimize.mjs`.

The plugin communicates with the MCP server over stdio JSON-RPC. If you
redistribute the MCP server, modify it, or expose it as a network service, the
AGPL-3.0 obligations may apply. This repository's MIT license does not apply to
those third-party components.

## OpenCode

- Project: https://opencode.ai
- The plugin uses the `@opencode/plugin` and `@opencode/plugin/gui` APIs provided
  by OpenCode Desktop. Those APIs and OpenCode itself are governed by their own
  licenses.
