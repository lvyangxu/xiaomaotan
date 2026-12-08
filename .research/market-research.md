# DSH 桌宠 · 市面参考与素材结论（调研笔记）

## 1. 同类项目

| 项目 | 技术栈 | 状态来源 | 回跳会话 | 置顶/穿透 | 快捷键 |
|---|---|---|---|---|---|
| [PetDeck (pet-tty)](https://github.com/Wanbinyu/pet-tty) | Tauri2 + TS/Rust | Claude Code hooks → 本机桥 127.0.0.1:7788 | 未见 | 置顶常驻 | 未见 |
| [Clawd on Desk](https://github.com/rullerzhou-afk/clawd-on-desk) | Electron | hooks + 日志轮询，29 个 agent（含 DSH） | ✅ 跳到该会话终端 | ✅ 透明+置顶+透明区穿透+mini | ✅ 权限气泡快捷键 |
| [AgentRMC](https://github.com/Samuel5945/AgentRMC) | Qt6/C++ | 本机桥 127.0.0.1:45915 + 各宿主插件（含 DSH Cordis 插件） | ✅「待我处理」双击回跳；等确认自动拉前台 | 贴边隐藏、不抢焦点 | 有（语音键可改） |
| [小鸡毛](https://github.com/sin0317/xiaojimao-pet) | Electron | 事件落盘 ~/.xiaojimao/，0.8s 轮询 | ❌ | ✅ 常驻不抢焦点 | 未见 |
| [OC-Claw](https://github.com/rainnoon/oc-claw) | Tauri v2 + React | hooks + JSONL 轮询 + SSH | ❌ | 任务栏/刘海常驻 | 未见 |
| [码宠 CodePet](https://github.com/jnMetaCode/codepet) | Electron + PixiJS | Claude Code hooks，只读元数据 | ❌ | ✅ 托盘点击穿透开关 | 未见 |
| [Comi 可米](https://github.com/IvenKooLab/desktop-pet) | Python + tkinter | 适配器 → 本地文件收件箱（零端口） | ❌ | macOS 透明窗；支持在 DSH 界面内渲染 | 无 |
| Qoder「Q达鸭」 | 硬件 1.14" 屏 | Qoder 任务状态 | 不适用 | 不适用 | 硬件蓝键 |

## 2. 值得直接抄的经验

1. **别用 approval 瀑布拿「等确认」**：DSH Web UI 自己也是监听者，先作答就不再 next()。正解：旁听持久会话事件（approval/asked、tool/call 里的 ask_user_question、agent/turn-stopping）。
2. **事件落盘 + 轮询**比开端口更适合单机自用（小鸡毛/Comi 都是零端口），0.8s 延迟够用。
3. **等确认要抢前台，完成不要抢**：等确认可拉回窗口；完成只冒泡+轻音效+可点回跳。
4. **回跳分两段**：窗口段（SetForegroundWindow，用户点击后通常允许）+ 会话段（页面内指令通道切 session）。Windows Terminal 标签页级定位不可靠，不要承诺。
5. 托盘/窗口身份用 AppUserModelID；透明窗口用 showInactive()/focusable:false 避免抢焦点；setIgnoreMouseEvents(true,{forward:true}) 做透明区穿透。

## 3. 素材结论（29s / 1920x1080 猫视频）

- 抽帧数量足够（≈870 帧），**不够的是状态覆盖**：视频里只有趴着/看镜头/低头，没有「打字、庆祝、出错」。
- 分工：视频抽帧做 idle/waiting/sleep（3~4 个自然状态，天然同猫同机位）；AI 生图补 working/thinking/error（以视频帧做参考图，禁止纯文生图，否则换猫）。
- 程序化动画补呼吸/眨眼/抖动（单图缩放+贴片），不要逐帧生成。
- Gemini 系图像模型**不出真 alpha**（Vertex 文档标 Not supported，常见白底或画进棋盘格）→ 白/纯色底 + 抠图（工具自带 background-removal jobs）。
- 素材统一画布/锚点，首尾帧同姿势才能循环；用 APNG/WebP，不要 GIF。

## 4. 待验证

- PetDeck 是否有回跳/快捷键；OC-Claw 的 Windows 窗口属性；小鸡毛/codepet 是否有全局键。
- gemini-3.1-flash-image 在 Vertex 上的参考图编辑能力（本次实测：✅ 两张参考图+白底，约 17s，2048×2048）。
