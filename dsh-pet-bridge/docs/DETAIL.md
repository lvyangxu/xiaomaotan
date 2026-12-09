# 小毛毯桌宠桥接

这个 bundle 是 DSH 和桌面宠物「小毛毯」之间的桥：

- **Host 侧**监听会话列表、`session/event` 和 `agent/assistant-stream`，把「会话 id / 工作区 / 标题 / 工作目录 / 运行中 / 等待确认 / 最近一段助手输出」折叠成快照，推送到本机 `http://127.0.0.1:47821/state`。
- **Client 侧**每 500ms 拉取 `http://127.0.0.1:47821/take-command`，拿到 `{ "type": "focus", "sessionId": "..." }` 时调用 `uiWorkspace.openSession` 切到对应会话。

桌宠没启动时两个方向的请求都会失败，插件不做任何事，也不会影响 DSH 本身。

## 快照字段

| 字段 | 说明 |
|---|---|
| `sessionId` | 会话 id |
| `workspace` | 工作区标题（`workspaceRegistry`，10 秒缓存），取不到时回退到 `cwd` 最后一级目录名 |
| `title` | 会话标题 |
| `cwd` | 工作目录 |
| `running` / `waiting` | 运行中 / 等确认 |
| `text` | 最近一段助手正文，最多 600 字；没有输出时该字段省略 |
| `streaming` | 该段正文是否仍在流式追加 |
| `textAt` | 正文最后更新时间 |

`text` 来自 `agent/assistant-stream` 的 `text-delta` 分片；每个 step 的第一段正文会替换上一段（工具执行期间继续显示上一段），提交后的 `assistant/message` 再用完整正文兜底一次。思考过程（`reasoning-delta`）、工具参数和用户消息都不上报。

## 配置

`cordis.patch.yml` 里的 `endpoint` 默认指向 `http://127.0.0.1:47821`，与桌宠自带的本机服务端口一致。

## 限制

- 只覆盖 DSH 桌面端当前窗口里的会话；不处理浏览器里另开的 DSH 页面。
- 等待确认状态依据持久事件 `approval/asked` / `approval/decided` 推导。
- 改了宿主插件需要重启 DSH 才会重新加载。
