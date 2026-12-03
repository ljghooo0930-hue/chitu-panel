import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {parseDispatch,parseEcho,parseAlerts} from "./ledger.mjs";

test("三份台账的最小样本及字段漂移可单独识别",async()=>{
  const read=name=>readFile(new URL("./samples/"+name+".md",import.meta.url),"utf8");
  const dispatch=await read("dispatch"),echo=await read("echo"),alerts=await read("alerts");
  const now=Date.parse("2026-12-03T01:20:00+08:00");
  assert.equal(parseDispatch(dispatch)[0].phase,"running");
  assert.deepEqual(parseEcho(echo).get("示例缩放复查").progress,[1,3]);
  assert.equal(parseAlerts(alerts,now).length,1);
  assert.throws(()=>parseDispatch(dispatch.replace("单名","项目")),/dispatch.*单名/);
  assert.throws(()=>parseEcho(echo.replace("交货凭据","应答")),/echo.*交货凭据/);
  assert.throws(()=>parseAlerts(alerts.replace("等","").replace(/\s*\|[^|]*\n$/,"\n"),now),/alerts.*原因/);
});
