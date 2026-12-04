(function () {
  const registry=typeof module==="object" && module.exports ? require("./roles.json") : window.chituRoleRegistry;
  const roles=Object.freeze(registry.map(role=>role.name));
  const roleNames=new Map(registry.flatMap(role=>[role.name,...role.aliases].map(alias=>[alias,role.name])));
  const roleFor=value=>roleNames.get(value) || null;
  const events = Object.freeze({office:"chitu:office", officeRoles:"chitu:office-roles"});
  const dressByTeam=Object.freeze({
    "日本 Claude":["tang-purple","唐","文官三品","紫色圆领袍、短脚幞头"],
    "美国 Codex":["tang-green","唐","文官六品","深绿圆领袍、软脚幞头"],
    "嘉豪 Codex":["song-red","宋","文官五品","朱红大袖公服、展脚幞头"],
    "小老婆队":["song-blue","宋","文官八品","青色大袖公服、直脚幞头"],
    "本地 Codex":["ming-crane","明","文官一品","绛红圆领官袍、乌纱帽、仙鹤补"],
    "里昂 Codex":["ming-goose","明","文官四品","石蓝圆领官袍、乌纱帽、云雁补"],
    "Muse":["ming-egret","明","文官六品","墨绿圆领官袍、乌纱帽、鹭鸶补"],
    "小叶 Codex":["qing-crane","清","文官一品","深蓝补服、红顶朝冠、仙鹤补"],
    "云端 Work Buddy":["qing-egret","清","文官六品","紫褐补服、白顶冠、鹭鸶补"]
  });
  const dressAssets=([id])=>["active","rest"].map(pose=>"court-uniform-"+id+"-"+pose);
  const groups=Object.freeze([
    {title:"日本 Claude",office:"中书省",engine:"Claude · Tokyo",x:-15.85,z:-.96,width:9.2,depth:6.1,rows:[3,3],
      names:["主会话","work3-new","work4","work4-new","work5","专席"],legacy:["t","日本 Cloud#"]},
    {title:"本地 Codex",x:-7.15,z:-.96,width:8.4,depth:6.1,rows:[3,3],spacing:2.21,prefix:"亲妈 ",legacy:["z","zz#","zz"]},
    {title:"小老婆队",office:"文思院",engine:"Codex · 小老婆",x:-7.15,z:5.08,width:8.4,depth:6.1,rows:[3,2],spacing:2.21,prefix:"小老婆队#"},
    {title:"云端 Work Buddy",x:-15.85,z:3.62,width:9.2,depth:2.62,rows:[],liveNames:["调度助理"]},
    {title:"美国 Codex",office:"集贤院",engine:"Codex · US",x:6.55,z:-2.31,width:8.4,depth:3.94,rows:[3,3],prefix:"CO#",legacy:["c","co"]},
    {title:"小叶 Codex",x:15.85,z:-2.31,width:9.2,depth:3.94,rows:[3,3],prefix:"小叶 Codex#"},
    {title:"嘉豪 Codex",x:6.55,z:1.46,width:8.4,depth:3.94,rows:[3,3],prefix:"JH#",legacy:["j","嘉豪美国 Codex#"]},
    {title:"里昂 Codex",x:15.85,z:1.46,width:9.2,depth:3.94,rows:[3,3],prefix:"LEON#"},
    {title:"Muse",x:12.06,z:6.57,width:17.7,depth:5.55,rows:[5,5],prefix:"A",legacy:["缪斯#"]}
  ].map(group=>Object.freeze({...group,dress:Object.freeze(dressByTeam[group.title])})));
  const roster=Object.freeze(groups.flatMap(group=>Array.from({length:group.rows.reduce((sum,row)=>sum+row,0)},(_,i)=>{
    const ordinal=i+1;
    return Object.freeze({
      id:group.names?.[i] || group.prefix+ordinal,
      keys:[group.title+"#"+ordinal,...(group.legacy || []).map(prefix=>prefix+ordinal)]
    });
  })));
  const examRoom=Object.freeze({title:"Work Buddy 考场",seat:"考试位",keys:Object.freeze(["w1","wb#1","考试位"])});
  const aliases=new Map(examRoom.keys.map(key=>[key,examRoom.seat]));
  for (const seat of roster) {
    for (const key of [seat.id,...seat.keys]) aliases.set(key.toLowerCase(),seat.id);
  }
  [
    ["亲爹","主会话"],["work","主会话"],["work-temp-ruling","专席"],
    ["调度助理","调度助理"]
  ].forEach(([key,value])=>aliases.set(key,value));
  const seatFor=id=>typeof id==="string" ? aliases.get(id.toLowerCase()) || null : null;
  const calibratedSprites=Object.freeze([
    "court-chief-idle",
    "court-chief-inhale",
    "court-chief-turn-page",
    "court-runner-handoff",
    "court-salute-bow-ready",
    "court-rest-neck-ready",
    "court-rest-neck-recover",
    "court-rest-tea",
    "court-rest-tea-ready",
    "court-rest-tea-recover",
    "court-rest-wrists",
    "court-rest-wrists-ready",
    "court-rest-wrists-recover",
    "court-rest-yawn",
    "court-rest-yawn-ready",
    "court-rest-yawn-recover",
    "court-rest-neck",
    "court-rest-back-tap",
    "court-rest-back-tap-ready",
    "court-rest-back-tap-recover",
    "court-rest-stretch-ready",
    "court-rest-stretch-recover",
    "court-model-qipao-leave-line",
    "court-model-qipao-approach",
    "court-model-qipao-return",
    "court-sweeper-idle",
    "court-sweeper-walk",
    "court-sweeper-extract",
    "court-sweeper-bag",
    "court-sweeper-return",
    "court-hairui-read",
    "court-hairui-mark",
    "court-hairui-return-dossier",
    "court-runner-run-a",
    "court-runner-run-b",
    "court-runner-return",
    "court-salute-bow",
    "court-salute-bow-rise",
    "court-salute-kowtow-lower",
    "court-salute-kowtow",
    "court-salute-kowtow-rise",
    "court-model-qipao-kneel",
    "court-model-qipao-crawl",
    "court-model-qipao-rise",
    "court-worker-base",
    "court-worker-startle",
    "court-rest-stretch",
    "court-model-black-high-slit-leave-line",
    "court-model-black-high-slit-approach",
    "court-model-black-high-slit-return",
    "court-model-black-high-slit-kneel",
    "court-model-black-high-slit-crawl",
    "court-model-black-high-slit-rise",
    "court-model-burgundy-velvet-leave-line",
    "court-model-burgundy-velvet-approach",
    "court-model-burgundy-velvet-return",
    "court-model-burgundy-velvet-kneel",
    "court-model-burgundy-velvet-crawl",
    "court-model-burgundy-velvet-rise",
    "court-model-flight-attendant-leave-line",
    "court-model-flight-attendant-approach",
    "court-model-flight-attendant-return",
    "court-model-flight-attendant-kneel",
    "court-model-flight-attendant-crawl",
    "court-model-flight-attendant-rise",
    "court-model-maid-leave-line",
    "court-model-maid-approach",
    "court-model-maid-return",
    "court-model-maid-kneel",
    "court-model-maid-crawl",
    "court-model-maid-rise",
    "court-model-nurse-leave-line",
    "court-model-nurse-approach",
    "court-model-nurse-return",
    "court-model-nurse-kneel",
    "court-model-nurse-crawl",
    "court-model-nurse-rise",
    "court-model-ol-leave-line",
    "court-model-ol-approach",
    "court-model-ol-return",
    "court-model-ol-kneel",
    "court-model-ol-crawl",
    "court-model-ol-rise",
    "court-model-satsuki-nao-leave-line",
    "court-model-satsuki-nao-approach",
    "court-model-satsuki-nao-return",
    "court-model-satsuki-nao-kneel",
    "court-model-satsuki-nao-crawl",
    "court-model-satsuki-nao-rise",
    "court-model-yang-mi-leave-line",
    "court-model-yang-mi-approach",
    "court-model-yang-mi-return",
    "court-model-yang-mi-kneel",
    "court-model-yang-mi-crawl",
    "court-model-yang-mi-rise",
    "court-model-boyfriend-shirt-leave-line",
    "court-model-boyfriend-shirt-approach",
    "court-model-boyfriend-shirt-return",
    "court-model-boyfriend-shirt-kneel",
    "court-model-boyfriend-shirt-crawl",
    "court-model-boyfriend-shirt-rise",
  ]);
  const calibrated=new Set([...calibratedSprites,"court-royal-back","court-royal-stairs","court-royal-side","court-turns","court-attendant-red-stairs","court-attendant-white-stairs","court-attendant-red-dance","court-attendant-white-dance","court-handoff-side","court-handoff-back","court-handoff-front","court-guard-walk","court-guard-front","court-guard-back","court-guard-idle","court-emperor-walk","court-attendant-walk-left","court-attendant-walk-right","court-women-poses","court-emperor-poses","court-officer-poses","court-dance-steps","court-troupe-poses"]);
  const assetFile=name=>name+(calibrated.has(name)?"-calibrated":"")+".webp";
  const assets=Object.freeze({file:assetFile,names:Object.freeze([...calibratedSprites,"court-hall-hd","court-desk","court-rest","court-minister","court-guard","court-recovery","court-hound","court-historian","court-discipline","court-attendant-left","court-attendant-right","court-face-detail","court-empty-throne","court-emperor-poses","court-women-poses","court-officer-poses","court-yorkie-run","court-schnauzer-run","court-guard-walk","court-empty-desk","court-emperor-walk","court-attendant-walk-left","court-attendant-walk-right","court-embrace","court-dance-steps","court-yorkie-rest","court-schnauzer-rest","court-desk-on","court-salvage-table","court-lap-pair","court-stair-left","court-stair-right","court-guard-front","court-guard-back","court-guard-idle","court-women-stairs","court-schnauzer-clear","court-schnauzer-clear-run","court-yorkie-clear","court-troupe-poses","court-journey-tang","court-journey-zhu-seated","court-journey-sha","court-journey-sun","court-royal-back","court-royal-stairs","court-attendant-red-stairs","court-attendant-white-stairs","court-attendant-red-dance","court-attendant-white-dance","court-journey-tang-photo","court-journey-zhu-photo","court-journey-sha-photo","court-journey-sun-photo","court-desk-photo-0","court-desk-photo-1","court-desk-photo-2","court-desk-photo-3","court-desk-photo-4","court-desk-photo-5","court-handoff-side","court-handoff-back","court-handoff-front","court-royal-side","court-turns","court-clerk-pose-0","court-clerk-pose-1","court-clerk-pose-2","court-clerk-pose-3","court-duty-minister","court-duty-discipline","court-duty-historian-0","court-duty-historian-1","court-duty-salvage-0","court-duty-salvage-1","court-duty-salvage-home","court-pilgrim-walk","court-duty-pilgrim-0-ready","court-duty-pilgrim-0-read","court-duty-pilgrim-1-ready","court-duty-pilgrim-1-read","court-duty-pilgrim-2-ready","court-duty-pilgrim-2-read","court-duty-pilgrim-3-ready","court-duty-pilgrim-3-read",...Array.from({length:8},(_,i)=>"court-journey-gesture-"+Math.floor(i/2)+"-"+i%2),"court-yorkie-run-front","court-yorkie-run-back","court-yorkie-idle-front","court-yorkie-idle-back","court-handoff-minister","court-pilgrim-table","court-pilgrim-cushion",...["唐","宋","明","清"].flatMap(dynasty=>["","-empty"].map(suffix=>"court-handoff-official-"+dynasty+suffix)),...Object.values(dressByTeam).flatMap(dressAssets)]),webgl:Object.freeze(["court-emperor-poses","court-women-poses","court-officer-poses","court-attendant-right",
  "court-emperor-walk","court-attendant-walk-left","court-attendant-walk-right","court-embrace",
  "court-dance-steps","court-lap-pair","court-stair-left","court-stair-right","court-women-stairs","court-troupe-poses","court-royal-back","court-royal-stairs","court-attendant-red-stairs","court-attendant-white-stairs","court-attendant-red-dance","court-attendant-white-dance","court-royal-side","court-turns"])});
  // Nameplates follow the dynasty of the assigned court dress.
  const officialsByDynasty=Object.freeze({
    唐:Object.freeze(["房玄龄","杜如晦","魏徵","狄仁杰","姚崇","宋璟","张九龄","褚遂良","刘仁轨","陆贽","裴度","李德裕","韩愈","柳宗元"]),
    宋:Object.freeze(["范仲淹","包拯","欧阳修","韩琦","富弼","司马光","王安石","苏轼","赵普","寇准","文彦博","文天祥","李纲","张浚"]),
    明:Object.freeze(["张居正","严嵩","海瑞","于谦","王守仁","徐阶","高拱","夏言","李东阳","刘基","宋濂","李善长","杨士奇","杨荣","杨溥","夏原吉","商辂","王鏊","戚继光","胡宗宪","孙承宗","史可法","徐光启","申时行"]),
    清:Object.freeze(["张廷玉","刘统勋","纪昀","林则徐","曾国藩","左宗棠","李鸿章","鄂尔泰","于成龙"])
  });
  const nextOfficial=new Map();
  const nameplates=new Map();
  for(const group of groups){
    const dynasty=group.dress[1];
    const pool=officialsByDynasty[dynasty];
    const count=group.liveNames?.length || group.rows.reduce((sum,row)=>sum+row,0);
    for(let i=0;i<count;i++){
      const id=group.liveNames?.[i] || group.names?.[i] || group.prefix+(i+1);
      const index=nextOfficial.get(dynasty) || 0;
      if(!pool[index])throw new RangeError("朝代名臣名录席位不足 "+dynasty);
      nameplates.set(id,pool[index]);
      nextOfficial.set(dynasty,index+1);
    }
  }
  const courtName=id=>nameplates.get(id);
  const contract=Object.freeze({roles,roleFor,events,groups,roster,seatFor,assets,examRoom,officialsByDynasty,courtName,dressAssets});
  if (typeof module === "object" && module.exports) module.exports = contract;
  else window.chituContract = contract;
})();
