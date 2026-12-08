# 小毛毯桌宠桥接

这个 bundle 是 DSH 和桌面宠物「小毛毯」之间的桥：

- **Host 侧**监听会话列表与 `session/event`，把「会话 id / 标题 / 工作目录 / 运行中 / 等待确认」折叠成快照，推送到本机 `http://127.0.0.1:47821/state`。
- **Client 侧**每 500ms 拉取 `http://127.0.0.1:47821/take-command`，拿到 `{ "type": "focus", "sessionId": "..." }` 时调用 `uiWorkspace.openSession` 切到对应会话。

桌宠没启动时两个方向的请求都会失败，插件不做任何事，也不会影响 DSH 本身。

## 配置

`cordis.patch.yml` 里的 `endpoint` 默认指向 `http://127.0.0.1:47821`，与桌宠自带的本机服务端口一致。

## 限制

- 只覆盖 DSH 桌面端当前窗口里的会话；不处理浏览器里另开的 DSH 页面。
- 等待确认状态依据持久事件 `approval/asked` / `approval/decided` 推导。
