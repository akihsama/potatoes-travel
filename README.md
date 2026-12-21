# 《土豆旅行》 Potato Odyssey

横版像素风网页小游戏 + 全量美术素材归档。**游戏本体已开发完成并部署为公网网页**，可直接在桌面与移动端浏览器游玩。

- 线上地址：https://a91a886302e2f276e.app.workbuddy.host
- 本地运行：`cd game && python3 -m http.server 8899`，浏览器打开 `http://localhost:8899`
- 移动端触屏：自动识别触屏设备；桌面可用 `?touch=1` 强制开启虚拟按键调试

## 玩法系统

| 系统 | 说明 |
|---|---|
| 移动 | 左右移动 / 跳（可变跳高）/ 冲刺 / 滚动 / 压扁；摇杆支持 8 向斜向，以房间地板与地形边缘为界 |
| 生命 | 心形 3 点 + 体力条（冲刺/滚动消耗）；死亡回到木屋清晨 |
| 昼夜 | 游戏时间 24 小时制，夜间黑暗遮罩 + 光源开孔；睡觉可直接跳到清晨 |
| 采集 | 8 种资源：苔藓/木头/弹簧石/石块/月桂（随时辰）+ 月见草（夜）/露水（晨）/星屑（深夜） |
| 获取指引 | 休眠的贵重资源靠近时显示提示 pill（名称 + 出现时间窗），夜间也清晰可见 |
| 炼金 | 炼金草地中央的**喷泉**即炼金台（合成 5 种配方，部件解锁新配方）；互动喷泉还可恢复 1 点心；**炼金草地全场景无敌对生物，只有材料** |
| 炉火 | 木屋炉火：苔藓×1 + 木头×1 = 2 小时耐久，上限 10（1 耐久 = 1 游戏小时）；燃烧时室内恢复正常亮度；睡眠按时长扣除 |
| Boss | 三层护壳「不可名状之物」：日光瓶照形后冲刺撞击，一次照形内连中 3 次触发**瘫痪 10s（攻击力 +30%）**，配合驯化影鼠削 HP；**打法见「Boss 战详解」** |
| 驯化影鼠 | 炼金合成「影鼠饵」（苔藓×2+星屑×1），靠近野生影鼠按 **R** 驯化（**最多 3 只**）；永久追随，Boss 战每次 -2 HP |
| 收集 | 日记残页 ×6、炼金部件 ×3、图鉴（影鼠/雾蛾/石蕈傀） |
| 存档 | localStorage 自动存档，标题界面可继续/新游戏 |

## Boss 战详解：不可名状之物

Boss 没有可见形体，分**三层护壳**（每层 45 HP，共 135）。靠一套状态切换循环；照形窗口耗尽会隐去，需再用日光瓶。

**攻击方式（状态机）**

| 状态 | 行为 | 玩家对策 |
|---|---|---|
| 休眠（隐形） | 完全隐身，缓慢向最近玩家漂移；**非冲刺态接触扣 1 心** | 保持移动，别原地站 |
| 照形（静靶） | 日光瓶照形后显形并**静止**，窗口 15 / 12 / 8 秒（随层递减） | 冲刺撞击造成伤害（每次 -10）；**一次照形内连中 3 次触发瘫痪** |
| 瘫痪 | 连中 3 次后定身 10 秒（紫色电光） | 黄金输出期：冲刺伤害 ×1.3（每次 -13），影鼠也疯狂撕咬 |
| 蓄力（前摇） | 约 0.55s 前摇 + 怒吼 + 身体发亮 | 立刻冲刺（无敌帧）或横向闪开 |
| 冲撞 | 直线高速冲撞约 0.7s；非冲刺态被撞扣 1 心 | 预判弹道走位，或冲刺无敌穿过 |

**通关循环（每层）**
1. 日光瓶照形 → Boss 静止 → 冲刺撞击（每次 -10）
2. 连中 3 次 → **瘫痪 10s，攻击力 +30%**（冲刺每次 -13）
3. 瘫痪期 + 影鼠协同（每次 -2）迅速削掉该层剩余 HP
4. 一层 HP 归零 → Boss 换形态进入下一层；三层全清 → 永夜破晓

**驯化影鼠（强力协同）**
- 在炼金草地中央的**喷泉**炼金台合成「**影鼠饵**」（苔藓×2 + 星屑×1，需先拿到炼金炉芯）
- 炼金草地已无敌对生物——带上饵料去**院子 / 草原 / 密林**找野生影鼠，靠近按 **R** 驯化（**最多 3 只**，屏幕提示 x/3 进度）→ 永久追随你（跨场景），Boss 战自动撕咬，每次 -2 HP
- 影鼠只在 Boss 非休眠时进攻——带它贴近 Boss 正下方即可

**关键提示**
- 每层 45 HP > 3 次基础撞击（30），**稳定连中 3 次必触发瘫痪**——别一下下乱撞，瞄准了连续冲
- 进竞技场先开宝箱拿 1 个日光瓶；日光瓶（月光花×3+露水×2+星屑×2，需透镜部件）与影鼠饵都要在外面积攒，**场内无法合成**
- 冲刺（J / 右 Shift）带**无敌帧**——既是输出手段也是躲冲撞的核心

## 操作

| 平台 | 按键 |
|---|---|
| 桌面 | A/D 或 ←/→ 移动 · 空格/W/↑ 跳 · J 冲刺 · K 滚动/压扁 · L 微光 · E 交互 · 1-5 物品 · Tab 日记 · B 图鉴 · Esc 面板 |
| 触屏 | 左下虚拟摇杆（上推=跳，8 向斜移）· 右侧 E/J/K/L/跳键 · 物品槽 · 日记/图鉴/面板钮 · 靠近野生影鼠时出现 R 驯化键 |

## 局域网双人联机（LAN Co-op）

两台设备连同一个 Wi-Fi / 局域网，一台当房主、一台当访客，一起在永夜里旅行。

| 项目 | 说明 |
|---|---|
| 拓扑 | 房主浏览器（权威模拟，1P） ⇄ `server/relay.cjs`（静态站点 + WebSocket 房间中继） ⇄ 访客浏览器（2P 输入 + 渲染） |
| 房间 | 4 位房间码；每房间最多 2 人（1 房主 + 1 访客）；访客掉线期间房主端自动暂停，重连后继续 |
| 角色 | 房主 = 1P（WASD · 空格 · J · L · E）；访客 = 2P（方向键 · 右Shift · / · . · ;） |
| 存档 | 联机期间不写 localStorage，避免覆盖单人存档；联机进度以房主内存为准，结束即散 |
| 依赖 | 仅需 Node.js ≥ 16（`relay.cjs` 零第三方依赖）；Windows 包已内置 `runtime\node.exe` |

### 快速开始（Windows，推荐）

1. 解压 `potato-travel-lan-win.zip` 到任意文件夹，双击根目录的 **`start-lan.cmd`**。
2. 启动器会用内置的 `runtime\node.exe` 启动 `server/relay.cjs`，并自动用默认浏览器打开 `http://127.0.0.1:8899/`（端口被占用时自动顺延）。
3. 黑窗口里会打印本机地址和「同一 Wi-Fi 的朋友」地址，把后者发给朋友。
4. 房主：游戏标题页点「局域网联机」→「创建房间（我是房主）」→ 把屏幕上的 4 位房间码告诉朋友。
5. 朋友：在同一 Wi-Fi 下用浏览器打开你给的地址 →「局域网联机」→「加入房间（我是访客）」→ 输入房间码 → 房主点「开始冒险」。
6. 结束：关掉黑窗口（或 Ctrl+C）即停止服务。

> 朋友打不开？Windows 防火墙首次弹窗请点「允许访问」（勾选专用网络）。手机热点 / 校园网 / 公司网可能开启了 AP 隔离，此时设备之间互相不可见，请换一个普通路由器 Wi-Fi 再试。

### 其他启动方式

- 已有 Node.js：在仓库根目录执行 `node launcher.cjs`（或 `node server/relay.cjs --open`），效果同上。
- 只想要网页版：`cd game && python3 -m http.server 8899`，然后打开 `http://localhost:8899/`。纯静态托管（GitHub Pages / itch.io）只能单人玩，联机需要能运行 `relay.cjs` 的机器。
- 指定端口：`start-lan.cmd --port 9000`；不自动打开浏览器：`start-lan.cmd --no-open`。
- 健康检查：`GET /api/info` 返回 `{app, version, port, ips}`。

## 加载优化（P1）

- 分级加载：先只等标题图（`scene_title`）→ 标题页立即可见；随后加载首屏素材组（木屋场景 + 角色姿势 + 图标 + 初始道具，`PT.BOOT_ASSETS`）→ 加载完成前「开始游戏 / 继续 / 局域网联机」按钮保持禁用并显示「正在点亮灯芯…… N%」；其余素材（其他场景、音乐等）在 `load` 之后用 `requestIdleCallback` 低并发（2）后台预载，不阻塞标题。
- 进入其他场景时用 `PT.ensureScene(sceneId, cb)` 按需等待该场景底图就绪；继续游戏时若存档场景尚未后台加载完，也会等待后再进场。

## 目录结构

```
potatoes-travel/
├── README.md             本说明
├── start-lan.cmd         Windows 双击启动器（用 runtime\node.exe，找不到则退回系统 node）
├── launcher.cjs          跨平台启动器：拉起 relay.cjs、打印本机/局域网地址、打开浏览器
├── game/                 游戏本体（纯静态站点，无构建依赖）
│   ├── index.html        入口
│   ├── css/style.css     全部样式（含触屏控件与联机大厅）
│   ├── js/               15 个模块：core/data/world/entities/player/ui/daynight/save/music/main/touch/input/i18n/i18n-en/net
│   └── assets/           场景/角色/敌人/道具/UI PNG + music/*.mp3（assets/manifest.json 为素材清单）
├── server/
│   └── relay.cjs         零依赖 Node 服务：静态站点 + /ws WebSocket 房间中继 + /api/info
└── runtime/              （仅 Windows 打包版）内置 node.exe，供 start-lan.cmd 使用
```

## 规格总览

| 项目 | 值 |
|---|---|
| 美术风格 | 像素风（pixel art），永夜蓝紫主色调 |
| 逻辑分辨率 | 1536 × 1024（3:2 横版），触屏自适应缩放 |
| 成品素材 | **48 个 PNG**（透明底，水印已清除） |
| 原始存档 | 20 张 AI 生成原图（`assets/_raw/`，请勿删除） |
| 校验方式 | `manifest.json` 记录每个文件的 sha1 前 12 位 |

## 命名规范

- 角色：`view_*`（三视图）· `expr_*`（表情）· `pose_*`（动作姿态）
- 敌人：`{name}_{front|side}`，name ∈ rat / moth / golem / boss
- 物品：`res_*`（采集资源）· `item_*`（炼金成品）
- 场景：`scene{编号}_{名称}`，全幅 1536×1024
- UI：`ui_*`

## 游戏用途对照（开发时直接按名取用）

| 能力 / 系统 | 对应素材 |
|---|---|
| 滚动 | `pose_roll` |
| 弹跳 | `pose_bounce` + `item_bounce` |
| 冲刺 | `pose_dash` |
| 压扁 | `pose_squash` + `item_shell` |
| 发光 | `pose_glow` + `expr_glow` + `item_lightbomb` |
| 解雾 | `item_incense` |
| 照形 Boss | `item_sunbottle` + `boss_front/side` |
| HUD | `ui_heart` / `ui_stamina` / `ui_clock` / `ui_slot` |
| 日记/图鉴 | `ui_diary` + `expr_normal` |
| 昼夜/光照 | 场景全套 + `ui_clock` |

---

## English (Localization)

This build is **bilingual (中文 / English)**. Language is chosen automatically from the browser language (`zh*` → Chinese, anything else → English) and can be forced with `?lang=en` or `?lang=zh`; the title screen has a 中文 / EN toggle in the top-left corner (choice is remembered). Switching language reloads the page, so switch on the title screen.

- **Run locally (single player):** `cd game && python3 -m http.server 8899`, then open `http://localhost:8899/`
- **LAN Co-op (Windows package):** unzip `potato-travel-lan-win.zip`, double-click `start-lan.cmd`. It starts `server/relay.cjs` with the bundled `runtime\node.exe` and opens `http://127.0.0.1:8899/` (next free port if busy). The console prints the LAN URL to give to your friend. Host: title → LAN Co-op → Create Room, share the 4-character room code. Guest: same Wi-Fi → open the LAN URL → LAN Co-op → Join Room → enter the code. Host clicks Start Adventure. Host plays 1P (WASD / Space / J / L / E); guest plays 2P (Arrow keys / Right Shift / / / . / ;). Only 2 players per room; if the guest drops, the host pauses and waits for reconnect; online sessions never write the single-player save. Allow Node through Windows Firewall on first run; networks with AP isolation (some hotspots / campus Wi-Fi) cannot reach each other.
- **Desktop controls:** A/D or ←/→ move · Space/W/↑ jump · J dash · K roll · L glow · E interact · 1-5 items · Tab journal · B bestiary · Esc/Q close panel
- **Touch controls:** left virtual stick (push up = jump) · right buttons for jump, dash (J), action (E), glow (L), items and Journal / Bestiary · R tame button appears near wild shade rats. Rotate the phone to landscape.
- **Content:** 6 scenes (Cabin, Yard, Alchemy Meadow, Grasslands, Deep Woods, Arena), 8 gatherable resources, 6 alchemy recipes (5 potions + Rat Bait), 3 alchemy parts, 6 diary pages, a 4-entry bestiary, a three-layer boss ("The Unnameable") and a dawn ending + post-ending letter.
- **English files:** `game/js/i18n-en.js` holds the full translation table; `game/js/i18n.js` is the display-layer engine (wraps DOM text, toasts, dialogs, floating combat text and Canvas `fillText`/`strokeText`). Chinese mode passes through untouched.
- **itch.io:** upload the contents of the `game/` folder as an HTML5 project (this zip is flat: `index.html` at the root). Set the embed size to e.g. 1280×853 (3:2). No external network requests, no build step.
AI-Generated Assets Disclosure:
Approximately 80% of the visual assets in this repository were generated using
AI tools and subsequently curated, edited, or integrated by the author.
No exclusive copyright is claimed over purely AI-generated raw outputs;
however, the overall compilation, game code, design, and manually created or
heavily modified assets remain All Rights Reserved by akihsama.
Please do not extract and redistribute the packaged game assets directly.
## License

Copyright (c) 2026 akihsama. All rights reserved.

- The source code, game design, documentation and manually created or substantially modified assets are proprietary; no license is granted to reuse or redistribute them without prior written permission.
- The individual, unmodified AI-generated raw outputs (approximately 80% of the art) are dedicated to the public domain under CC0 1.0 where any rights might exist in them.
- Third-party libraries, fonts, audio or artwork remain the property of their respective owners and are subject to their own licenses (see THIRD_PARTY_NOTICES.md or the relevant folder's license file).

The full license text is in [LICENSE](LICENSE).