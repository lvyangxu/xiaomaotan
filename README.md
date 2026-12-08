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

- 点击任务行：切到该会话。
- 托盘菜单：显示/隐藏、退出；`Alt+Shift+X` 切换显示。
- 窗口可拖动（猫身区域是拖拽区）。

## 素材

- 角色来自用户提供的猫视频，抽帧做参考图，调用本机 ai-art-tool（Google Vertex AI / gemini-3.1-flash-image）生成白底立绘。
- 尾巴左右摆：用 XGAPI（gpt）/ gpt-image-2.5 以底图为唯一编辑对象生成「尾巴在左」的整图，再把底图身体贴回（排除右侧尾巴），得到两帧；两帧共用同一裁切框，身体像素保持一致。
- 白底转透明：`.research/matte.py`（四角洪水填充 + 羽化）。

## 已知限制

- 只覆盖 DSH 桌面端当前窗口；不处理浏览器里另开的页面。
- 等待确认状态基于 `approval/asked` / `approval/decided`，尚未接入 `ask_user_question`。
- 生成素材用的共享 Vertex 账号在批量出图后多次返回 403（账号被标记），左侧尾巴改用 XGAPI（gpt）/ gpt-image-2.5 生成。
- working 的左侧尾巴直接复用 idle 的尾巴图，再贴回 working 身体；两者姿势一致，肉眼基本无差。
