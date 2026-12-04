# 第二批端到端实测（沙箱副本，端口 4199）结果与复现

## 结果（2026-12-04 凌晨，本机亲跑）

全量用例（verify-events-e2e.mjs，真 live.json 作基线＋合成事件增量）关键输出（原日志在一次被
运行时掐断的重跑中被覆盖，以下为当轮亲读记录）：

- baseline: `{"cursor":"389","done":"","state":"{\"done\":0,\"reject\":0,\"box\":0,\"rejectToday\":0,\"royal\":null}","loaded":1}`
  → 开页只立基线、零补放。
- after events: `{"done":"work4","reject":"work5","urgent":"777","state":"{\"done\":1,\"reject\":1,\"box\":0,\"rejectToday\":1,\"royal\":null}","cursor":"902"}`
  → 第 4 条 done 演 work4 且恰好 1 件（work5 的回执 done 被正确跳过）；第 6 条 reject
  演 work5、「今日封驳」计数 =1；第 11 条急件 777 跑腿触发；游标 389→902。

第 9 条专项（verify-royal.mjs，royal.log 原件在本目录）：

- `royal: {"royal":"魏徵","motion":"面谕", ...}` → `ROYAL PASS`
  （页内派发 chitu:dispatch-sent{seat:"work4"} → linkRoyal=魏徵（work4 的朝堂席位名）、
  courtMotion=面谕。）

shot1.png：沙箱朝堂截图，海瑞名牌与封驳案桌位可见（基线数据下拍）。

## 复现方法

1. 把工场根目录的 `public/`、根 `*.mjs`、`*.json`、`config.local.json` 拷进本目录，
   config.local.json 的 port 改 4199；
2. `CHITU_CONFIG=$PWD/config.local.json node server.mjs` 起沙箱服务；
3. `REAL_LIVE=<工场>/public/live.json CHROME=~/.cache/ms-playwright/chromium-1200/chrome-linux64/chrome node verify-events-e2e.mjs`（或 verify-royal.mjs）。

## 无头环境三个坑（后人免踩）

- 必须用全量 chromium-1200 + `--headless=new`；headless shell 会饿死 rAF。
- 无头不出帧：要靠周期性 Page.captureScreenshot 帧泵驱动主循环（2.5–4s 一帧，
  太密会占满弱 CPU、拖垮 live.json 的 8 秒取数超时，取数会 AbortError 重试）。
- studio.js 的 dataset 写在 `#watchdesk .office-wall` 子元素上，不是 #watchdesk 本身。
