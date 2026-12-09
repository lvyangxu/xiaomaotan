# 小毛毯 · DSH 桌宠

一只住在桌面右下角的猫，显示 DeepSeek Harness（DSH）桌面端正在执行的任务；点一下任务就把对应的会话切回前台。

> 名字来自作者家里的长毛猫，形象是用它的视频抽帧 + AI 生图做的。

## 组成

```
dsh-pet-bridge/   DSH 插件（Host + Client）
  index.js        旁听会话列表与 session/event，把状态 POST 到桌宠
  client.js       轮询桌宠的指令队列，调用 uiWorkspace.openSession 切会话
pet-app/          Electron 桌宠
  main.js         透明置顶窗口 + 本机 HTTP 服务 127.0.0.1:47821 + 激活 DSH 窗口
  renderer.js     状态轮询、任务列表、尾巴动画
  preload.js      自绘拖拽用的 IPC 桥
  assets/sprites/ 抠好的透明贴图（idle / working 各 4 帧，waiting / done 各 1 帧）
qoder-bridge/     Qoder hooks 适配器（可选）
```

## 运行

```powershell
# 1. 桌宠
cd pet-app
npm install
$env:ELECTRON_RUN_AS_NODE = $null   # 若从 DSH 里启动，需要清掉这个继承变量
npm start

# 2. 插件：用 DSH 的插件管理器安装 dsh-pet-bridge 目录
#    （DSH → 插件 → 添加插件 → 选择该目录）
```

桌宠启动后监听 `127.0.0.1:47821`：

| 接口 | 用途 |
|---|---|
| `POST /state` | 插件上报快照（`source` 区分 dsh / qoder） |
| `GET /state` | 渲染进程读取合并后的快照 |
| `POST /focus {sessionId, source}` | 入队切换指令并激活对应窗口 |
| `GET /take-command` | DSH 客户端插件取走切换指令 |
| `POST /wheel {scale}` | 保存缩放比例 |
| `POST /resize {height}` | 按内容调整窗口高度（底部锚定） |
| `POST /collapse {collapsed}` | 收进 / 恢复托盘 |

## 交互

- 点击任务行：DSH 任务切到该会话；Qoder 任务把 Qoder 窗口带到前台（无会话级跳转）。
- 已完成的会话在列表里保留 30 分钟并置灰；点一下跳转后立即移除。
- 任务区上方有状态条，点一下可收起成 `● N 个任务` 的徽标，状态会记住。
- 鼠标滚轮在猫身上滚动可放大 / 缩小（0.7x ~ 1.35x，会记住）。
- 右上角悬停出现 `–`：收进系统托盘；点托盘图标（或菜单「显示 / 隐藏」、`Alt+Shift+X`）恢复。
- 窗口可拖动（猫身区域是拖拽区，自绘拖拽，避免吞掉滚轮事件）。

## 状态怎么来的

DSH 没有对外的任务状态 HTTP 接口，扩展单位是 Cordis 插件，所以桥接插件挂在 DSH 进程里旁听：

- `api-session/added` / `api-session/status` / `api-session/removed` —— 有哪些会话、哪个在跑；
- `session/event` 里的 `turn/start`、`turn/end`、`approval/asked`、`approval/decided`、`session/title`。

桌宠把多个来源（`dsh` / `qoder`）的快照按 `sessionId` 合并后渲染；点击任务时，桌宠只负责把窗口置前并把 `sessionId` 放进队列，真正的会话切换由 DSH 的客户端插件调用 `uiWorkspace.openSession` 完成。

## 素材

- 形象：作者提供的猫视频抽帧作为参考图，用图像生成模型（Google Vertex AI / gemini 图像模型）生成白底立绘；
- 尾巴摆动：用同一底图生成不同尾巴位置的变体，再把底图身体贴回、只保留尾巴区域，四帧共用同一裁切框，所以身体像素一致；
- 播放：JS 按 150ms 逐帧 ping-pong（0→1→2→3→2→1），不做透明度交叉淡化，避免重影；
- 白底转透明：四角洪水填充 + 羽化。

## Qoder（可选，第一版只显示状态）

Qoder 通过官方 hooks 接入，不需要给它写插件：

- 钩子配置在 `~/.qoder-cn/settings.json`（Qoder CN）或 `~/.qoder/settings.json` 的 `hooks` 组；
- `qoder-bridge/qoder-pet-hook.mjs` 从 stdin 读事件、汇总后 POST 到桌宠，`source` 为 `qoder`；
- 事件映射见 `qoder-bridge/README.md`；
- 桌宠里 Qoder 任务带蓝色 `Q` 角标，DSH 任务带灰色 `D` 角标；
- 点击 Qoder 任务只会把 Qoder 窗口激活，不能切到具体会话（Qoder 没有 `openSession` 这类接口）；
- 已完成的 Qoder 会话同样保留 30 分钟再消失。

改完 hooks 需要重启 Qoder 才生效；钩子里桌宠没开时会静默失败，不影响 Qoder。

## 已知限制

- 只覆盖 DSH 桌面端当前窗口；不处理浏览器里另开的页面。
- 等待确认状态基于 `approval/asked` / `approval/decided`，尚未接入 `ask_user_question`。
- working 的尾巴变体复用 idle 的尾巴图再贴回 working 身体；两者姿势一致，肉眼基本无差。
- 尾巴变体在左右两侧的拼接处仍有一点点发丝差异，128px 显示下不明显。

## License

MIT
