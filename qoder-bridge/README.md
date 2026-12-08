# Qoder → 小毛毯桥接

Qoder 的 hooks 在 `~/.qoder-cn/settings.json`（Qoder CN）或 `~/.qoder/settings.json`（Qoder）的 `hooks` 组里配置。钩子以 `command` 方式执行，事件 JSON 从 stdin 传入。

`qoder-pet-hook.mjs` 做的事：

1. 读 stdin 的事件 JSON（`hook_event_name` / `session_id` / `cwd`）；
2. 维护 `%USERPROFILE%\.dsh-pet\qoder-state.json` 里的会话状态（运行中 / 等确认）；
3. 把快照 POST 到桌宠 `http://127.0.0.1:47821/state`，`source` 为 `qoder`。

事件映射：

| Qoder 事件 | 桌宠状态 |
|---|---|
| `SessionStart` | 注册会话，空闲 |
| `UserPromptSubmit` / `TaskCreated` | 运行中 |
| `PreToolUse` / `PostToolUse` | 运行中（续命） |
| `Notification` / `PermissionRequest` | 等确认 |
| `PermissionDenied` | 取消等确认 |
| `Stop` / `StopFailure` / `TaskCompleted` | 空闲 |
| `SessionEnd` | 移除会话 |

## 安装

在 `settings.json` 里加（路径按本机）：

```json
{
  "hooks": {
    "UserPromptSubmit": [{ "hooks": [{ "type": "command", "command": "node \"D:\\git\\ai\\xiaomaotan\\qoder-bridge\\qoder-pet-hook.mjs\"", "timeout": 5 }] }]
  }
}
```

其余事件同理。桌宠没开时钩子会静默失败，不影响 Qoder。
