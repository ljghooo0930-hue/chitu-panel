// 朝堂区域表：谁能去哪。全场只此一处定义，所有动线（巡逻、护卫、递令、交货、取经呈报、狗）都按它查。
// 坐标：x 为横向（中线 0，米），z 为进深（越小越靠龙椅）。依据 1008 第四节、1012 第二节、1019 第三节。
import calibration from "./public/assets/court-hall-hd.calibration.json" with {type:"json"};

const {surfaces,layout}=calibration;
export const ZONE=Object.freeze({
  throneBack:surfaces.dais.fromZ,          // -5.96：御座区后界（龙椅一带 z<-5.96）
  daisFront:surfaces.dais.toZ,             // -4.84：御台前沿，也是台阶顶
  stairFoot:surfaces.steps.at(-1).toZ,     // -3.79：台阶脚
  centerStairHalf:calibration.stairHalfWidth, // 2.2：中线台阶半宽（只有这一段能上下）
  sideStairHalf:8.5,                       // 8.5：台阶实宽（1012 实测），±2.2～±8.5 是侧台阶
  platformHalf:11.5,                       // 御台两侧平台外缘
  carpetHalf:1.5,                          // 红毯半宽
  crossZ:-3.2,                             // 锦衣卫换边只走台阶前这条横道（z≥-3.2）
  postTread:[surfaces.steps[0].fromZ,surfaces.steps[0].toZ], // 宰相、纪委站位所在的那一级（第一级踏面）
  postReach:3.95                           // 站位外沿：宰相、纪委只在自己站位到中线台阶之间这一小段踏面上
});

// 角色分类
export const ROLES=Object.freeze({
  royal:["emperor","attendant"],          // 皇帝、两位侍从
  officer:["minister","discipline","hairui"],      // 宰相、纪委、海瑞（第二批第 6 条）
  courier:["courier"],                    // 捧奏折交货的人、递令的人
  patrol:["guard","escort"],              // 锦衣卫主将、护卫
  dog:["yorkie","schnauzer"],
  other:["pilgrim","salvage","historian"]
});
const kind=role=>Object.entries(ROLES).find(([,list])=>list.includes(role))?.[0] || "other";

// 实物：龙案、史官案、打捞队长桌。谁也不穿。工位桌由调用方按工位表传入。
export const FIXTURES=Object.freeze([
  {name:"龙案",minX:layout.desk.minX,maxX:layout.desk.maxX,minZ:layout.desk.back,maxZ:layout.desk.front},
  {name:"史官案",minX:-4.3,maxX:-3.0,minZ:-3.22,maxZ:-2.9},   // 案在史官身前，人坐在案后
  {name:"封驳案",minX:3.0,maxX:4.3,minZ:-3.22,maxZ:-2.9},     // 海瑞案：与史官案隔中线对称（第二批第 6 条），人坐案后
  {name:"打捞队长桌",minX:-8.2,maxX:-5.3,minZ:-3.22,maxZ:-2.85},
  {name:"取经经案",minX:-13.95,maxX:-12.35,minZ:-3.7,maxZ:-3.2}
]);
// 取经团队的经案与蒲团摆放位置（studio.js 照此画）。2026-12-03 布局改版：取经团队搬到打捞队左侧，经案随队搬。
export const PILGRIM_PROPS=Object.freeze({table:{x:-13.15,z:-3.45},cushion:{x:-12.85,z:-2.85}});

// 判一个脚点：返回违规原因（字符串），合规返回 null。
// moving 表示这一帧在走（站在原地不算「沿红毯走」）；along 表示这一步主要沿 z 方向走。
export function zoneViolation(role,x,z,{along=false,still=false,desks=[]}={}){
  const k=kind(role);
  const ax=Math.abs(x);
  if(z<ZONE.throneBack && ax<=ZONE.platformHalf && k!=="royal") return "进御座区";
  if(z>=ZONE.throneBack && z<ZONE.daisFront && ax<=ZONE.platformHalf && k!=="royal") return "上御台";
  if(z>=ZONE.daisFront && z<ZONE.stairFoot){
    if(ax>ZONE.centerStairHalf && ax<=ZONE.sideStairHalf){
      // 侧台阶全员禁走；唯一例外：宰相、纪委在自己站位那一级踏面上，站位到中线台阶之间。
      const onPostTread=z>=ZONE.postTread[0] && z<ZONE.postTread[1] && ax<=ZONE.postReach;
      if(!(k==="officer" && onPostTread) && k!=="royal") return "走侧台阶";
    } else if(ax<=ZONE.centerStairHalf){
      if(k==="patrol" || k==="dog" || k==="other") return "上中线台阶";
    }
  }
  // 红毯中线是交货动线：巡逻和跟着主将的约克夏只许横穿，不许沿红毯走；狗不许停在红毯上。
  if((k==="patrol" || k==="dog") && along && ax<=ZONE.carpetHalf && z>=ZONE.stairFoot) return "沿红毯走";
  if(k==="dog" && still && ax<=ZONE.carpetHalf && z>=ZONE.stairFoot) return "狗停在红毯上";
  for(const box of [...FIXTURES,...desks]){
    if(x>box.minX && x<box.maxX && z>box.minZ && z<box.maxZ) return "穿"+box.name;
  }
  return null;
}

// 按工位表算工位桌的占地（桌＋椅，人物坐在里面）。巡逻停在桌前 1.32 米，不进这块。
export function deskBoxes(seats,widthOf=()=>2.0){
  return seats.map(seat=>{
    const half=widthOf(seat)*.42;
    return {name:"工位桌 "+seat.name,minX:seat.x-half,maxX:seat.x+half,minZ:seat.z-.2,maxZ:seat.z+.6};
  });
}

// 逐帧计数器：浏览器里跑 10 分钟，跟测试里的模拟用同一个判法。
export function createZoneAudit(){
  const counts=new Map();
  const last=new Map();
  let frames=0, total=0;
  const samples=[];
  return {
    frame(){frames++;},
    check(id,role,x,z,options={}){
      const prior=last.get(id);
      const step=prior?Math.hypot(x-prior.x,z-prior.z):0;
      const along=Boolean(prior && step>1e-3 && Math.abs(z-prior.z)>Math.abs(x-prior.x)*1.5);
      last.set(id,{x,z});
      const reason=zoneViolation(role,x,z,{...options,along,still:Boolean(prior) && step<=1e-3});
      if(!reason) return null;
      total++;
      const key=id+"·"+reason;
      counts.set(key,(counts.get(key)||0)+1);
      if(samples.length<40) samples.push({id,role,reason,x:+x.toFixed(2),z:+z.toFixed(2),frame:frames});
      return reason;
    },
    report(){return {frames,violations:total,byKind:Object.fromEntries(counts),samples};}
  };
}

// 工位布局（原在 studio.js 里，挪到这里一处定义：浏览器画面和 10 分钟越界模拟用同一套坐标）。
export function courtSeats(groups,floorX=calibration.legacyFloorXScale){
  return groups.map(group=>({...group,x:group.x*floorX,width:group.width*floorX})).flatMap(group=>{
    let index=0;
    const rows=group.liveNames?.length?[group.liveNames.length]:group.rows;
    return rows.flatMap((rowSize,j)=>Array.from({length:rowSize},(_,i)=>{
      const ordinal=++index;
      const name=(group.names || group.liveNames)?.[ordinal-1] || group.prefix+ordinal;
      return {group,name,
        x:group.x+(i-(Math.max(...rows)-1)/2)*(rowSize===5 ? 2.77 : group.spacing ?? (group.depth<5 ? 2.21 : 2.47))*floorX,
        z:group.z+(j-(rows.length-1)/2)*(group.depth<5?1.64:2.05)+(group.depth<5?.27:.55),
        tone:"unknown",job:"",variant:(index+j)%3};
    }));
  });
}
