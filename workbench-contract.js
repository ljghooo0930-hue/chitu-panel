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
    "云端 Work Buddy":["qing-egret","清","文官六品","紫褐补服、白顶冠、鹭鸶补"],
    "唐伯虎":["tangbohu","明","文官三品","月白才子衫、黑布头巾、手持折扇"]
  });
  const dressAssets=([id])=>["active","rest"].map(pose=>"court-uniform-"+id+"-"+pose);
  const groups=Object.freeze([
    // work-new 补席（2026-12-05 线5审计问题 4）：东京组原六席没有它的工位，它一开工
    // 面板无处显。rows [3,3]→[4,3]、名单把 work-new 插在第一行末位、组心 x 同步
    // +1.235（半个席距）补偿网格居中——原六席坐标逐位不变（基线快照比对过），
    // work-new 落在第一行东头（-10.91, -1.435）。落位试过第二行东头：纪委巡查
    // 动线正穿那块桌占地（区域表模拟实测），故改第一行。名牌：唐池在魏徵后插入
    // 「张说」给 work-new，其余逐名不变（work4-new 仍狄仁杰、CO#1 仍张九龄）。
    {title:"日本 Claude",office:"中书省",engine:"Claude · Tokyo",x:-14.615,z:-.96,width:9.2,depth:6.1,rows:[4,3],
      names:["主会话","work3-new","work4","work-new","work4-new","work5","专席"],legacy:["t","日本 Cloud#"]},
    {title:"本地 Codex",x:-7.15,z:-.96,width:8.4,depth:6.1,rows:[3,3],spacing:2.21,prefix:"亲妈 ",legacy:["z","zz#","zz"]},
    {title:"小老婆队",office:"文思院",engine:"Codex · 小老婆",x:-7.15,z:5.08,width:8.4,depth:6.1,rows:[3,2],spacing:2.21,prefix:"小老婆队#"},
    {title:"云端 Work Buddy",x:-15.85,z:3.62,width:9.2,depth:2.62,rows:[],liveNames:["调度助理"]},
    {title:"美国 Codex",office:"集贤院",engine:"Codex · US",x:6.55,z:-2.31,width:8.4,depth:3.94,rows:[3,3],prefix:"CO#",legacy:["c","co"],plaqueDx:1.1,plaqueDy:0.55},
    {title:"小叶 Codex",x:15.85,z:-2.31,width:9.2,depth:3.94,rows:[3,3],prefix:"小叶 Codex#"},
    {title:"嘉豪 Codex",x:6.55,z:1.46,width:8.4,depth:3.94,rows:[3,3],prefix:"JH#",legacy:["j","嘉豪美国 Codex#"]},
    {title:"里昂 Codex",x:15.85,z:1.46,width:9.2,depth:3.94,rows:[3,3],prefix:"LEON#"},
    {title:"Muse",x:12.06,z:6.57,width:17.7,depth:5.55,rows:[5,5],prefix:"A",legacy:["缪斯#"]},
    // 唐伯虎（视觉总监，2026-12-05 老板亲点入殿）：一人一院。2026-12-05 老板在截图上亲手
    // 画圈改位：席位落位 x=19.28、z=-0.70——大殿东侧、里昂阵以东靠右柱的开阔地面，桌锚点
    // (19.28,-0.06) 压在老板红圈中心上。落位实测（与接线同口径）：不占任何现行组工位、桌框
    // 与任何桌不重叠；全席步行路线违规点 2 处＝基线原有的旧分配器老账（A2 擦 A1 桌角），
    // 本次零新增；清道夫全席路线 0 违规；站队新分配器口径下他的列位由官服定位（文班
    // rank 31），不随席位动。z 若再往南到 -0.56，清道夫去北侧工位的路线会被桌框堵死，
    // 故定点卡在 -0.70——红圈范围内最贴圈心又全过的点。
    // 名牌就是他本人——已按序加进明朝名臣池（见 officialsByDynasty，卡在明池第 23 位，
    // 前面各组占位一位不动）。
    {title:"唐伯虎",office:"画院",engine:"视觉总监",x:23.73,z:-0.97,width:2.4,depth:3.94,rows:[1],spacing:2.21,names:["唐伯虎"],persona:"tangbohu"}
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
    ["亲爹","主会话"],["work","主会话"],["work-new","work-new"],["work-temp-ruling","专席"],
    ["调度助理","调度助理"]
  ].forEach(([key,value])=>aliases.set(key,value));
  const seatFor=id=>typeof id==="string" ? aliases.get(id.toLowerCase()) || null : null;
  const calibrated=new Set(["court-royal-back","court-royal-stairs","court-royal-side","court-turns","court-attendant-red-stairs","court-attendant-white-stairs","court-attendant-red-dance","court-attendant-white-dance","court-handoff-side","court-handoff-back","court-handoff-front","court-guard-walk","court-guard-front","court-guard-back","court-guard-idle","court-emperor-walk","court-attendant-walk-left","court-attendant-walk-right","court-women-poses","court-emperor-poses","court-officer-poses","court-dance-steps","court-troupe-poses","court-sweeper-idle","court-sweeper-walk","court-sweeper-extract","court-sweeper-bag","court-sweeper-return","court-chief-idle","court-chief-inhale","court-chief-turn-page",...["唐","宋","明","清"].map(dynasty=>"court-handoff-official-"+dynasty+"-back"),"court-historian-back","court-historian-front","court-tangbohu-stand","court-hairui-read","court-hairui-mark"]);
  const assetFile=name=>name+(calibrated.has(name)?"-calibrated":"")+".webp";
  const assets=Object.freeze({file:assetFile,names:Object.freeze(["court-hall-hd","court-desk","court-rest","court-minister","court-guard","court-recovery","court-hound","court-historian","court-historian-back","court-historian-front","court-discipline","court-attendant-left","court-attendant-right","court-face-detail","court-empty-throne","court-emperor-poses","court-women-poses","court-officer-poses","court-yorkie-run","court-schnauzer-run","court-guard-walk","court-empty-desk","court-emperor-walk","court-attendant-walk-left","court-attendant-walk-right","court-embrace","court-dance-steps","court-yorkie-rest","court-schnauzer-rest","court-desk-on","court-salvage-table","court-lap-pair","court-stair-left","court-stair-right","court-guard-front","court-guard-back","court-guard-idle","court-women-stairs","court-schnauzer-clear","court-schnauzer-clear-run","court-yorkie-clear","court-troupe-poses","court-journey-tang","court-journey-zhu-seated","court-journey-sha","court-journey-sun","court-royal-back","court-royal-stairs","court-attendant-red-stairs","court-attendant-white-stairs","court-attendant-red-dance","court-attendant-white-dance","court-journey-tang-photo","court-journey-zhu-photo","court-journey-sha-photo","court-journey-sun-photo","court-desk-photo-0","court-desk-photo-1","court-desk-photo-2","court-desk-photo-3","court-desk-photo-4","court-desk-photo-5","court-handoff-side","court-handoff-back","court-handoff-front",...["唐","宋","明","清"].map(dynasty=>"court-walk-official-"+dynasty+"-side"),"court-royal-side","court-turns","court-clerk-pose-0","court-clerk-pose-1","court-clerk-pose-2","court-clerk-pose-3","court-duty-minister","court-duty-discipline","court-duty-historian-0","court-duty-historian-1","court-duty-salvage-0","court-duty-salvage-1","court-duty-salvage-home","court-sweeper-idle","court-sweeper-walk","court-sweeper-extract","court-sweeper-bag","court-sweeper-return","court-chief-idle","court-chief-inhale","court-chief-turn-page","court-hairui-read","court-hairui-mark","court-pilgrim-walk","court-duty-pilgrim-0-ready","court-duty-pilgrim-0-read","court-duty-pilgrim-1-ready","court-duty-pilgrim-1-read","court-duty-pilgrim-2-ready","court-duty-pilgrim-2-read","court-duty-pilgrim-3-ready","court-duty-pilgrim-3-read",...Array.from({length:8},(_,i)=>"court-journey-gesture-"+Math.floor(i/2)+"-"+i%2),"court-yorkie-run-front","court-yorkie-run-back","court-yorkie-idle-front","court-yorkie-idle-back","court-handoff-minister","court-pilgrim-table","court-pilgrim-cushion","court-tangbohu-stand","court-tangbohu-seated",...["唐","宋","明","清"].flatMap(dynasty=>["","-empty"].map(suffix=>"court-handoff-official-"+dynasty+suffix)),...Object.values(dressByTeam).flatMap(dressAssets)]),webgl:Object.freeze(["court-emperor-poses","court-women-poses","court-officer-poses","court-attendant-right",
  "court-emperor-walk","court-attendant-walk-left","court-attendant-walk-right","court-embrace",
  "court-dance-steps","court-lap-pair","court-stair-left","court-stair-right","court-women-stairs","court-troupe-poses","court-royal-back","court-royal-stairs","court-attendant-red-stairs","court-attendant-white-stairs","court-attendant-red-dance","court-attendant-white-dance","court-royal-side","court-turns"])});
  // Nameplates follow the dynasty of the assigned court dress.
  const officialsByDynasty=Object.freeze({
    唐:Object.freeze(["房玄龄","杜如晦","魏徵","张说","狄仁杰","姚崇","宋璟","张九龄","褚遂良","刘仁轨","陆贽","裴度","李德裕","韩愈","柳宗元"]),
    宋:Object.freeze(["范仲淹","包拯","欧阳修","韩琦","富弼","司马光","王安石","苏轼","赵普","寇准","文彦博","文天祥","李纲","张浚"]),
    明:Object.freeze(["张居正","严嵩","海瑞","于谦","王守仁","徐阶","高拱","夏言","李东阳","刘基","宋濂","李善长","杨士奇","杨荣","杨溥","夏原吉","商辂","王鏊","戚继光","胡宗宪","孙承宗","史可法","唐伯虎","徐光启","申时行"]),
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
