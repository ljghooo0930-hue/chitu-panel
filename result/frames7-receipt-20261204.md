# 模特队缺帧补齐交货单（frames7，2026-12-04）

任务：按已验通配方（Segmind seedream-4 绿幕生成 → rembg 抠像＋屏幕色去除＋去溢色＋0.6px 羽化）补齐模特队缺的 7 帧，入库、校准登记补满 60、补 3 张同框对照图。
分支：jw/frames7-20261204。画布：7 帧均为 1440×2560（与各人物已有帧同尺寸口径）。

## 逐帧结果（全部一次生成成功，无一被审核拦截）

| 帧 | request id | 字节 | 真 alpha | 保留像素残留绿（强/中） | 人物填充比 | 入库 sha256 |
|---|---|---|---|---|---|---|
| court-model-ol-kneel | 试产 pilot v2 生成，id 未落盘留档（见说明②） | 2,851,244 | 有 | 0 / 0 | —（试产已验） | 0769f723babc1d0da1ec35a9200b6d2664ff92a4a667f82015843c449df94822 |
| court-model-ol-crawl | 9becbcc4fc22f450b1207061cb4889d7 | 1,846,314 | 有 | 0 / 0 | 0.413 | 27b5bdab762d9da3aab866a4c80987908b2fc74da78ba8705ef2f3099c2f7dee |
| court-model-boyfriend-shirt-approach | 7fb6e99b8a232b97450c6392dd2029ad | 2,452,307 | 有 | 0 / 0 | 0.905 | c6dd37c1d8c8d7e5962de086c1e0c98c908ef42b52a6dfec8b260ba1e9645105 |
| court-model-boyfriend-shirt-kneel | a4845a11b39e8ebacfc6f48d8a5bd587 | 2,761,526 | 有 | 0 / 0 | 0.661 | fbff464c0b6cf00b5c8b4741d243096e90fbbb036086d96cc12f8bb88fef2224 |
| court-model-boyfriend-shirt-crawl | 5e5ab3ad16b3df5fb66a7b3a635d2e5e | 2,421,787 | 有 | 0 / 0 | 0.452 | f8de938d7ae040503d8b65b276f03b05abf36b1c9ff2da30f1ce845d84357d3e |
| court-model-boyfriend-shirt-rise | 19c4b42eae10191e321a5b7e58e528d9 | 2,293,811 | 有 | 0 / 0 | 0.868 | b91dc3d428b549c984061bf902ac38ace43bfa366eba5c82a20b66229ffb4c46 |
| court-model-boyfriend-shirt-return | daf6c318f535ddde4f178c6c8b2bf871 | 2,146,128 | 有 | 0 / 0 | 0.897 | eae7a41dce1f085ecd450f84b7ee03275761709b77a423dca72e85d4183301d8 |

逐帧五项验收（生成留档／真 alpha／残留绿双档 0／内侧空隙透明抽查／深色底合成亲眼看）全部通过；白男友衬衫 kneel、crawl 另加了屏幕色去除补处理后复验残留绿 0/0。7 帧经分片传输（256KB/片）在本机拼接，sha256 与本地成品逐字一致（表中即拼接后实测值）。

## 校准登记

- 工具：calibrate_models.py（随本单入库；仓库自带 measure-court-sprites.py 只认 ≤390px 的 webp 姿势源、处理不了本批高清 PNG 源，故按其同口径另写，脚本头注有说明）。
- 口径：alpha≥96 掩膜裁人、脚位取底部 12 行、底边距 4、webp quality=92 method=4；站立高成人 368（红旗袍 360 已在册未动，仓内无逐人高度表，沿用此口径）；姿势高 = 站立高 ×（本帧填充比 ÷ 本人站立帧填充比），带外（100–390 之外）跳过——本批无跳过。
- 结果：新登记 54 条、跳过 0；court-sprite-measurements.json 总条数 101（朝廷 41＋模特 60，模特 10 人×6 帧全齐）；workbench-contract.js 的 calibratedSprites 同步 101 条。
- 测试：node --test court-calibration.test.mjs → 3 过 0 败（本机 Node v24.19.0 实跑）。

## 同框对照图（result/compare/，补齐到 10/10）

- court-model-ol-compare.png 587,882（1920×416）
- court-model-boyfriend-shirt-compare.png 678,768（2023×416）
- court-model-qipao-compare.png 776,001（2062×416）
版式与既有 7 张一致（定版照打头原背景、6 帧人物同高底对齐白底）；OL 一张已取回亲眼核过，人物形象与定版照一致。拼图脚本 make_compare.py 随本单入库。

## 说明与缺口

- ① sprites/court-model-ol-approach.png 一并入库：该文件是上一单（batch2-fix）时期遗留在盘的未跟踪文件，本单校准以它为 court-model-ol-approach 的源图登记；对照图亲验形象、着装与定版照一致。若认定其来历不合格，需另行重生该帧并重跑校准。
- ② ol-kneel 的 request id 在试产阶段未落盘留档，无法补记；该帧本身为试产过关成品，字节/alpha/残留绿均已实测（见表）。
- ③ sprites/ 下 3 张 flight-attendant 的 webp 文件（approach/kneel/leave-line）是旧遗留未跟踪文件，与登记源图（PNG）无关，本单未动、未入库。
- 未验：模特队在面板上的接线展示（上架开关等）不在本单范围，未验。

入库提交：814a95f（本行由收尾提交补记；分支最终尖以 ls-remote 实测为准，见回执）
