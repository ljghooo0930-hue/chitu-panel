// 示例数据：只在示例模式（CHITU_DEMO=1）或离线预览里用，页面上会标「示例数据」。
// 所有时刻按调用时的「现在」现算，保证「今天干成」「卡了多久」这类数在任何时候打开都成立。
(function () {
  const contract=typeof module==="object" && module.exports ? require("./workbench-contract.js") : window.chituContract;
  const MIN=60000;
  const iso=ms=>new Date(ms).toISOString();
  const beijing=ms=>new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Shanghai",year:"numeric",month:"2-digit",day:"2-digit",
    hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(ms);
  function dayStart(now){
    const [date]=beijing(now).split(" ");
    return Date.parse(date+"T00:00:00+08:00");
  }
  const lines=[];
  function ref(text){
    lines.push(text);
    const line=lines.length;
    return {book:"示例台账",line,url:"/demo-ledger#L"+line};
  }
  // 九件在干的活：席位、活名、开工多久（分钟）、进度。
  const work=[
    ["work4","全量门复核",55,[8,14]],["work5","发布门",82,[12,14]],["CO#2","准备合入回执",24,[2,5]],
    ["亲妈 3","核对发布清单",41,[3,6]],["小老婆队#4","跟进工单反馈",17,[1,4]],["小叶 Codex#3","检查合入差异",66,[4,7]],
    ["JH#2","复核数字人交付",131,[5,6]],["LEON#1","跟进接口核查",9,[1,5]],["A4","核对等待登记",33,[2,3]]
  ];
  const roleTasks={
    "老板":["running","看首页",null],"主聊天（幕僚）":["running","整理现场进展",null],"东京（世外高人）":["running","全量门复核",null],
    "宰相":["running","协调合入队列",null],"纪委":["blocked","终验凭据核对","等全量门回执"],"锦衣卫":["running","检查派单登记",null],
    "哮天犬":["running","巡查东京会话",null],"打捞队":["running","打捞队 · 归集产出",null],"大丰收":["running","核对待回执任务",null],
    "各部工坊（各干活线）":["running","执行回归检查",null],"朝堂大会":["idle","暂无会议",null],"清道夫":["idle","整理已结记录",null],
    "史官":["running","记录本轮裁定",null]
  };
  function build(now=Date.now()){
    lines.length=0;
    const today=dayStart(now);
    const elapsedToday=now-today;
    const section=(data,head,maxAge=60)=>({state:"ok",updatedAt:iso(now-8000),maxAge,data,ref:ref(head),audit:ref(head+" · 出处")});
    const roles=contract.roles.map((name,i)=>{
      const [state,task,blocker]=roleTasks[name] || ["idle","暂无记录",null];
      return {name,state,task,blocker,activityAt:iso(now-(state==="blocked"?47:6+i)*MIN),activityBasis:null,updatedAt:iso(now-8000),
        ref:ref("岗位 · "+name+" · "+task)};
    });
    // 今天干成的件：按今天已过的时长等分布点；昨天的件分布在昨天全天，「昨天同时刻」只数其中早于同一钟点的。
    const todayDone=[["候选 A · 2.7.2 发布清单终验",.18],["候选 D · 数字人接线回归",.46],["候选 E · 注册表补别名",.71],
      ["候选 F · 首页时间轴",.9]].map(([title,f])=>[title,today+elapsedToday*f]);
    const yesterdayDone=[["昨 · 回执归档",.12],["昨 · 全量门 1036",.29],["昨 · 发布门 1040",.55],["昨 · 名册核对",.8]]
      .map(([title,f])=>[title,today-86400000+86400000*f]);
    const release=[...todayDone,...yesterdayDone].map(([title,at],i)=>{
      const r=ref("发布链 · "+title+" · 终验通过");
      return {id:"R"+(i+1),title,stage:"已部署",accepted:true,finalRef:r,finalAt:iso(at),
        evidence:{merge:r,fullGate:r,releaseGate:r,deployment:r},awaiting:false,ref:r};
    }).filter(row=>Date.parse(row.finalAt)<=now);
    release.push({id:"R9",title:"候选 B · 合入回执补件",stage:"已部署",accepted:false,finalRef:null,finalAt:null,evidence:{},awaiting:true,ref:ref("发布链 · 候选 B · 待终验")},
      {id:"R10",title:"候选 C · 发布门",stage:"跑门",accepted:false,finalRef:null,finalAt:null,evidence:{},awaiting:false,ref:ref("发布链 · 候选 C · 跑门")});
    const waiting=[
      {id:"W-1",title:"等全量门回执",owner:"纪委",since:iso(now-36*MIN),dueAt:iso(now-6*MIN),level:2},
      {id:"W-2",title:"等预合结果",owner:"宰相",since:iso(now-11*MIN),dueAt:iso(now+4*MIN),level:1},
      {id:"W-3",title:"等老板二选一：衙署名其余六队",owner:"老板",since:iso(now-163*MIN),dueAt:iso(now-133*MIN),level:3}
    ].map(row=>({...row,ref:ref("等待 · "+row.id+" · "+row.title),resolved:false,resolution:null,exempt:false,clock:""}));
    const operations={readAt:iso(now),demo:true,roles:contract.roles,refreshSeconds:30,memoryThresholdsMiB:[1536,800,400],sections:{
      roles:section(roles,"岗位台账"),
      sessions:section([{name:"主会话",state:"alive"},{name:"work4",state:"alive"},{name:"work5",state:"alive"},{name:"work4-new",state:"dead"}]
        .map(row=>({...row,updatedAt:iso(now-(row.state==="dead"?25*MIN:8000)),ref:ref("会话 · "+row.name+" · "+row.state)})),"东京会话"),
      memory:section({availableMiB:1820,tier:0,updatedAt:iso(now-20000),ref:ref("mem_avail=1908408320；mem_tier=0")},"东京量数",120),
      gates:section([{name:"全量检查门",ref:ref("在跑检查门 · 全量检查门")},{name:"发布门",ref:ref("在跑检查门 · 发布门")}],"机器关登记"),
      waiting:section(waiting,"等待登记"),
      release:section(release,"发布队列")
    }};
    const order=new Map(work.map(([seat,name])=>[seat,name]));
    const slots=contract.roster.map(seat=>order.has(seat.id) ? {id:seat.id,seat:seat.id,tone:"run",status:"在跑",order:order.get(seat.id)}
      : seat.id==="work4-new" ? {id:seat.id,seat:seat.id,tone:"late",status:"已下线",order:""}
      : seat.id==="CO#5" ? {id:seat.id,seat:seat.id,tone:"wait",status:"卡住",order:"等纪委终验"}
      : {id:seat.id,seat:seat.id,tone:"idle",status:"空闲",order:""});
    const running=work.map(([seat,name,minutes,progress],i)=>({id:"D"+(i+1),name,slot:seat,status:"在跑",phase:"running",
      echo:{state:"进度 "+progress.join("/"),progress,dispatch:beijing(now-(minutes+3)*MIN),accepted:"收到",started:beijing(now-minutes*MIN),delivered:""}}));
    const pending=[...running,{id:"D10",name:"复核交付目录",slot:"",status:"等放行",phase:"pending"},
      {id:"D11",name:"整理名册衙署名",slot:"",status:"等分工",phase:"pending"}];
    const src=name=>({name,state:"ok",updatedAt:beijing(now-60000)});
    const workbench={demo:true,readAt:beijing(now),refreshSeconds:30,
      sources:{ledger:src("示例派单台账"),echo:src("示例回音表"),alerts:src("示例超时账"),slots:src("示例槽位账"),registry:src("示例机器关登记"),duplicates:src("示例重复待裁")},
      counts:{pending:pending.length,running:running.length,alerts:2,duplicates:0},
      countAudits:{pending:ref("待办集"),running:ref("在办"),alerts:ref("超时账"),duplicates:ref("重复待裁")},
      pending,running,alerts:[{name:"等全量门回执",time:beijing(now-6*MIN),reason:"等待逾期",level:"二级"},{name:"等老板二选一",time:beijing(now-133*MIN),reason:"等待逾期",level:"三级"}],
      registry:[{name:"核查回执",line:"东京",kind:"看守登记",at:beijing(now-40*MIN)}],duplicates:[],
      deliveryReceipts:[],slots,unpaired:[]};
    return {operations,workbench,ledgerLines:lines.slice()};
  }
  const api={build,dayStart};
  if (typeof module==="object" && module.exports) module.exports=api;
  else window.chituDemo=api;
})();
