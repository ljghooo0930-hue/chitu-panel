# 赤兔面板第一批 Codex 回执

- 指定交货分支 `codex/panel-batch1-page`
- GitHub 基线 `551f5ac7b4781517c213a783f41e7bb0e423291f`
- 页面与动作素材交付提交 `d683cb2a0438e54f1658f328fb2a3df025729e58`。本回执提交跟在该提交之后。
- 第 14 条 `0f246247c200aa28ab6da3cfdb6209ade8d98ba9`
- 第 12 条 `0bb60d468b08cb521a2c15fe701339dd4f03fa05`
- 第 5 条与幕僚长首批帧 `751096a96adfc45d3540c840f608f41f7900f5ce`

## 文件清单

| 文件 | 内容 |
| --- | --- |
| `prompts.md` | 角色、休息、礼仪、皇帝回话补帧和十位模特逐人中英提示词，附工位反应和控制接口说明 |
| `sprites/`、`sprites-manifest.md` | 47 张透明 WebP 及逐文件尺寸、动作、画面高度和底边距 |
| `studio.js` | 工位姿态和气泡、昼夜绘制、幕僚长静态人物与浮签、后续控制接口约定 |
| `court-animation.js` | `courtZones.chiefPost` 站位 |
| `assets/court-hall-hd.calibration.json` | 同一殿图上的三组左窗定位点，右窗由相同坐标镜像 |
| `court.html`、`screen.html` | 朝堂页和大屏页脚本版本 |
| `receipt.md` | 本回执 |

## 已验

- `node --check studio.js` 与 `node --check court-animation.js` 通过。
- Node 加载 `court-animation.js` 并调用 `courtZones.zoneViolation('officer', x, z)`。幕僚长站位 x=2.85、z=-3.75，现有禁区函数返回 null。校准 JSON 可解析，三组窗口四边形顶点均落在归一坐标范围。
- Pillow 查验全部 47 个 WebP 的透明通道、非空有效边界、清单覆盖和尺寸一致性。以 alpha ≥ 24 测量，有效下边缘均距画布底部 4 px。逐组看原始分格，包括跪姿膝掌接地和坐姿缩短。
- `py -X utf8 -u verify_page.py` 为本单工作目录中的浏览器重现脚本，只在回环地址读克隆副本。Chrome 实跑通过。朝堂页与大屏页分别检查八个北京时间时点的时段和亮度、窗光、独立名牌层、鼠标点幕僚长浮签、在干和休息素材、未收信气泡和离线问号。另用本地交货夹具确认人员离座时绘制空桌。脚本退出码 0。
- `git -c core.whitespace=cr-at-eol diff --check 551f5ac` 通过。
- `node --test` 退出码 0，发现测试 0。本单按浏览器和素材检查记录实际覆盖。

## 未验

- 本单克隆基线、可读 Git 历史与共享供应目录未查到任务书提到的 `measure-court-sprites.py` 或 `court-calibration` 测试入口。素材按现有校准图集中可见高和下沿留白自检，原工具复验待补。
- 红旗袍样片按名单造型生成，纪委盘定版照尚未对照。其余九位采用同链提示词，待用各自的定版照出帧。
- 皇帝现有 poses 第四格为站姿摆手，可复用站姿。端坐摆手按 `prompts.md` 所列补帧。休息帧和其他场面帧保存在素材目录，连续播放的匹配度待后续编排时复核。
- 模特权限、排队、调度及收信事件联动待后续批次。收信气泡通过页面入口 `setCourtUnreadSeats(names)` 用本地夹具验证。

## 自决留痕

| 定了什么 | 为什么 | 判错了代价是什么 |
| --- | --- | --- |
| 用 GitHub 已连接工具提交树并更新指定分支 | 本机 Git HTTPS 凭据写入失败，SSH 公钥认证失败，GitHub 工具已验证具有目标仓写权限 | 分支远端提交号与初次本地提交号不同。以远端分支读回的 SHA 为交货凭据 |
| 肩胸轻吸气与翻册分别留帧，页面用幕僚长实拍待命帧 | 站位骨架只需显示和浮签，同角色动作留给后续编排 | 后续若选不同姿态作首帧，要复核接地和点击范围 |
| 三组左窗坐标先用归一多边形，右窗镜像 | 沿原图窗格定位，缩放和平移跟随殿图，调坐标只需改校准文件 | 窗边有细小偏差时需按原图逐窗细调 |
| 未知状态优先显示灰色问号，已知状态下未收信优先显示信封 | 数据缺失时无法确认当前状态，读得到状态时用同一位置示意待收信 | 若后续决定同时显示两类信号，需要重排气泡并调整工位状态夹具 |
| 以切换时刻为起点，在接下来 20 分钟插值 | 调试参数与四个时段边界共用同一口径，包含跨午夜 | 若后续改用提前 20 分钟起渐变，只需调整插值起点并重跑时段测试 |
| 红旗袍样片的桌下动作采用整理线缆，人员反应采用屏幕闪动时轻抖 | 保留桌边下跪、低姿前移、反应、起身和归队的调度节点 | 后续调整剧情表现时需更换该动作和反应帧 |
| 用内置 ImageGen 直接出图；同人或同场面成组出图，再按独立透明轮廓裁切 | 维持连帧造型，减少逐帧之间的差异；没有外部付费订单 | 一组若衣纹或姿势不连贯，需要局部补帧 |

# 返修阶段回执（半成品）

分支 `codex/panel-batch1-page`，本段基线为 `f4dac3bad67a6d8ecdee1f1333589a0b9a180df0`。本回执随本次清道夫素材补丁提交。

## 已验

| 文件（`sprites/`） | 重缩后可见高 |
| --- | ---: |
| court-sweeper-idle.webp | 239 px |
| court-sweeper-walk.webp | 230 px |
| court-sweeper-extract.webp | 221 px |
| court-sweeper-bag.webp | 222 px |
| court-sweeper-return.webp | 230 px |

选择按原姿态的相对高度重缩，保留 4 px 底边距。更新 `sprites-manifest.md` 中对应五行。用 `py -X utf8 -` 执行 Pillow 重缩及读回断言，按 alpha ≥ 24 测量，5 帧通过，0 帧失败。可复测命令在克隆根目录运行：

```powershell
py -c "from pathlib import Path; from PIL import Image; paths=sorted(Path('sprites').glob('court-sweeper-*.webp')); assert len(paths)==5; exec('for p in paths:\n i=Image.open(p).convert(\'RGBA\'); _,top,_,bottom=i.getchannel(\'A\').point(lambda a:255*(a>=24)).getbbox(); print(p.name,bottom-top,i.height-bottom); assert 221<=bottom-top<=239 and i.height-bottom==4')"
```

对比图使用现行侍卫和皇帝站姿校准图集首格，透明边界裁切后用原始像素尺度按顶部对齐。

- `sprites-comparisons/sweeper.png` 清道夫与现行人物。
- `sprites-comparisons/chief.png` 幕僚长与现行人物。三者素材均为 368 px，略高及场景门框、御座关系待验。
- `sprites-comparisons/hairui.png` 海瑞阅卷姿态与现行人物。图中为动作高度，站高待验。
- `sprites-comparisons/runner.png` 跑腿递信姿态与现行人物。
- `sprites-comparisons/qipao.png` 红旗袍到桌前姿态与现行人物。定版身高待验。

在原工作目录运行 `py -X utf8 -u verify_page.py`，Chrome 退出码 0。朝堂及大屏各通过八个时刻的昼夜光影、独立名牌层、幕僚长点按与弹层、工位人在岗及在干/休息/离线状态夹具。朝堂送信人员离位时显示空桌。脚本执行中页面持续响应。脚本覆盖幕僚长点按，角色移动待验。另运行 `node --check studio.js` 及 `git diff --check`，均退出码 0。

## 未验

- ① 新补 0/54 帧。当前 Windows 用户的 `~/workspace/imagine_media/` 未找到，按定版文件名在用户目录复查未定位。
- ② 红旗袍原样片 0/6 帧完成定版对照，长相、服装、身高比例均待核。桌下帧仍为旧版，待定版源文件。
- ③ 还缺其余九位模特的逐人同框图，十位自然身高差及场景门框、御座比例待验。
- ④ 指定的 `~/workspace/chitu-workbench/measure-court-sprites.py` 未定位。找到的同名副本接收旧工作台根目录，固定读取 `public/assets` 的旧图集并缩至 368 px，无法直接按本批的动作和身高口径处理。正式校准执行 0 帧，通过 0、失败 0，现有 47 帧均未跑正式脚本。新增 54 帧待源图，5 张重缩帧仅完成上述本地像素复测。无新增 `-calibrated` 文件、workbench-contract 登记或 court-calibration 测试结果。

## 守卫声明

- `panel-features.js` 未动，基线跟踪文件清单未列该路径。
- `studio.js` 未动，检查全文未找到 `renderProfile`。
- 签名守卫相关代码未动。分支跟踪内容的 `git grep -il -E 'signature|hmac|签名|timingSafeEqual'` 无命中，守卫具体入口及保留状态待定位复核。

## Fix2 部分回执（2026-12-04）

本节随本轮提交推送至 `codex/panel-batch1-page`。上游基线为 `4e911a6b72605194c52c14cc59c17bd8089dbdf2`，与原克隆起始提交 `d368583` 的 Git 文件树一致。

### 已验

- 10 张指定 WebP 文件名全部匹配。按任务序号实测文件长度依次为 164804、245030、230762、158426、184304、136322、198292、178574、204086、160122 字节，均与各自 RIFF 声明长度一致。随单清单仅有文件名，对原件的逐字节一致性仍待基准哈希。
- `sprites/` 的 47 个原始 WebP 全部在位，与校准脚本 `FRAMES_SINGLE` 一一对应。新增 `assets/` 下 47 张 `-calibrated.webp`，逐帧路径、分类、高度、脚位、底距和 SHA-256 见 `court-sprite-measurements.json`。`workbench-contract.js` 已登记这 47 张。
- 使用原 `calibration/` 提供的脚本和测试，按原克隆的目录布局调整读取路径，纳入 `measure-court-sprites.py` 与 `court-calibration.test.mjs`。运行 `py -3.11 chitu-panel/measure-court-sprites.py chitu-panel` 退出 0，输出 `frames 47`、`stand368: 22`、`stand360: 3`。另有 5 张清道夫各 230px，17 张动作帧保留原可见高度 145–388px。47 张底距均为 4px。JSON 同时记录既有 23 张图集及 3 组步幅，既有图集文件无差异。
- `node --test chitu-panel/court-calibration.test.mjs` 退出 0，3/3 通过，覆盖图集测量及指纹、步幅、单帧登记及测量指纹。
- 清道夫与现有中书省角色逐帧同框，原图、校准图和 368px 裁切参照并排，底缘对齐；按脚本 alpha≥96 实测。抽取帧含道具，可见高度按整帧轮廓计。

| 清道夫帧 | 原始→校准 | 对比图 |
| --- | --- | --- |
| 原地 | 239→230px | `sprites-comparisons/court-sweeper-idle.png` |
| 行走 | 230→230px | `sprites-comparisons/court-sweeper-walk.png` |
| 抽取 | 220→230px | `sprites-comparisons/court-sweeper-extract.png` |
| 装袋 | 221→230px | `sprites-comparisons/court-sweeper-bag.png` |
| 返回 | 230→230px | `sprites-comparisons/court-sweeper-return.png` |

红旗袍逐帧与 #2 定版照目视比对。定版是鲜红金纹、前胸镂空、无袖、高开衩，旧帧均是暗红细纹、闭领、中袖，黑发盘起的大方向接近，脸型观感及身形匹配未通过。旧帧保留供定位，校准结果仅证明尺寸检查通过。

| 帧（均以 court-model-qipao- 开头） | 结论 |
| --- | --- |
| leave-line | 没对上。行走全身可见，袖长、领口、金纹和开衩均有差异。 |
| approach | 没对上。前倾侧脸与定版正脸角度不同，服装结构有差异。 |
| kneel | 没对上。跪姿可辨，中袖闭领及织纹与定版不符。 |
| crawl | 没对上。四肢着地的旧动作仍在，服装结构与定版不符。 |
| rise | 没对上。扶膝起身可辨，仍是中袖闭领的暗红衣款。 |
| return | 没对上。侧身行走，侧脸和身形无法确认，暗红细纹、中袖与定版不符。 |

### 未验及阻塞

- 54 张新帧当前为 0/54。#1、#3、#4、#5、#6、#7、#8、#9、#10 各 0/6，离队、到桌前、桌旁跪下、桌下、起身、走回队伍均待做，逐帧对照待做。开始生成前需要随单 10 张原件的校验基准。
- 红旗袍桌下帧未替换。随克隆的 `prompts.md` 仍写着已作废的整理电脑线缆。需要本单所指原任务书动作描述。现有校准图为旧帧派生版。
- 101 张全量校准及全量测试待补齐 54 张，以及桌下帧替换后复跑。
- Chrome `py -3.11 verify_page.py` 退出 1。基线执行在第 41 行白天场景渐变断言失败。本轮改动后两次执行均在第 45 行选择中书省后的席位名称断言失败。
- 守卫检查。`panel-features.js` 未动，当前树未跟踪该文件。`studio.js` 未动，全文无 `renderProfile`。跟踪的 JavaScript 未找到签名、HMAC 或 timingSafeEqual 入口，签名守卫是否在位待证。现有 court-guard 角色资源仍在。
