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

function panel(body){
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
      if(path==="./live.json")return json(JSON.stringify(live));
      return body===null ? {ok:false,status:404} : json(body);
    }
  };
  const api = vm.runInNewContext(source.slice(start,end)+`
    ({refreshLiveSeats,seatLampOn,seatWorkTicket,platformSeatDetail,
      usesPlatform:()=>Boolean(platformSeats)})
  `,context);
  return {...api,seats,requests,warnings,events,scheduled};
}

test("云台四态、票号票题、缺席置灰、多席记日志",async()=>{
  const result = panel(JSON.stringify(platform));
  await result.refreshLiveSeats();
  assert.equal(result.usesPlatform(),true);
  assert.deepEqual(result.seats.slice(0,5).map(seat=>seat.tone),["run","wait","idle","unknown","unknown"]);
  assert.deepEqual(result.seats.map(result.seatLampOn),[true,false,false,false,false,false]);
  assert.equal(result.platformSeatDetail(result.seats[0]),"在干活 · T-1 · 核查收件");
  assert.equal(result.platformSeatDetail(result.seats[1]),"卡住");
  assert.equal(result.warnings[0][1][0].seat,"外部席");
  assert.deepEqual(result.requests,["./platform-state.json","./live.json"]);
  assert.deepEqual(result.events,[live.events]);
  assert.deepEqual(result.scheduled,[30000]);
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
