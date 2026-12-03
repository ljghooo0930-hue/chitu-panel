# 赤兔看门狗 · 安装与运行

## 五页（2026-12-03 按 1012、1019 两稿改）

| 地址 | 页 | 说明 |
|---|---|---|
| `/` | 首页 | 在干、今天干成、卡住三块大数；在干、卡住两栏；今天干成时间轴；机房一行（低于档位才展开、朱砂描边）；「台账」抽屉（待办、在办、近 24 小时卡点、重复待裁）默认收起。原调度看板并入这一页。 |
| `/gate` | 宫门 | 距上次打开满 4 小时、或当天首开（北京时间 5 点为一天之始）才出；开门后进朝堂。其余时候打开 `/` 直接是首页。点一下或按任意键跳过。 |
| `/court` | 朝堂主面板 | 写实大殿。左上实物牌匾（在干 · 卡住 · 今天干成）；队牌永远画；名牌一把尺；区域表与禁区（`court-zones.mjs`）；交货沿红毯到台阶口、侍从接过转呈。`?team=队名` 镜头拉近到该队。 |
| `/roster` | 名册 | 原办公室总览。每队一块木牌：衙署名／英文原名／服饰口径；只列在跑、卡住、下线的席位，空闲收成一行；点木牌到朝堂那一队。 |
| `/screen` | 大屏 | 朝堂全屏＋底部一条木牌。原蓝黑大屏退役。 |

- **示例数据模式**：`CHITU_DEMO=1 node server.mjs`。只换两路数据接口，真账一行不读；每页右下角标「示例数据」。
- **离线预览包**：`node build-installed-visual-preview.mjs <输出目录>`，生成五页的离线版，双击 `00-打开赤兔工作台.html` 即可看（示例数据）。
- **今天干成的口径**：发布链 `finalAt`（终验通过）落在北京时间今天；「比昨天同时刻」数昨天 0 点到昨天此刻的件数。发布链目前没有原生读法，只能经 `operations.feeds.release` 接入；没接时首页如实显示「暂无」。
- **宫门照片**：见 `THIRD_PARTY_GATE_PHOTOS.txt`（CC BY 2.0／CC BY-SA 4.0，已署名）。


本版含调度看板、可缩放的朝堂办公室和独立只读大屏。常驻服务读取配置的台账。两个数据接口共用 refreshSeconds 配置，默认 30 秒。2026-12-03 本地回归以 node --test 实际输出为准。现场接入见《实际安装版-接入与验收》。

## 在 Muse Linux 安装

依赖 Node.js 20 或更新版本，以及 Linux 的 systemd 用户服务（用于自动重启）。应用本身没有 npm 依赖或外部账号要求。用实际有只读账本访问权限的非特权运行账号完成安装。

1. 在 Muse 持久区创建并解包到 ~/workspace/chitu-workbench。解包后该目录应直接包含 server.mjs、config.default.json 和 public/。
2. 在该目录运行 node --version 和 node --test。部署前复制 config.local.json.example 为 config.local.json，按《现场配置必填清单》填写实际路径。默认相对路径用于本地启动和缺源演示。
3. 手动前台验证：cd ~/workspace/chitu-workbench，运行 node server.mjs。使用覆盖配置时运行 CHITU_CONFIG="$PWD/config.local.json" node server.mjs。
4. 在云电脑浏览器打开 http://127.0.0.1:4173/。命令行验证可执行 curl -fsS http://127.0.0.1:4173/api/workbench。前台用 Ctrl+C 停止。默认只监听云电脑回环地址。

## 常驻与云电脑更换

确认 node 在 /usr/bin/node。若发行版或安装方式使用其他路径，先用 command -v node 查出绝对路径，再调整部署样例的 ExecStart。默认使用 application 配置；若使用覆盖配置，可解除服务文件中的 Environment 注释。

~~~sh
mkdir -p "$HOME/.config/systemd/user"
cp "$HOME/workspace/chitu-workbench/deploy/chitu-workbench.service" "$HOME/.config/systemd/user/"
systemctl --user daemon-reload
systemctl --user enable --now chitu-workbench.service
systemctl --user status chitu-workbench.service
~~~

服务异常退出会在 3 秒后重启。停止使用 systemctl --user stop chitu-workbench.service，手动再起用 systemctl --user start chitu-workbench.service，日志用 journalctl --user -u chitu-workbench.service -n 50。若机器要求在退出登录后继续运行，请由云端管理员核准并配置系统的用户会话持久运行能力。

云电脑更换后，从保留的 ~/workspace 检查源码、配置与账本仍在，恢复同版本 Node.js。如果用户服务或启用状态没有保留，重新执行上述安装命令。最后检查 API 的 readAt、各来源最后更新时间和页面。首次恢复可能需要重新准备 Linux 用户服务环境，Windows 原型目录不需要复制过去。

## 配置

config.default.json 提供任务书指定的六个源：锦衣卫派单台账、回音表、超时账、槽位账、机器关登记及可缺省的重复待裁标记。CHITU_CONFIG 指向 JSON 覆盖配置。sources 中可以只覆盖变更的键。支持绝对路径和以 ~/ 开头的账号主目录路径，相对路径按覆盖配置所在目录解析。配置样例在 config.local.json.example。探针与服务的观测路径由同一 CHITU_CONFIG 提供。可用 basePath 指定不带末尾斜杠的子路径，例如 /chitu。默认端口 4173、刷新 30 秒，服务只允许绑定本机回环地址。

刷新失败、格式无法核实、数据过期时，页面显示状态及最后更新。机器更新的槽位账与回音表按 15 分钟判断过期，事件源显示各自最后更新时间。进程不修改账本、原面板生成器、巡逻、机器关或派单任务。


历史底图和停用人物图放在 archive/assets，仅供追溯。服务不加载该目录。

维护页面结构时修改 templates 并运行 node build-site.mjs。维护岗位别名时修改 public/roles.json 并运行 node build-role-registry.mjs。逐帧素材校验用 py measure-court-sprites.py .，需要 Pillow。素材或动画更新后运行 npm run build:court 与 node --test。
