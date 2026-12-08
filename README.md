# 小毛毯 · DSH 桌宠

一只住在桌面右下角的猫，显示 DSH 桌面端正在执行的任务；点一下任务就把对应的会话切回前台。

## 组成

```
dsh-pet-bridge/   DSH 插件（Host + Client）
  index.js        旁听会话列表与 session/event，把状态 POST 到桌宠
  client.js       轮询桌宠的指令队列，调用 uiWorkspace.openSession 切会话
pet-app/          Electron 桌宠
  main.js         透明置顶窗口 + 本机 HTTP 服务 127.0.0.1:47821 + 激活 DSH 窗口
  renderer.js     状态轮询、任务列表、尾巴动画
  assets/sprites/ 抠好的透明贴图（idle/working 各 3 帧，waiting/done 各 1 帧）
```

## 运行

```powershell
# 1. 桌宠（注意清掉继承来的 ELECTRON_RUN_AS_NODE）
cd pet-app
$env:ELECTRON_RUN_AS_NODE = $null
npm start

# 2. 插件：用 DSH 插件管理器安装 dsh-pet-bridge 目录（已安装过一次即可）
```

桌宠启动后监听 `127.0.0.1:47821`：

- `POST /state` 插件上报快照
- `GET /state` 渲染进程读取
- `POST /focus {sessionId}` 入队切换指令并激活 DSH 窗口
- `GET /take-command` 客户端插件取走指令

## 交互

- 点击任务行：DSH 任务切到该会话；Qoder 任务把 Qoder 窗口带到前台（无会话级跳转）。
- 已完成的会话在列表里保留 30 分钟并置灰；点一下跳转后立即移除。
- 鼠标滚轮在猫身上滚动可放大/缩小（0.7x ~ 1.35x，会记住）。
- 右上角悬停出现 `–`：收进系统托盘；点托盘图标（或菜单「显示 / 隐藏」、`Alt+Shift+X`）恢复。
- 窗口可拖动（猫身区域是拖拽区）。

## 素材

- 角色来自用户提供的猫视频，抽帧做参考图，调用本机 ai-art-tool（Google Vertex AI / gemini-3.1-flash-image）生成白底立绘。
- 尾巴摆动共 4 帧（右上 → 右下 → 左下 → 左上）：用 XGAPI（gpt）/ gpt-image-2.5 以底图为唯一编辑对象生成不同尾巴位置的整图，再把底图身体贴回，只保留尾巴变化；四帧共用同一裁切框，身体像素一致。
- 播放是 JS 按 150ms 逐帧 ping-pong（0→1→2→3→2→1），不做透明度交叉淡化，避免重影/闪烁。
- 白底转透明：`.research/matte.py`（四角洪水填充 + 羽化）。

## Qoder（第一版：只显示状态）

Qoder 通过官方 hooks 接入，不需要给 Qoder 写插件：

- 钩子配置在 `~/.qoder-cn/settings.json`（Qoder CN）的 `hooks` 组，`qoder-pet-hook.mjs` 从 stdin 读事件、汇总后 POST 到桌宠，`source` 为 `qoder`；
- 事件映射见 `qoder-bridge/README.md`；
- 桌宠里 Qoder 任务带蓝色 `Q` 角标，DSH 任务带灰色 `D` 角标；
- 点击 Qoder 任务只会把 Qoder 窗口激活，不能切到具体会话（Qoder 没有 `openSession` 这类接口）；
- 已完成的 Qoder 会话同样保留 30 分钟再消失。

改完 hooks 需要重启 Qoder 才生效；钩子里桌宠没开时会静默失败，不影响 Qoder。

## 已知限制

- 只覆盖 DSH 桌面端当前窗口；不处理浏览器里另开的页面。
- 等待确认状态基于 `approval/asked` / `approval/decided`，尚未接入 `ask_user_question`。
- 生成素材用的共享 Vertex 账号在批量出图后多次返回 403（账号被标记），尾巴变体改用 XGAPI（gpt）/ gpt-image-2.5 生成。
- working 的尾巴变体直接复用 idle 的尾巴图，再贴回 working 身体；两者姿势一致，肉眼基本无差。
- 尾巴变体在左右两侧的拼接处仍有一点点发丝差异，128px 显示下不明显。
