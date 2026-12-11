const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const source = readFileSync(join(__dirname, "..", "studio.js"), "utf8");
const start = source.indexOf("  const liveSeatMap=");
const end = source.indexOf("  if(!screenMode)refreshLiveSeats();", start);
const now = Date.parse("2026-12-10T10:00:00Z");
const generated_at = new Date(now).toISOString();
const platform = {
  generated_at, source: "platform",
  tickets: [{ticket_no:"T-1",title:"核查收件",device:"tokyo",seat:"CO",
    state:"working",last_receipt_at:generated_at,note:""}],
  seats: [
    {device:"tokyo",seat:"CO",lamp:"on",current_ticket:"T-1",since:generated_at},
    {device:"tokyo",seat:"work-new",lamp:"stuck",current_ticket:null,since:null},
    {device:"tokyo",seat:"work4",lamp:"off",current_ticket:null,since:null},
    {device:"tokyo",seat:"work5",lamp:"unknown",current_ticket:null,since:null},
    {device:"other",seat:"外部席",lamp:"on",current_ticket:null,since:null}
  ]
};
const live = {
  generatedEpoch:now/1000,
  seats:[{name:"CO",status:"在干",task:"核查收件"},{name:"work4",status:"空闲"}],
  events:{cursor:7}
};
// 混合口径专用夹具：CO 两源都有但票题不同，work4 只在 live，work5 两源灯色不同。
const hybridLive = {
  generatedEpoch:now/1000,
  seats:[
    {name:"CO",status:"在干",task:"live票题",plain:"live票题"},
    {name:"work4",status:"在干",task:"live在干",plain:"live在干"},
    {name:"work5",status:"空闲"}
  ],
  events:{cursor:9}
};
const hybridPlatform = {
  generated_at, source: "platform",
  tickets:[{ticket_no:"T-9",title:"云台票题",device:"tokyo",seat:"CO",
    state:"working",last_receipt_at:generated_at,note:""}],
  seats:[
    {device:"tokyo",seat:"CO",lamp:"on",current_ticket:"T-9",since:generated_at},
    {device:"tokyo",seat:"work5",lamp:"stuck",current_ticket:null,since:generated_at}
  ]
};

function panel(body, liveBody=live){
  const requests = [], warnings = [], events = [], scheduled = [];
  const seats = ["CO#1","work-new","work4","work5","work4-new","唐伯虎"].map(name=>({name}));
  const json = value=>({ok:true,json:async()=>JSON.parse(value)});
  const context = {
    seats, wbStations:[], screenMode:false, Date:class extends Date {static now(){return now;}},
    AbortSignal, LOCAL_GROUP_NAME:"本机", TANGBOHU_SEAT:"唐伯虎",
    seatLabels:{run:"在干",idle:"空闲",wait:"等待",unknown:"未确认"},
    selected:null, workSource:null, tabletLines:null, wall:{appendChild(){}},
    document:{createElement:()=>({style:{}})}, window:{addEventListener(){}},
    console:{warn:(...args)=>warnings.push(args)}, setInterval(){},
    setTimeout:(_callback,delay)=>scheduled.push(delay),
    updatePatrol(){}, renderWorkList(){}, requestDraw(){},
    processEvents:value=>events.push(value),
    async fetch(path){
      requests.push(path);
      if(path==="./live.json")return json(JSON.stringify(liveBody));
      return body===null ? {ok:false,status:404} : json(body);
    }
  };
  const api = vm.runInNewContext(source.slice(start,end)+`
    ({refreshLiveSeats,seatLampOn,seatWorkTicket,platformSeatDetail,
      usesPlatform:()=>Boolean(platformSeats)})
  `,context);
  return {...api,seats,requests,warnings,events,scheduled};
}

test("云台四态、票号票题、云台缺席保留 live、多席记日志",async()=>{
  const result = panel(JSON.stringify(platform));
  await result.refreshLiveSeats();
  assert.equal(result.usesPlatform(),true);
  // 云台列到的席位用云台灯与票；云台没列的 work4-new 用 live 缺席态，不硬造未知灰。
  assert.deepEqual(result.seats.slice(0,5).map(seat=>seat.tone),["run","wait","idle","unknown","unknown"]);
  assert.deepEqual(result.seats.map(result.seatLampOn),[true,false,false,false,false,false]);
  assert.equal(result.platformSeatDetail(result.seats[0]),"在干活 · T-1 · 核查收件");
  assert.equal(result.platformSeatDetail(result.seats[1]),"卡住");
  assert.equal(result.warnings[0][1][0].seat,"外部席");
  assert.deepEqual(result.requests,["./platform-state.json","./live.json"]);
  assert.deepEqual(result.events,[live.events]);
  assert.deepEqual(result.scheduled,[30000]);
});

test("云台有席位覆盖 live：票题与灯色都取云台",async()=>{
  const result = panel(JSON.stringify(hybridPlatform), hybridLive);
  await result.refreshLiveSeats();
  assert.equal(result.usesPlatform(),true);
  const co = result.seats.find(seat=>seat.name==="CO#1");
  assert.equal(co.tone,"run");
  assert.equal(co.job,"云台票题");                       // live 同名席位写的是 live票题
  assert.equal(result.platformSeatDetail(co),"在干活 · T-9 · 云台票题");
  const work5 = result.seats.find(seat=>seat.name==="work5");
  assert.equal(work5.tone,"wait");                       // live 是空闲，云台是卡住
});

test("云台无席位保留 live：不置灰、不顶成未知",async()=>{
  const result = panel(JSON.stringify(hybridPlatform), hybridLive);
  await result.refreshLiveSeats();
  assert.equal(result.usesPlatform(),true);
  const work4 = result.seats.find(seat=>seat.name==="work4");
  assert.equal(work4.tone,"run");                        // 只在 live 有行，照 live 的灯与状态
  assert.equal(work4.job,"live在干");
  assert.notEqual(work4.tone,"unknown");
});

test("云台过期：整殿回退 live.json，云台票题不残留",async()=>{
  const expired = {...hybridPlatform,generated_at:new Date(now-600001).toISOString()};
  const result = panel(JSON.stringify(expired), hybridLive);
  await result.refreshLiveSeats();
  assert.equal(result.usesPlatform(),false);
  const co = result.seats.find(seat=>seat.name==="CO#1");
  const work5 = result.seats.find(seat=>seat.name==="work5");
  assert.equal(co.job,"live票题");
  assert.equal(co.tone,"run");
  assert.equal(work5.tone,"idle");                       // 云台卡住不生效，整殿用 live
  assert.deepEqual(result.requests,["./platform-state.json","./live.json"]);
  assert.deepEqual(result.events,[hybridLive.events]);
  assert.deepEqual(result.scheduled,[30000]);
});

test("云台重复席位：仍置灰并记冲突",async()=>{
  const duplicated = {...hybridPlatform,seats:[
    hybridPlatform.seats[0],
    {device:"tokyo",seat:"CO",lamp:"off",current_ticket:null,since:generated_at}
  ]};
  const result = panel(JSON.stringify(duplicated), hybridLive);
  await result.refreshLiveSeats();
  assert.equal(result.usesPlatform(),true);
  const co = result.seats.find(seat=>seat.name==="CO#1");
  assert.equal(co.tone,"unknown");                       // 即便 live 写在干，也按冲突置灰
  assert.equal(result.warnings.length,1);
  assert.equal(result.warnings[0][0],"platform-state.json 席位未匹配或重复");
  assert.equal(result.warnings[0][1].length,1);            // vm 跨 realm，逐字段比
  assert.equal(result.warnings[0][1][0].device,"tokyo");
  assert.equal(result.warnings[0][1][0].seat,"CO");
});

for(const [name,body] of [
  ["过期",JSON.stringify({...platform,generated_at:new Date(now-600001).toISOString()})],
  ["坏 JSON","{"],
  ["错误结构",JSON.stringify({...platform,seats:[null]})],
  ["缺文件",null]
]){
  test(name+"回退旧路并正常续刷",async()=>{
    const result = panel(body);
    await result.refreshLiveSeats();
    assert.equal(result.usesPlatform(),false);
    assert.deepEqual(result.requests,["./platform-state.json","./live.json"]);
    assert.equal(result.seats[0].tone,"run");
    assert.equal(result.seats[0].job,"核查收件");
    assert.deepEqual(result.events,[live.events]);
    assert.deepEqual(result.scheduled,[30000]);
  });
}
