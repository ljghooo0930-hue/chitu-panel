(() => {
  const root=document.getElementById("watchdesk");
  const wall=root.querySelector(".office-wall");
  const screenMode=document.body.classList.contains("screen-page");
  const stage=wall.querySelector(".office-wall-stage");
  const canvas=stage.querySelector("canvas");
  const ctx=canvas.getContext("2d");
  const routes=stage.querySelector(".office-routes");
  const traffic=routes.getContext("2d");
  const positions=wall.querySelector(".office-hotspots");
  const tip=wall.querySelector("[data-seat-tip]");
  const tipPointer=wall.querySelector("[data-seat-pointer]");
  let workingCount=null,latestCouncilModel=null;
  const officeChatter=window.courtWorkerMotion?.createOfficeChatter?.();
  const live=wall.querySelector(".office-live");
  const seatName=tip.querySelector("[data-seat-name]");
  const seatState=tip.querySelector("[data-seat-status]");
  const seatJob=tip.querySelector("[data-seat-job]");
  const seatQueue=tip.querySelector("[data-seat-queue]");
  const seatDress=tip.querySelector("[data-seat-dress]");
  const seatTeam=tip.querySelector("[data-seat-team]");
  const seatRef=tip.querySelector("[data-seat-ref]");
  const fullscreenButton=wall.querySelector('[data-camera="fullscreen"]');
  const reducedMotion=matchMedia("(prefers-reduced-motion: reduce)");
  const colors={run:"#6af4cd",idle:"#a6b9d1",wait:"#c49afc",late:"#ff829f",unknown:"#a6b9d1"};
  const seatLabels={run:"在干",idle:"空闲",wait:"等待",late:"异常",unknown:"未确认"};
  const folkStyles=["folk-ash","folk-indigo","folk-ochre","folk-olive"];
  const kneelAssets=["唐","宋","明","清",...folkStyles].map(dynasty=>"court-kneel-official-"+dynasty);
  const motionAssets=["court-royal-back","court-royal-side","court-royal-stairs","court-attendant-red-stairs","court-attendant-white-stairs"].map(name=>name+"-round2");
  const studioAssets=[...kneelAssets,...motionAssets,...window.chituContract.assets.names,"court-duty-historian-seated-0","court-duty-historian-seated-1","court-hairui-workstation-read","court-hairui-workstation-mark","court-chief-walk-side",...folkStyles.flatMap(style=>
    ["active","rest"].map(pose=>"court-uniform-"+style+"-"+pose))];
  const scene=window.courtSceneCalibration;
  const room={
    widthM:scene.size.width,depthM:scene.size.depth,heightM:scene.size.height,
    workstationWideM:scene.workstation.wide,workstationNarrowM:scene.workstation.narrow,
    depthProjection:scene.depthProjection,standingProjection:scene.standingProjection,
    farScale:scene.farScale,nearScale:scene.nearScale
  };
  const control=scene.wallDesk;
  const overview={x:0,z:0,width:room.widthM,depth:room.depthM*room.depthProjection};

  const faceCrop=scene.faceCrop;
  // 殿梁、御座和下方地面始终采用同一张图及同一投影。
  const artHallTop=.125, mainHallFraction=.59;
  const roofSpace=overview.depth*artHallTop/mainHallFraction;
  const sideSpace=overview.width*.12;
  const lowerSpace=overview.depth*((1-artHallTop)/mainHallFraction-1);
  const continuousHall=new Image();
  continuousHall.addEventListener("load",requestDraw);
  continuousHall.src="./assets/court-hall-panorama.webp";
  const annexes=[...wall.querySelectorAll("[data-court-annex]")];
  const annexPoints={left:{x:-overview.width*.465,z:-.4},right:{x:overview.width*.465,z:-.4}};

  function depthScale(z) {
    const distanceFromDaisM=(z+overview.depth/2)/room.depthProjection;
    return polynomial(room.farScale,room.nearScale,clamp(distanceFromDaisM/room.depthM,0,1));
  }
  const initial=()=>({zoom:1,target:null});
  const pendingImages=new WeakMap();
  function deferredImage(url,label){
    const image=new Image();
    if(label==="high")image.fetchPriority="high";
    image.addEventListener("load",requestDraw);
    pendingImages.set(image,url);
    return image;
  }
  function imageReady(image){
    const url=pendingImages.get(image);
    if(url){
      pendingImages.delete(image);
      image.src=window.chituPreviewAtlases?.[url] || url;
    }
    return Boolean(image?.naturalWidth);
  }
  const pictureByName=new Map(studioAssets.map(name=>[
    name,deferredImage("./assets/"+window.chituContract.assets.file(name),
      /^(?:court-(?:emperor-poses|women-poses|minister|discipline|clerk-pose-0|hairui-workstation-read))$/.test(name)?"high":undefined)
  ]));
  const asset=name=>pictureByName.get(name);
  const hall=asset("court-hall-hd");
  const station=asset("court-desk");
  const resting=asset("court-rest");
  const minister=asset("court-minister");
  const guard=asset("court-guard");
  const recovery=asset("court-recovery");
  const hound=asset("court-hound");
  const historian=asset("court-historian");
  const discipline=asset("court-discipline");
  const leftAttendant=asset("court-attendant-left");
  const rightAttendant=asset("court-attendant-right");
  const faceDetail=asset("court-face-detail");
  const emptyThrone=asset("court-empty-throne");
  const emperorPoses=asset("court-emperor-poses");
  const womenPoses=asset("court-women-poses");
  const officerPoses=asset("court-officer-poses");
  const yorkieRun=asset("court-yorkie-run");
  const schnauzerRun=asset("court-schnauzer-run");
  const guardWalk=asset("court-guard-walk");
  const emptyDesk=asset("court-empty-desk");
  const emperorWalk=asset("court-emperor-walk");
  const leftWalk=asset("court-attendant-walk-left");
  const rightWalk=asset("court-attendant-walk-right");
  const embracePose=asset("court-embrace");
  const danceSteps=asset("court-dance-steps");
  const yorkieRest=asset("court-yorkie-rest");
  const schnauzerRest=asset("court-schnauzer-rest");
  const deskOn=asset("court-desk-on");
  const salvageTable=asset("court-salvage-table");
  const lapPair=asset("court-lap-pair");
  const stairLeft=asset("court-stair-left");
  const stairRight=asset("court-stair-right");
  const guardFront=asset("court-guard-front");
  const guardBack=asset("court-guard-back");
  const guardIdle=asset("court-guard-idle");
  const womenStairs=asset("court-women-stairs");
  const schnauzerClear=asset("court-schnauzer-clear");
  const schnauzerClearRun=asset("court-schnauzer-clear-run");
  const yorkieClear=asset("court-yorkie-clear");
  const troupePoses=asset("court-troupe-poses");
  const journeyTang=asset("court-journey-tang");
  const journeyZhu=asset("court-journey-zhu-seated");
  const journeySha=asset("court-journey-sha");
  const journeySun=asset("court-journey-sun");
  const desks=Array.from({length:6},(_,index)=>asset("court-desk-photo-"+index));
  const walkSheet={front:asset("court-handoff-front"),back:asset("court-handoff-back"),right:asset("court-handoff-side"),left:asset("court-handoff-side")};
  // 变色 Bug 主修（2026-12-05）：工位人物走动改按本朝代官服选行走帧条，不再全员共用棕褐交货官。
  // 资产只有 side 条：front/back 腿段也用本朝代 side 条——颜色身份全程一致优先于走向侧正；
  // 本朝代条未就绪（无此朝代/图未加载）时退回共用 walkSheet，不让人消失。
  const dynastyWalkSheet=dynasty=>{
    const side=dynasty && asset("court-walk-official-"+dynasty+"-side");
    if(!imageReady(side))return walkSheet;
    return {front:side,back:side,right:side,left:side};
  };
  const walkImage=(dynasty,direction)=>{
    const sheet=dynastyWalkSheet(dynasty);
    return sheet[direction==="left"?"right":direction] || sheet.right;
  };
  // 变色 Bug 次修（2026-12-05）：工位来源人物走动态补回座位同档滤镜（与 drawFurniture 同式），
  // 消除起步/落座瞬间的明暗饱和断层。开关隔离：只有工位来源的调用点显式传 style.tint 才生效，
  // tint 只由 seatTintOf 按本人座位 variant/tone 生成；共用 roleSprite 的护卫/侍从等永不传、永不受染。
  // 关法：SEAT_WALK_TINT 置 false 即全员回裸画。
  const SEAT_WALK_TINT=true;
  const seatTintOf=person=>{
    if(!SEAT_WALK_TINT || !person)return undefined;
    let filter=["none","brightness(0.87) saturate(0.86)","brightness(1.12) saturate(0.93)"][person.variant ?? 0];
    if(!screenMode && person.tone==="idle")
      filter=(filter==="none"?"":filter+" ")+"brightness(0.68) saturate(0.75)";
    return filter;
  };
  // 行走图按人（老板 2026-12-05 硬规矩：走路时衣服不许换来换去）：工位的人走动
  // 必须穿本人那身衣服——有朝代官服的用本朝代行走条（以本人站立图为底版补的
  // 行走帧、衣色已逐帧对回）；行走条没加载到时退本人站立图静帧（同衣同人），
  // 不许中途换成通用行走条里的陌生人。通用条只留给本来就穿它的专职角色（跑腿等）。
  const dynastyWalkImage=(dynasty,direction,fallbackFigure)=>{
    const side=dynasty && asset("court-walk-official-"+dynasty+"-side");
    if(imageReady(side))return {image:side,frames:4};
    if(imageReady(fallbackFigure))return {image:fallbackFigure,frames:1};
    return {image:walkSheet[direction==="left"?"right":direction] || walkSheet.right,frames:4};
  };
  let court3D;
  const createAnimation=()=>{
    const images={emperor:emperorPoses,women:womenPoses,officers:officerPoses,right:rightAttendant,walk:emperorWalk,walkLeft:leftWalk,walkRight:rightWalk,embrace:embracePose,dance:danceSteps,lapPair,stair:stairLeft,stairRight,stairsBoth:womenStairs,troupe:troupePoses,
      royalBack:asset("court-royal-back-round2"),royalStairs:asset("court-royal-stairs-round2"),
      redStairs:asset("court-attendant-red-stairs-round2"),whiteStairs:asset("court-attendant-white-stairs-round2"),
      redDance:asset("court-attendant-red-dance"),whiteDance:asset("court-attendant-white-dance"),
      royalSide:asset("court-royal-side-round2"),turns:asset("court-turns")};
    // The animation requests each sheet when it samples that pose.
    const sheets={};
    for(const [name,image] of Object.entries(images)){
      Object.defineProperty(sheets,name,{get:()=>imageReady(image)?image:undefined});
    }
    return window.createCourtAnimation?.(sheets);
  };
  const openingCast=[emptyThrone,emperorPoses,womenPoses,rightAttendant];
  const hasCourt3D=()=>court3D && openingCast.every(image=>image.naturalWidth);
  const profiles=window.courtBodyProfiles;
  const {groups:registeredGroups,seatFor,courtName}=window.chituContract;
  const floorX=scene.legacyFloorXScale;
  // 工位布局与 10 分钟越界模拟同一处定义（court-zones.mjs）。
  const seats=window.courtZones.courtSeats(registeredGroups,floorX);
  // 合同补席（extraSeats，如东京组 work-new）：网格外手定位的常设席位，在页面席位表
  // 里按合同声明落位（dx/dz 相对组心，x 按 floorX 缩放、z 不缩放，与网格口径一致）。
  // 不进 courtSeats 网格表：那张表的序号被区域模拟的在跑抽样口径钉死，补席只追加
  // 在页面席位表末尾，网格席位坐标与次序一字不动。组对象取网格席位上那一份，
  // 保证 groupDeck 数席、分组归属与网格席位同源。
  for(const group of registeredGroups){
    for(const extra of group.extraSeats || []){
      const host=seats.find(seat=>seat.group.title===group.title);
      if(!host) continue;
      seats.push({group:host.group,name:extra.name,
        x:host.group.x+extra.dx*floorX,z:group.z+extra.dz,
        tone:"unknown",job:"",variant:0});
    }
  }
  const artSeat=seats.find(seat=>seat.group.persona==="tangbohu");
  if(artSeat)artSeat.x=Math.min(artSeat.x,17.25);
  const groups=[...new Set(seats.map(seat=>seat.group))];
  const officerPosts=window.courtOfficerPosts;
  // 2026-12-03 布局改版（老板 18:16 令）：取经团队搬到打捞队左侧（原左下位置让给张小龙团队）。
  const journey={title:"取经团队",x:-11.9,z:-2.6,width:5.6,depth:3.4,rows:[4]};
  const pilgrims=[
    {image:asset("court-journey-tang-photo"),x:-11.55,z:-3.35},
    {image:asset("court-journey-zhu-photo"),x:-11.15,z:-1.85,seated:true},
    {image:asset("court-journey-sha-photo"),x:-12.75,z:-2.6},
    {image:asset("court-journey-sun-photo"),x:-10.15,z:-2.5,mirror:true}
  ];
  const wbDress=[
    ["tang-purple","唐","唐制官服","紫色圆领袍、幞头"],
    ["song-red","宋","宋制官服","朱红公服、展脚幞头"],
    ["ming-crane","明","明制官服","绛红圆领官袍、乌纱帽"],
    ["qing-crane","清","清制官服","深蓝补服、红顶朝冠"],
    ...folkStyles.map((id,index)=>[id,"古代布衣","旧布衣",
      ["灰褐补丁短褐","靛蓝褪色粗布","土黄旧麻衣","暗绿粗布短袄"][index]])
  ];
  // 百工院沿用原 WorkBuddy 八个席位及供数键。
  const wbStations=[
    {x:-15,z:5.85},{x:-13,z:5.85},{x:-11,z:5.85},{x:-9,z:5.85},
    {x:-15,z:7.9},{x:-13,z:7.9},{x:-11,z:7.9},{x:-9,z:7.9}
  ].map((point,index)=>({name:"wb"+(index+1),...point,
    group:{title:"百工院",office:"百工院",engine:"WorkBuddy",depth:6.1,deskVariation:index%3,dress:wbDress[index]},
    variant:index%3,tone:"idle",job:"",jobRaw:"",status:"",started:Infinity,progress:-1,progressText:""}));
  // 本机 · 纪委助理线（桥供数，2026-12-04 晚老板亲验后补）：live.json 里 group 为
  // 「本机 · 纪委助理线」的行在本段落位。工位不常设：有席位才摆桌（无席位整段不画，
  // 画面与从前逐像素一致，照角柱「空状态不占位」口径）；落位在右中空地（嘉豪/里昂与
  // Muse 之间），不遮现有组与角柱。数据只读 live.json 现有字段（name/status/task/
  // plain/lastActiveEpoch），不改生成器口径、不碰桥。画法与张小龙团队同一套（drawFurniture）。
  const LOCAL_GROUP_NAME="本机 · 纪委助理线";
  // 唐伯虎（视觉总监）：固定席位在 workbench-contract 里（画院一组一人）。他的状态不走
  // 固定席位映射表——他的活就是他那个对话派出的本机线：桥按 chat_id 给线文件记归属、
  // 生成器把 chatId 带进行里，refreshLiveSeats 按归属把他的线聚合到他本人席位上
  // （有线在跑＝在干，没线＝空闲），不进本机动态工位，免得一人两处显形。
  const TANGBOHU_SEAT="唐伯虎";
  const TANGBOHU_CHAT_ID="46add347-10cb-4e4a-9d38-4e4522f37e11";
  const TANGBOHU_CHAT_TITLES=new Set(["齐白石","唐伯虎"]);   // chatId 还没贯通到旧桥文件的过渡期兜底（对话改过名，两名都认）
  const TANGBOHU_STAND_CALIB=Object.freeze({height:360,bottomGap:4,footX:96.7});
  const actors=[
    {name:"宰相",label:"宰相",...officerPosts.minister,image:minister,profile:"minister",atStair:true},
    {name:"锦衣卫",label:"锦衣卫",x:3.7*floorX,z:-1.94,image:guard,profile:"guard"},
    {name:"打捞队",label:"打捞队",x:-6.75,z:-3.26,image:asset("court-clerk-pose-2"),alternate:asset("court-clerk-pose-3"),profile:"salvage",fixedTable:true,courtPlane:true},
    {name:"纪委",label:"纪委",...officerPosts.discipline,image:discipline,profile:"discipline",atStair:true},
    {name:"史官",label:"史官",x:officerPosts.minister.x,z:-3.26,image:asset("court-clerk-pose-0"),alternate:asset("court-clerk-pose-1"),seated:true,profile:"historian",fixedTable:true,courtPlane:true}
  ].map(actor=>({...actor,tone:"unknown",job:""}));
  const attendants=[{x:-6.05,z:-5.18,image:leftAttendant},{x:6.05,z:-5.18,image:rightAttendant}];
  const patrol=actors[1];
  const {createHallPatrol,roleRoute,roleTravel,chiefAudienceRoute,seatRoute,modelFlagPoint,modelServicePoint,formationDepartureDelays,walk:trackWalk,createYorkieTrail,yorkieScale,pilgrimGesture,patrolFrontLimit,courierHandoff,sampleCourier,seatErrandPlan,sampleSeatErrand,royalErrandPlan,sampleRoyalErrand,runnerPlan,sampleRunner,RUNNER_DOOR,sweeperPlan,sampleSweeper,SWEEPER_HOME}=window.courtWorkerMotion;
  const patrolMotion=createHallPatrol();
  const yorkieTrail=createYorkieTrail();
  // 区域表逐帧自查：浏览器里跑多久就查多久，计数挂在 window.chituZoneAudit（10 分钟实跑凭据从这里取）。
  const {deskBoxes,createZoneAudit,nearestLegalPoint,assignRestSpots,assignCourtRanks,courtRankOf,COURT_FRONT_ROW,COURT_GUARD_ROW}=window.courtZones;
  const deskZones=deskBoxes([...seats,...wbStations],seat=>seat.group.depth<5?room.workstationNarrowM:room.workstationWideM);
  const zoneAudit=createZoneAudit();
  window.chituZoneAudit=zoneAudit;
  // 两队在幡旗下方的地面等候。席位工作状态只在点按钮时用于发起一轮。
  function modelHome(index){
    const point=modelFlagPoint(index);
    // 最外两位在柱脚前方。女仆再让开取经经案的地面占位。
    if(index===4)return {...point,z:-3.08};
    return index===9 ? {...point,z:-3.42} : point;
  }
  const MODEL_HOME_Z=modelHome(0).z;
  const serviceModels=window.chituModelWire?.MODEL_IDS || [];
  const royalPeople=["皇帝","左侍从","右侍从"].map(label=>({name:label,label,tone:"idle"}));
  const monkey=Object.assign(pilgrims[3],{name:"孙悟空",label:"孙悟空",tone:"idle"});
  const modelLabels=["旗袍","黑高开衩","酒红裙","空乘","女仆","护士","OL","Satsuki Nao","杨幂","男友衬衫"];
  const modelPeople=new Map(serviceModels.map((id,index)=>{
    const label=modelLabels[index] || id;
    return [id,{name:label,label,modelId:id,tone:"idle"}];
  }));
  const floorPeople=new Map();
  const manualRoyalWalk=()=>royalPeople.some(person=>seatWalks.has(person));
  const olKneelFile="court-model-ol-kneel-calibrated.webp";
  const rightFacingReturnArt=new Set(["boyfriend-shirt","ol","qipao"]);
  let latestModelWorkers=[];
  const burgundyReturnBack="court-model-burgundy-velvet-return-back-round4.webp";
  const modelImages=new Map();
  const modelCalib={heightM:1.70,frames:{}};
  let modelCalibReady=false;
  if(window.chituModelWire){
    modelImages.set(burgundyReturnBack,deferredImage("./assets/"+burgundyReturnBack));
    for(const id of serviceModels){
      for(const frame of ["leave-line","approach","kneel","crawl","rise","return"]){
        const file="court-model-"+id+"-"+frame+"-calibrated.webp";
        modelImages.set(file,deferredImage("./assets/"+file+(file===olKneelFile?"?v=704dc0cff5":"")));
      }
      modelImages.set(id+"-work",deferredImage("./assets/court-model-"+id+"-work.webp"));
      imageReady(modelImages.get(id+"-work"));
      imageReady(modelImages.get("court-model-"+id+"-approach-calibrated.webp"));
    }
    fetch("./court-model-calibration.json?v=1cf2effa59").then(r=>r.ok?r.json():null).then(data=>{
      if(data){modelCalib.heightM=data.heightM || 1.70;modelCalib.frames=data.frames || {};modelCalibReady=true;requestDraw();}
    }).catch(()=>{});
  }
  const modelStationSeat=id=>seats.find(item=>item.name===id)
    || wbStations.find(item=>item.name===id);
  const modelDocks=new Map();
  const modelStation=id=>modelDocks.get(id) || {x:0,z:MODEL_HOME_Z};
  let modelState=null,deskServiceFrames=[];
  const modelRoutes=new Map();
  function modelRouteFor(id,modelId){
    const home=modelHome(window.chituModelWire.MODEL_IDS.indexOf(modelId));
    const front=modelStation(id);
    const key=[home.x,home.z,front.x,front.z].join(",");
    let plan=modelRoutes.get(id);
    if(!plan || plan.key!==key){
      const routes=seatRoute(home,front,{desks:deskZones,collisionStep:.035});
      plan={...routes,key};
      modelRoutes.set(id,plan);
    }
    return plan;
  }
  const modelWire=window.chituModelWire?.createModelWire({
    stationFor:modelStation,
    performers:serviceModels,
    randomAssignment:true,
    canAssign:id=>!seatWalks.has(modelPeople.get(id)) && deskServiceShow?.id!==id,
    durations:{"leave-line":420,rise:560,standby:6800},
    durationFor:(a,phase)=>{
      if(phase!=="approach" && phase!=="return")return;
      if(phase==="return" && a.returnFromApproach!==undefined)return Math.max(160,a.returnFromApproach);
      const route=modelRouteFor(a.workerId,a.modelId)[phase==="approach"?"out":"back"];
      return Math.max(160,route.length/1.18*1000);
    },
    onRender:state=>{modelState=state;}
  });
  if(modelWire){
    // 页面接口仍走 window 这三个名字，只是改由带渲染回调的实例承接（语义与接线层桥一致：
    // 只配 tone=run 的工位、按开工先后、关闭即全体回位清队列）。
    window.chituModelWireInstance=modelWire;
    window.setModelTeamEnabled=flag=>modelWire.setEnabled(flag);
    window.setModelTeamSeats=rows=>{
      const list=(rows || []).map(row=>(typeof row==="string" ? {id:row} : row));
      const occupiedDesks=deskZones;
      const working=list.filter(row=>{
        const seat=row && modelStationSeat(row.id);
        if(row?.tone!=="run" || !seat || seat.z<-3.25 || Math.abs(seat.x)>=20)return false;
        const point=modelServicePoint(seat,occupiedDesks);
        if(!point)return false;
        modelDocks.set(row.id,point);
        return true;
      })
        .sort((a,b)=>(Number(a.started) || 0)-(Number(b.started) || 0));
      // 工位几何随名单透传：行里没带 depth 时按 id 回查三组工位补齐，
      // 姿态档位（低位 crawl、标准 kneel）由接线层从席位数据推导。
      latestModelWorkers=working.map(row=>({
        id:row.id,
        depth:row.depth ?? modelStationSeat(row.id)?.group?.depth,
        low:row.low
      }));
      return modelWire.sync(latestModelWorkers);
    };
    window.setModelTeamComplete=id=>modelWire.complete(id);
  }
  function drawModelFigure(surface,file,x,z,mirror,sway=0,id){
    const image=modelImages.get(file),calib=modelCalib.frames[file];
    if(!imageReady(image) || !calib)return;
    const point=window.courtProjectGround(projection,x,z);
    // 姿势比例：直立帧图内高＝身高，按身高归一；跪/爬/起身帧图内高不是身高，
    // 标定带 fitH/fitW（该姿势真实高/宽上限，米）时按高、宽两向取小缩放——
    // 否则爬姿会被拉成 1.70m 高、数米长横跨桌子（2026-12-05 老板亲抓）。
    let scale=personHeight(modelCalib.heightM,z)/calib.height;
    if(calib.fitH || calib.fitW){
      const perMeter=personHeight(1,z);
      scale=Math.min(
        calib.fitH ? perMeter*calib.fitH/calib.height : Infinity,
        calib.fitW && calib.width ? perMeter*calib.fitW/calib.width : Infinity);
    }
    const w=image.naturalWidth*scale,h=image.naturalHeight*scale;
    obstacles.push(spriteBox(point.x,point.y,w,h));
    atDepth(z,()=>{
      surface.save();
      surface.translate(point.x,point.y);
      surface.fillStyle="#160b0660";
      surface.beginPath();
      surface.ellipse(0,-1,w*.27,h*.042,0,0,Math.PI*2);
      surface.fill();
      if(sway)surface.rotate(sway);
      if(mirror)surface.scale(-1,1);
      const dx=-calib.footX*scale;
      surface.drawImage(image,dx,-(image.naturalHeight-calib.bottomGap)*scale,w,h);
      surface.restore();
    });
    if(id)recordFloorPerson(modelPeople.get(id),{x,z},{...point,x:point.x+(mirror?-1:1)*(w/2-calib.footX*scale)},
      calib.height*scale,w*.42);
  }
  function drawDeskService(surface,seat,front,atlas,modelId,service,elapsed){
    const point=window.courtProjectGround(projection,front.x,front.z);
    const sign=front.x>=seat.x?-1:1;
    const action=elapsed<3400?service:service==="理线"?"擦鞋":"理线";
    const height=personHeight(.73,front.z);
    const frameWidth=atlas.naturalWidth/4;
    const width=height*frameWidth/atlas.naturalHeight;
    const index=(action==="理线"?0:2)+Math.floor(Math.max(elapsed,0)/340)%2;
    const underDesk=window.courtProjectGround(projection,seat.x,seat.z+.68);
    const settle=clamp(elapsed/420,0,1);
    const fromX=point.x-sign*width*.23;
    const centerX=underDesk.x-sign*width*.56;
    const x=fromX+(centerX-fromX)*settle;
    const y=point.y+(underDesk.y-point.y)*settle;
    deskServiceFrames.push({modelId,seat:seat.name,service:action,x,y,frame:index});
    recordFloorPerson(modelPeople.get(modelId),front,{x,y},height,width*.42);
    // The desk is painted immediately afterwards, occluding the head and hands that reach underneath.
    atDepth(seat.z+.635,()=>{
      surface.save();
      surface.translate(x,y);
      surface.scale(sign,1);
      surface.fillStyle="#1a0d0866";
      surface.beginPath();
      surface.ellipse(0,-1,width*.42,height*.075,0,0,Math.PI*2);
      surface.fill();
      surface.drawImage(atlas,index*frameWidth,0,frameWidth,atlas.naturalHeight,-width*.42,-height,width,height);
      const reach=width*(index%2?.49:.58);
      if(action==="理线"){
        surface.strokeStyle="#413329";
        surface.lineWidth=Math.max(1,height*.037);
        surface.beginPath();
        surface.ellipse(reach, -height*.075, width*.115, height*.055, .07, 0, 2*Math.PI);
        surface.stroke();
        surface.beginPath();
        surface.moveTo(reach+width*.09,-height*.09);
        surface.lineTo(reach+width*.19,-height*.17);
        surface.stroke();
      }else{
        surface.fillStyle="#262121";
        surface.beginPath();
        surface.ellipse(width*.56,-height*.064,width*.105,height*.065,0,0,2*Math.PI);
        surface.fill();
        surface.fillStyle="#e8d6b8";
        surface.fillRect(reach-width*.055,-height*.125,width*.09,height*.045);
      }
      surface.restore();
    });
  }

  function drawModelTeam(surface,time){
    if(!modelWire || screenMode)return;
    if(time)modelWire.tick(Date.now());
    if(!modelCalibReady)return;
    const active=modelState?.models || [];
    const occupied=new Set(active.map(model=>model.modelId));
    const serviceId=drawDeskServiceShow(surface,performance.now());
    if(serviceId)occupied.add(serviceId);
    for(const [index,id] of serviceModels.entries()){
      if(occupied.has(id))continue;
      const home=modelHome(index);
      const progress=((time+index*1873)%(10500+index*275))/2300;
      const sway=time && progress<1?Math.sin(progress*Math.PI*2)*(.012+(index%3)*.006):0;
      const pose=seatWalks.get(modelPeople.get(id))?.pose || home;
      const standing="court-model-"+id+"-leave-line-calibrated.webp";
      const walking="court-model-"+id+"-approach-calibrated.webp";
      const file=pose.walking && imageReady(modelImages.get(walking))?walking:standing;
      drawModelFigure(surface,file,pose.x,pose.z,pose.walking?pose.direction==="left":index>=5,pose.walking?0:sway,id);
    }
    const snap=new Map(modelWire.snapshot().assistants.map(item=>[item.workerId,item]));
    const now=Date.now();
    for(const model of active){
      if(model.phase==="leave-line"){
        for(const frame of ["approach","kneel","crawl","rise","return"]){
          imageReady(modelImages.get("court-model-"+model.modelId+"-"+frame+"-calibrated.webp"));
        }
        imageReady(modelImages.get(model.modelId+"-work"));
        if(model.modelId==="burgundy-velvet")imageReady(modelImages.get(burgundyReturnBack));
      }
      const home=modelHome(window.chituModelWire.MODEL_IDS.indexOf(model.modelId));
      const front={x:model.x,z:model.z};
      let pose, file=model.asset;
      if(model.phase==="leave-line")pose={...home,mirror:false};
      else if(model.phase==="standby"){
        const seat=modelStationSeat(model.workerId);
        const atlas=modelImages.get(model.modelId+"-work");
        const begin=snap.get(model.workerId)?.phaseStart ?? now;
        if(seat && model.asset===olKneelFile && now-begin<1200 && imageReady(modelImages.get(olKneelFile))){
          drawModelFigure(surface,olKneelFile,front.x,front.z,front.x>seat.x,0,model.modelId);
        }else if(seat && imageReady(atlas)){
          drawDeskService(surface,seat,front,atlas,model.modelId,model.service,now-begin);
        }
        continue;
      }else if(model.phase==="rise")pose={...front,mirror:front.x>0};
      else{
        const route=modelRouteFor(model.workerId,model.modelId);
        const state=snap.get(model.workerId);
        const partial=model.phase==="return" && state?.returnFromApproach!==undefined;
        const track=model.phase==="approach" || partial?route.out:route.back;
        const elapsed=Math.max(0,(now-(state?.phaseStart ?? now))/1000);
        const progress=partial?Math.max(0,state.returnFromApproach/1000-elapsed):elapsed;
        const duration=Math.max(.16,track.length/1.18);
        const walked=trackWalk(track,progress,duration,"attendant");
        let mirror=walked.direction==="left";
        if(model.phase==="return"){
          // 深度路段也会随透视在屏幕上横移。按屏幕切线选择回程图朝向。
          const before=trackWalk(track,progress-.025,duration,"attendant");
          const after=trackWalk(track,progress+.025,duration,"attendant");
          const dx=(projection(after.x,after.z).x-projection(before.x,before.z).x)*(partial?-1:1);
          const artFacesRight=rightFacingReturnArt.has(model.modelId);
          mirror=Math.abs(dx)>.01 && ((dx>0)!==artFacesRight);
          const away=walked.direction===(partial?"front":"back");
          if(away && model.modelId==="burgundy-velvet" && imageReady(modelImages.get(burgundyReturnBack))){
            file=burgundyReturnBack;
            mirror=false;
          }else if(walked.direction===(partial?"back":"front") && artFacesRight){
            file="court-model-"+model.modelId+"-approach-calibrated.webp";
          }
        }
        pose={x:walked.x,z:walked.z,mirror};
        if(time)zoneAudit.check(model.workerId,"courier",pose.x,pose.z,{desks:deskZones});
      }
      drawModelFigure(surface,file,pose.x,pose.z,pose.mirror,0,model.modelId);
    }
  }
  let patrolFrame=patrolMotion.tick(0);
  const displayName=person=>person.group ? (courtName(person.name) ?? person.label ?? person.name) : person.label;
  const workingGroups=()=>new Set(seats.filter(isWorking).map(seat=>seat.group));
  const visibleGroups=()=>{
    const inUse=workingGroups();
    return new Set(groups.filter(group=>!group.liveNames || inUse.has(group) || delivery?.seat.group===group));
  };
  const visibleSeat=(seat,activeGroups)=>activeGroups.has(seat.group) && (!seat.group.liveNames || isWorking(seat) || delivery?.seat===seat);
  let selected=null, camera=initial(), drag, scheduled=0, projection, controlBox;
  let size={width:0,height:0,dpr:1};
  let motionFrame=0,lastMotionPaint=-Infinity;
  let hallFrame,hallBounds;
  let hitboxes=[],teamTags=[],patrolHit,patrolClock=null;
  const movingHits=new Map();
  let positionKey="";
  const delivered=new Set(), deliveries=[], knownAssignments=new Map();
  const seenJobs=new Set(), roleMoves=new Map(), dutyQueue=new Map();
  let cuesReady=false, pilgrimBusy=false, lastFinished=-Infinity, taskFocus=null, lastNotice=-Infinity, lastMinisterRound=-Infinity;
  const dutyAssets={
    minister:asset("court-duty-minister"),discipline:asset("court-duty-discipline"),
    historian:[asset("court-duty-historian-seated-0"),asset("court-duty-historian-seated-1")],
    salvage:[asset("court-duty-salvage-0"),asset("court-duty-salvage-1")]
  };
  const isPilgrimTask=value=>typeof value==="string" && /^(?:【)?取经团队(?:】|[ ·：:\s-]|$)/.test(value);
  const isSalvageTask=value=>typeof value==="string" && /^(?:【)?打捞队(?:】|[ ·：:\s-]|$)/.test(value);
  // 柱 2 场面状态（状态机本体在 resumeDuty 后面）：sendDuty 要先读它，故声明在前。
  const sceneState={current:"none",queue:[],pending:null,phase:"",phaseAt:0,members:[],audioDone:false};
  function sendDuty(actor,target,kind="officer",urgent=false){
    if(!actor || !target)return;
    // 场面期间冻结新派遣：一律进队列，散场后由 endScene 逐个补放（柱 2 口径）。
    if(sceneState.current!=="none"){
      const jobs=dutyQueue.get(actor.name) || [];
      jobs.push({actor,target,kind});
      dutyQueue.set(actor.name,jobs);
      return;
    }
    if(roleMoves.has(actor.name)){
      if(urgent){
        const jobs=dutyQueue.get(actor.name) || [];
        jobs.push({actor,target,kind});
        dutyQueue.set(actor.name,jobs);
      }
      return;
    }
    roleMoves.set(actor.name,{routes:roleRoute(actor,target,kind,{desks:deskZones,role:actor.profile}),start:performance.now()});
  }
  function moveDuty(actor,time){
    const work=roleMoves.get(actor.name);
    if(!time || !work)return null;
    const pose=roleTravel(work.routes,Math.max(0,(time-work.start)/1000));
    if(!pose){
      roleMoves.delete(actor.name);
      resumeDuty(actor);

    }
    return pose;
  }
  function resumeDuty(actor){
    const pending=dutyQueue.get(actor.name);
    const next=pending?.shift();
    if(!pending?.length)dutyQueue.delete(actor.name);
    if(next)sendDuty(next.actor,next.target,next.kind);
  }

  // —— 离座步行（第 1 条点选走路、全体休息、上朝共用）——
  // 工位上的人离座：桌子暂空（drawFurniture 的 away 口径），人以交货官步行帧条沿 seatRoute 走：
  // 出去 → 停留 → 原路返回。纯画面，不写任何账。
  const seatWalks=new Map();  // 人（席位/WB 工位对象）→ 步行记录
  const awaySeats=new Set();  // 本帧真离座的人（drawFurniture 据此空桌）
  let noGoMark=null;          // 「此处不可去」小标 {x,y,until}（屏幕坐标）
  const REST_ACTIONS=["捶背","伸懒腰","扭脖子","喝茶","甩手","打哈欠"];
  const restActionSway={
    "捶背":t=>Math.sin(t/260)*.055,"伸懒腰":t=>Math.sin(t/900)*.02,
    "扭脖子":t=>Math.sin(t/700)*.035,"喝茶":t=>Math.sin(t/1500)*.015,
    "甩手":t=>Math.sin(t/120)*.03,"打哈欠":t=>Math.sin(t/1800)*.025};
  let restSessions=0;
  function startSeatWalk(person,target,{
    holdMs=0,speed=1.1,kind="tap",action=null,startedAt=null,from=null,returnTo=null,route=null,gait="guard"
  }={}){
    const previous=seatWalks.get(person);
    if(!person || !target || (previous && !(kind==="tap" && previous.kind==="tap" && route)))return false;
    const routes=route || seatRoute(from ?? {x:person.x,z:person.z+1.05},target,{desks:deskZones});
    if(returnTo)routes.back=seatRoute(target,returnTo,{desks:deskZones}).out;
    seatWalks.set(person,{person,routes,started:startedAt ?? performance.now(),phase:"out",kind,action,gait,
      outDur:routes.out.length/speed*1000,backDur:routes.back.length/speed*1000,
      holdMs,holdUntil:0,backAt:0,pose:null,
      standPose:{...routes.out.points.at(-1),walking:false,frame:0,direction:kind==="court"?"back":"front"}});
    return true;
  }
  function releaseSeatWalk(person){
    const walk=seatWalks.get(person);
    if(walk && walk.phase==="hold"){walk.phase="back";walk.backAt=performance.now();}
  }
  function tickSeatWalks(sceneTime,manualTime){
    awaySeats.clear();
    for(const [person,walk] of seatWalks){
      const time=sceneTime || (walk.kind==="tap" && manualTime);
      if(!time){walk.pose=null;continue;}
      if(walk.phase==="out"){
        const elapsed=time-walk.started;
        walk.distance=walk.routes.out.length*clamp(elapsed/walk.outDur,0,1);
        // A rank waiting to move from the gate holds its visible starting point.
        if(elapsed<0)walk.pose=walk.kind==="court"
          ? {...walk.routes.out.points[0],walking:false,frame:0,direction:"back"} : null;
        else if(elapsed>=walk.outDur){walk.phase="hold";walk.holdUntil=walk.holdMs===Infinity?Infinity:time+walk.holdMs;walk.pose=walk.standPose;}
        else walk.pose=trackWalk(walk.routes.out,elapsed/1000,walk.outDur/1000,walk.gait);
      }else if(walk.phase==="hold"){
        if(time>=walk.holdUntil){walk.phase="back";walk.backAt=time;}
        walk.pose=walk.standPose;
      }else{
        const elapsed=time-walk.backAt;
        walk.distance=walk.routes.back.length*clamp(elapsed/walk.backDur,0,1);
        if(elapsed>=walk.backDur){seatWalks.delete(person);continue;}
        walk.pose=trackWalk(walk.routes.back,elapsed/1000,walk.backDur/1000,walk.gait);
      }
      if(walk.pose){
        awaySeats.add(person);
        zoneAudit.check(person.name,royalPeople.includes(person)?(person===royalPeople[0]?"emperor":"attendant"):"courier",walk.pose.x,walk.pose.z,{desks:deskZones});
      }
    }
    const sig=JSON.stringify([...seatWalks.values()].map(w=>({who:w.person.name,phase:w.phase,kind:w.kind,
      x:w.pose?+w.pose.x.toFixed(2):null,z:w.pose?+w.pose.z.toFixed(2):null})));
    if(sig!==tickSeatWalks.sig){tickSeatWalks.sig=sig;wall.dataset.tapWalk=sig;}
  }
  // 唐伯虎站立图是他本人整幅单帧（不是朝代官服图）：按他自己的标定锚脚位画——
  // 身高定比例、footX 锚脚、bottomGap 贴地（与模特帧同一套画法），不走官服染色。
  function drawTangbohuStanding(surface,pose,sway,heightRatio=1){
    const image=asset("court-tangbohu-stand");
    if(!imageReady(image))return null;
    const calib=TANGBOHU_STAND_CALIB;
    const point=window.courtProjectGround(projection,pose.x,pose.z);
    const scale=personHeight(profiles.officer,pose.z)/calib.height;
    const w=image.naturalWidth*scale,h=image.naturalHeight*scale*heightRatio;
    obstacles.push(spriteBox(point.x,point.y,w,h));
    atDepth(pose.z,()=>{
      surface.save();
      surface.translate(point.x,point.y);
      surface.fillStyle="#160b0660";
      surface.beginPath();
      surface.ellipse(0,-1,w*.27,h*.042,0,0,Math.PI*2);
      surface.fill();
      if(sway)surface.rotate(sway);
      const mirror=pose.direction==="left";
      if(sway)surface.rotate(sway);
      if(mirror)surface.scale(-1,1);
      const dx=mirror ? -(image.naturalWidth-calib.footX)*scale : -calib.footX*scale;
      surface.drawImage(image,dx,-(image.naturalHeight-calib.bottomGap)*scale*heightRatio,w,h);
      surface.restore();
    });
    return {point,height:h,width:w};
  }
  function drawSeatWalker(person,walk,surface,time){
    const pose=walk.pose;
    if(!pose)return;
    const dynasty=person.group?.dress?.[1];
    const bowing=walk.kind==="court" && walk.phase==="hold" && sceneState.phase==="bow";
    const dress=person.group?.dress?.[0];
    const kneelStyle=folkStyles.includes(dress)?dress:dynasty;
    const kneeling=bowing && kneelStyle && asset("court-kneel-official-"+kneelStyle);
    const hasKneel=imageReady(kneeling);
    const tangbohuStand=!hasKneel && !pose.walking && person.group?.persona==="tangbohu";
    let image,frames=1,frame=0;
    if(hasKneel){
      image=kneeling;
    }else if(pose.walking){
      const picked=dynastyWalkImage(dynasty,pose.direction,
        dynasty ? asset("court-handoff-official-"+dynasty) : null);
      image=picked.image;frames=picked.frames;frame=picked.frames>1?(pose.frame||0):0;
    }else if(tangbohuStand){
      image=asset("court-tangbohu-stand");
    }else if(walk.kind==="court"){
      // 上朝站定＝面向皇帝：用各朝代背身站立图；没有朝代官服的（WB 工位）用通用背身图。
      const rear=dynasty && asset("court-handoff-official-"+dynasty+"-back");
      const sameUniform=dynasty && asset("court-handoff-official-"+dynasty);
      image=imageReady(rear) ? rear : imageReady(sameUniform) ? sameUniform : rear ? null : walkSheet.back;
      if(image===walkSheet.back){frames=4;frame=0;}
    }else{
      image=(dynasty && asset("court-handoff-official-"+dynasty)) || walkSheet.front;
      if(image===walkSheet.front){frames=4;frame=0;}
    }
    if(!imageReady(image))return;
    let sway=0;
    if(walk.kind==="rest" && walk.phase==="hold" && walk.action)sway=restActionSway[walk.action]?.(time) || 0;
    const bow=bowing && !hasKneel
      ? Math.sin(Math.PI*clamp((time-sceneState.phaseAt)/COURT_BOW_MS,0,1)) : 0;
    const heightRatio=1-bow*.28;
    const drawn=tangbohuStand ? drawTangbohuStanding(surface,pose,sway,heightRatio)
      : roleSprite(surface,image,pose,{stature:profiles.officer*(hasKneel ? .60 : 1),frames,frame,sway,heightRatio,tint:walk.kind==="court"?undefined:seatTintOf(person)});
    if(!drawn)return;
    movingHits.set(person,{seat:person,x:drawn.point.x,y:drawn.point.y-drawn.height*.5,
      width:drawn.width*.5,height:drawn.height*.5});
    if(seats.includes(person))
      drawRoleName(displayName(person),drawn.point,drawn.height,surface,{meters:profiles.officer,depthZ:pose.z,standing:personHeight(profiles.officer,pose.z)});
    // 休息动作没有专用帧素材（归素材线），先以浮签标明动作＋体态摆动区分，素材到货后换帧。
    if(walk.kind==="rest" && walk.phase==="hold" && walk.action){
      const chip=walk.action;
      atDepth(pose.z+.05,()=>{
        surface.save();
        surface.font="600 11px "+NAME_FONT;
        const w=surface.measureText(chip).width+12;
        const x=drawn.point.x-w/2,y=drawn.point.y-drawn.height-26;
        surface.fillStyle="#1d0b05d9";
        surface.beginPath();surface.roundRect(x,y,w,17,4);surface.fill();
        surface.lineWidth=1;surface.strokeStyle="#d9a85a";surface.stroke();
        surface.fillStyle="#f2c873";surface.textAlign="center";surface.textBaseline="middle";
        surface.fillText(chip,drawn.point.x,y+9);
        surface.restore();
      });
    }
  }

  // —— 上朝班首行/侍卫行（站队图定版特别位）——
  // 宰相、纪委、史官、打捞队、锦衣卫、幕僚长与两只狗不是工位席位，走一套与 seatWalks
  // 平行的 castWalks：开朝时各自从现位走到定版位站定（面向龙椅），散朝原路返回。
  // 演员靠 drawActor 读 cast 姿态（优先于出巡），锦衣卫靠 patrolFrame 覆盖（巡逻时钟
  // 在 cast 期间冻结，归位后从冻结点续巡），幕僚长靠改 chief 坐标滑行（他没有步行帧），
  // 狗靠在 drawTraffic 里改走 cast 落点（约克夏不再跟巡逻尾迹、雪纳瑞不再逐工位陪伴）。
  const castWalks=new Map();  // key（人名/狗名）→ cast 记录
  let lastYorkiePose=null;    // 约克夏上一帧的尾迹落点（开朝时作它的出发点）
  function castPoseOf(name){
    const cast=castWalks.get(name);
    return cast?.pose ? {...cast.pose,phase:cast.pose.walking?"out":"court"} : null;
  }
  // 只建记录、算时长，不落 started——出发时刻由 beginScene 按全场出发次序统一排
  // （最远的先走，见 formationDepartureDelays），排好再逐个填 started。
  function prepareCastWalks(){
    const plans=[];
    const fronts=new Map(COURT_FRONT_ROW.map(spot=>[spot.key,spot]));
    const guards=new Map(COURT_GUARD_ROW.map(spot=>[spot.key,spot]));
    const addCast=(key,home,spot,kind)=>{
      if(!spot || !home)return;
      const existing=castWalks.get(key);
      if(existing && existing.phase!=="back")return;
      const from=existing?.pose ? {x:existing.pose.x,z:existing.pose.z} : home;
      const routes=kind==="seat" ? seatRoute(from,spot,{desks:deskZones}) : roleRoute(from,spot,kind);
      const cast={key,routes,home,spot,kind,started:0,phase:"out",backAt:0,pose:null,
        outDur:routes.out.length/1.7*1000,backDur:routes.back.length/1.7*1000,
        standPose:{...spot,walking:false,frame:0,direction:"back"}};
      castWalks.set(key,cast);
      plans.push({cast,duration:cast.outDur/1000});
    };
    for(const actor of actors){
      const spot=fronts.get(actor.name) || guards.get(actor.name);
      if(spot)addCast(actor.name,{x:actor.x,z:actor.z},spot,actor.profile==="salvage"?"salvage":"officer");
    }
    addCast("幕僚长",{x:chief.x,z:chief.z},fronts.get("幕僚长"),"officer");
    addCast("锦衣卫",{x:patrolFrame.lead.x,z:patrolFrame.lead.z},guards.get("锦衣卫"),"seat");
    addCast("约克夏",lastYorkiePose || {x:patrolFrame.lead.x,z:patrolFrame.lead.z},guards.get("约克夏"),"seat");
    const houndSeat=seats.find(isWorking);
    addCast("雪纳瑞",houndSeat ? {x:houndSeat.x+1,z:houndSeat.z+.43}
      : {x:patrolFrame.lead.x,z:patrolFrame.lead.z},guards.get("雪纳瑞"),"seat");
    return plans;
  }
  function tickCastWalks(time){
    if(!time){for(const cast of castWalks.values())cast.pose=null;return;}
    for(const [key,cast] of castWalks){
      if(cast.phase==="out"){
        const elapsed=time-cast.started;
        // 出发次序未到：在本位站定待命（面向龙椅），不许凭空消失、也不许提前走。
        if(elapsed<0)cast.pose={x:cast.home.x,z:cast.home.z,walking:false,frame:0,direction:"back"};
        else if(elapsed>=cast.outDur){cast.phase="hold";cast.pose=cast.standPose;}
        else cast.pose=trackWalk(cast.routes.out,elapsed/1000,cast.outDur/1000,"guard");
      }else if(cast.phase==="hold"){
        cast.pose=cast.standPose;
        if(sceneState.phase==="dismiss" || sceneState.current!=="court"){
          cast.phase="back";
          cast.backAt=time;
        }
      }else{
        const elapsed=time-cast.backAt;
        if(elapsed>=cast.backDur){
          if(key==="幕僚长"){chief.x=cast.home.x;chief.z=cast.home.z;}
          castWalks.delete(key);
          continue;
        }
        cast.pose=trackWalk(cast.routes.back,elapsed/1000,cast.backDur/1000,"guard");
      }
      if(key==="幕僚长" && cast.pose){chief.x=cast.pose.x;chief.z=cast.pose.z;}
      if(cast.pose && (key==="宰相" || key==="纪委" || key==="史官" || key==="打捞队"))
        zoneAudit.check(key,key==="宰相"?"minister":key==="纪委"?"discipline":key==="史官"?"historian":"salvage",
          cast.pose.x,cast.pose.z,{desks:deskZones});
    }
  }

  // —— 柱 2 场面调度 —— 本地树里此前只有 1578 在东京仓的骨架，真身（本机）没有；
  // 本批按 1506 柱 2 口径在 studio.js 补上：只认 none/rest/court/show，同一时刻只一个、
  // 后到的排队；场面期间 sendDuty 冻结排队（见 sendDuty）、交货暂停新开一趟（在半路的
  // 先演完才开场，见 requestScene 的 pending），散场后逐个补放。纯画面，不写账。
  let sceneSig="";
  const courtAudio={};
  function sceneMembers(name){
    // 上朝硬规矩（2026-12-04 老板令）：全员入列、无一例外——不按可见性筛，
    // 平日没数据的席位（小叶、调度助理等）上朝时一样离座上毯；休息维持现行口径。
    if(name==="court")
      return [...seats,...wbStations].filter(person=>!seatWalks.has(person));
    const activeGroups=visibleGroups();
    const present=seats.filter(seat=>visibleSeat(seat,activeGroups) && !seatWalks.has(seat));
    return [...present,...wbStations.filter(station=>!seatWalks.has(station))];
  }
  const hasManualWalk=()=>[...seatWalks.values()].some(walk=>walk.kind==="tap");
  function requestScene(name){
    if(name!=="rest" && name!=="court")return;
    // 救急口：歇进行中再点「歇」＝立即散场归位，不等静歇满 60 秒。
    if(name==="rest" && sceneState.current==="rest"){
      if(sceneState.phase!=="return"){
        setScenePhase("return",performance.now());
        for(const person of sceneState.members)releaseSeatWalk(person);
      }
      return;
    }
    if(sceneState.current===name || sceneState.pending===name || sceneState.queue.includes(name))return;
    if(sceneState.current!=="none"){sceneState.queue.push(name);return;}
    if(delivery || deskServiceShow || (name==="court" && hasManualWalk())){sceneState.pending=name;return;}
    beginScene(name,performance.now());
  }
  // —— 上朝与模特陪站的相互作用 —— 模特陪站开着时点上朝，模特若还留在
  // 工位陪站位上，会混进上朝画面（实测：爬姿模特被带到龙椅台前、按爬姿帧的
  // 矮高标定放大成巨型身影压在龙椅上）。规矩：开朝先收模特回列，散朝再恢复。
  // 模特层（court-model-wire＋渲染段）在位时记下开关状态并关掉——关掉后模特
  // 全体回位、画面不再画模特；模特层不在位（本分支单跑）时整段为空操作。
  let modelTeamHeldForCourt=false;
  function holdModelTeamForCourt(){
    const wire=window.chituModelWireInstance;
    if(wire?.snapshot?.().enabled && window.setModelTeamEnabled){
      modelTeamHeldForCourt=true;
      window.setModelTeamEnabled(false);
    }
  }
  function releaseModelTeamAfterCourt(){
    if(!modelTeamHeldForCourt)return;
    modelTeamHeldForCourt=false;
    window.setModelTeamEnabled?.(true);
    renderWorkList(workSource);
  }
  let ceremonyCamera=null;
  let courtEntries=[];
  const COURT_WALK_SPEED=1.7;
  const COURT_ENTRY_Z=10.5;
  const COURT_GATHER_GAP=1.45;
  function startCourtFormation(time){
    const castPlans=prepareCastWalks();
    const seatPlans=courtEntries.map(({person,gather,spot})=>{
      const route=seatRoute(gather,spot,{desks:deskZones}).out;
      return {person,gather,spot,duration:route.length/COURT_WALK_SPEED};
    });
    const delays=formationDepartureDelays([...seatPlans.map(p=>p.duration),...castPlans.map(p=>p.duration)]);
    seatPlans.forEach(({person,gather,spot},i)=>{
      seatWalks.delete(person);
      startSeatWalk(person,spot,{
        holdMs:Infinity,speed:COURT_WALK_SPEED,kind:"court",startedAt:time+delays[i]*1000,
        from:gather,returnTo:{x:person.x,z:person.z+1.05}
      });
    });
    castPlans.forEach((plan,j)=>{plan.cast.started=time+delays[seatPlans.length+j]*1000;});
    setScenePhase("gather",time);
  }
  function beginScene(name,time){
    if(name==="court"){
      holdModelTeamForCourt();
      if(!screenMode && !selected && camera.zoom===1 && !camera.target){
        const previous=camera;
        const zoom=.90;
        const scale=sceneScale(size.width,size.height).z;
        const headroom=(size.height/2+roofSpace*scale/2)/(scale*zoom);
        camera={zoom,target:{x:0,z:headroom-overview.depth/2-roofSpace}};
        ceremonyCamera={previous,target:camera.target};
        requestDraw(true);
      }
    }
    sceneState.current=name;
    try{window.chituBgm?.setScene?.(name);}catch{/* BGM 不在位静默（court-sfx.js） */}
    sceneState.phase=name==="court"?"gate":"gather";
    sceneState.phaseAt=time;
    sceneState.members=sceneMembers(name);
    const people=sceneState.members.map(person=>({name:person.name,x:person.x,z:person.z,
      groupKey:person.group?.title,groupX:person.group?.x,rank:courtRankOf(person.group?.dress)}));
    if(name==="rest"){
      restSessions++;
      const spots=assignRestSpots(people,{desks:deskZones});
      sceneState.members.forEach((person,i)=>{
        const spot=spots[i]?.spot;
        if(spot)startSeatWalk(person,spot,{holdMs:Infinity,speed:1.45,kind:"rest",
          action:REST_ACTIONS[(i+restSessions)%REST_ACTIONS.length]});
      });
    }else{
      const byName=new Map(sceneState.members.map(person=>[person.name,person]));
      courtEntries=assignCourtRanks(people).map(({person,spot,row})=>({
        person:byName.get(person.name),spot,gather:{x:spot.x,z:spot.z+COURT_GATHER_GAP},
        gate:{x:spot.x,z:COURT_ENTRY_Z+row*.72}
      }));
      for(const {person,gather,gate} of courtEntries){
        const [dress,dynasty]=person.group?.dress || [];
        if(dynasty)imageReady(asset("court-handoff-official-"+dynasty+"-back"));
        const kneelStyle=folkStyles.includes(dress)?dress:dynasty;
        if(kneelStyle)imageReady(asset("court-kneel-official-"+kneelStyle));
        startSeatWalk(person,gather,{holdMs:Infinity,speed:COURT_WALK_SPEED,kind:"court",from:gate,startedAt:time});
      }
    }
  }
  function endScene(){
    const ended=sceneState.current;
    sceneState.current="none";
    try{window.chituBgm?.setScene?.("none");}catch{/* BGM 不在位静默（court-sfx.js） */}
    sceneState.phase="";
    sceneState.members=[];
    if(ended==="court"){
      courtEntries=[];
      delete wall.dataset.courtFormation;
      releaseModelTeamAfterCourt();
      if(ceremonyCamera?.target===camera.target && camera.zoom===.90){
        camera=ceremonyCamera.previous;
        requestDraw(true);
      }
      ceremonyCamera=null;
    }
    for(const actor of actors)resumeDuty(actor);
    const next=sceneState.queue.shift();
    if(next)requestScene(next);
  }
  function membersSettled(kind){
    return sceneState.members.every(person=>{
      const walk=seatWalks.get(person);
      return !walk || walk.kind!==kind || walk.phase==="hold";
    });
  }
  function setScenePhase(phase,time){sceneState.phase=phase;sceneState.phaseAt=time;}
  function playCourtAudio(key,file){
    sceneState.audioDone=false;
    // 集成调用点（第四批人声播放器）：合入集成分支后 window.chituCourtVoice 在位
    // （chant/emperor 分开调、各自返回 Promise），上朝两拍优先走它——herald 拍
    // 调 chant()、emperor 拍调 emperor()，播完或缺文件静默失败都置 audioDone
    // 推进时序。播放器不在位（本分支单跑）时退回下面本地 Audio 兜底。
    const voice=window.chituCourtVoice;
    const clip=voice && (key==="herald"?voice.chant:voice.emperor);
    if(clip){
      Promise.resolve(clip()).then(()=>{sceneState.audioDone=true;},()=>{sceneState.audioDone=true;});
      return;
    }
    try{
      courtAudio[key] ||= new Audio(file);
      const audio=courtAudio[key];
      audio.onended=()=>{sceneState.audioDone=true;};
      audio.onerror=()=>{sceneState.audioDone=true;};
      audio.currentTime=0;
      const played=audio.play();
      if(played?.catch)played.catch(()=>{sceneState.audioDone=true;});
    }catch{sceneState.audioDone=true;}
  }
  const COURT_BOW_MS=2400;
  function tickScene(time){
    if(!time)return;
    if(sceneState.pending && sceneState.current==="none" && !delivery && !deskServiceShow &&
        (sceneState.pending!=="court" || !hasManualWalk())){
      const name=sceneState.pending;
      sceneState.pending=null;
      beginScene(name,time);
    }
    if(sceneState.current==="rest"){
      if(sceneState.phase==="gather" && (membersSettled("rest") || time-sceneState.phaseAt>20000))setScenePhase("resting",time);
      else if(sceneState.phase==="resting" && time-sceneState.phaseAt>=60000){
        setScenePhase("return",time);
        for(const person of sceneState.members)releaseSeatWalk(person);
      }
      else if(sceneState.phase==="return"){
        // 每帧重试释放：进 return 那一瞬还在路上的人，到站进 hold 后也要被放行；
        // 一次性释放会把迟到者永久留在休息位（holdMs:Infinity），场面永不散。
        for(const person of sceneState.members)releaseSeatWalk(person);
        if(!sceneState.members.some(person=>seatWalks.has(person)))endScene();
      }
    }else if(sceneState.current==="court"){
      const castReady=[...castWalks.values()].every(person=>person.phase==="hold");
      const ready=sceneState.members.filter(person=>seatWalks.get(person)?.phase==="hold").length;
      wall.dataset.courtFormation=JSON.stringify({members:sceneState.members.length,ready,castReady});
      if(sceneState.phase==="gate" && membersSettled("court"))startCourtFormation(time);
      else if(sceneState.phase==="gather" && membersSettled("court") && castReady)setScenePhase("bow",time);
      else if(sceneState.phase==="bow" && time-sceneState.phaseAt>=COURT_BOW_MS){
        setScenePhase("herald",time);
        // 上朝人声不受声效开关管（定版七项第 6 项）：点了上朝就是要听。
        playCourtAudio("herald","./assets/court-voice-chant.mp3");
      }
      else if(sceneState.phase==="herald" && (sceneState.audioDone || time-sceneState.phaseAt>6000)){
        setScenePhase("emperor",time);
        playCourtAudio("emperor","./assets/court-voice-emperor.mp3");
      }
      else if(sceneState.phase==="emperor" && (sceneState.audioDone || time-sceneState.phaseAt>5000)){
        setScenePhase("dismiss",time);
        for(const person of sceneState.members)releaseSeatWalk(person);
      }
      else if(sceneState.phase==="dismiss"){
        // 同 return：每帧重试释放，迟到者到站后补放，不许漏人。
        for(const person of sceneState.members)releaseSeatWalk(person);
        if(!sceneState.members.some(person=>seatWalks.has(person)))endScene();
      }
    }
    const sig=JSON.stringify({current:sceneState.current,phase:sceneState.phase,pending:sceneState.pending,queue:sceneState.queue});
    if(sig!==sceneSig){
      sceneSig=sig;
      wall.dataset.sceneState=sig;
      wall.querySelectorAll("[data-scene]").forEach(button=>{
        const active=sceneState.current===button.dataset.scene || sceneState.pending===button.dataset.scene || sceneState.queue.includes(button.dataset.scene);
        button.setAttribute("aria-pressed",String(active));
      });
    }
  }
  // 场面墙钟兜底：场面时钟原本只靠动画帧推进（drawTraffic 里 moving 为假时传 0），
  // 页面切走/不可见/系统开「减少动态效果」时帧停表停，60 秒静歇会被无限期冻住。
  // 低频定时器以 performance.now() 独立推进步行与场面两台状态机——两者都按绝对
  // 时间算状态，与动画帧重复调用互不冲突；页面晾着，场面也照真实时间走完散场。
  // 切回页面时再补踢一脚，进门即对齐，不等下一帧。
  setInterval(()=>{
    if(sceneState.current==="none" && !sceneState.pending)return;
    const now=performance.now();
    tickSeatWalks(now);
    tickScene(now);
  },500);
  document.addEventListener("visibilitychange",()=>{
    if(document.hidden || (sceneState.current==="none" && !sceneState.pending))return;
    const now=performance.now();
    tickSeatWalks(now);
    tickScene(now);
  });

  let deliveriesReady=false,delivery=null,handoffPose=null,workSource;

  const buttons=new Map([...seats,...actors].map(seat=>{
    const button=document.createElement("button");
    button.type="button";
    button.setAttribute("aria-label",displayName(seat));
    button.setAttribute("aria-expanded","false");
    button.hidden=Boolean(seat.group);
    button.addEventListener("click",()=>toggle(seat));
    button.addEventListener("focus",()=>{
      if(![...hitboxes,patrolHit].filter(Boolean).some(item=>item.seat===seat && item.x>0 && item.x<size.width && item.y>0 && item.y<size.height)){
        camera.target=seat;
        camera.zoom=Math.max(1.2,camera.zoom);
        requestDraw(true);
      }
    });
    positions.append(button);
    return [seat,button];
  }));

  // 幕僚长（第一批第 5 条）：御座旁固定位（御台上、左侍从之外），不接派活、
  // 不接数据；点他只弹浮签「幕僚长 · 主对话」。立位合法性靠 court-zones 的
  // chief 近侍分类，坐标与区域表测试同一处（-7.3,-4.86）。
  const chief={name:"幕僚长",label:"幕僚长",tipOnly:true,tipTitle:"幕僚长 · 主对话",
    x:-7.3,z:-4.86,tone:"idle",job:""};
  {
    const button=document.createElement("button");
    button.type="button";
    button.setAttribute("aria-label","幕僚长");
    button.setAttribute("aria-expanded","false");
    button.hidden=true;
    button.addEventListener("click",()=>toggle(chief));
    positions.append(button);
    buttons.set(chief,button);
  }

  // 本机组与 WB 组工位补点击（2026-12-05 线5审计问题 7）：这两组的工位不在合同
  // seats 里，原先 hitboxes 只建 seats＋actors，两组桌子点不开卡。现在给它们的
  // 在干工位同建命中框与按钮（render 里按 tone==="run" 收框），点开出与合同席位
  // 同款的卡：组别/身份/当前任务照 live.json 实有字段给，已干时长这类 live.json
  // 拿不到的就留空不编（started 恒 Infinity，卡上自然不显）。
  const stationButtonSet=new Set();
  function makeStationButton(station){
    const button=document.createElement("button");
    button.type="button";
    button.setAttribute("aria-label",displayName(station));
    button.setAttribute("aria-expanded","false");
    button.hidden=true;
    button.addEventListener("click",()=>toggle(station));
    button.addEventListener("focus",()=>{
      if(![...hitboxes,patrolHit].filter(Boolean).some(item=>item.seat===station && item.x>0 && item.x<size.width && item.y>0 && item.y<size.height)){
        camera.target=station;
        camera.zoom=Math.max(1.2,camera.zoom);
        requestDraw(true);
      }
    });
    positions.append(button);
    buttons.set(station,button);
    stationButtonSet.add(station);
    return button;
  }
  for(const station of wbStations) makeStationButton(station);
  function select(seat,announce=false) {
    selected=seat;
    tip.hidden=!seat;
    if(!seat)tipPointer.hidden=true;
    for(const [item,button] of buttons) button.setAttribute("aria-expanded",String(item===seat));
    const summaryOnly=Boolean(seat?.group && !seat.tipOnly);
    const platformStuck=summaryOnly && platformSeats?.get(seat.name)?.tone==="wait";
    if(platformStuck){
      seatJob.setAttribute("data-seat-status","");
      seatJob.dataset.tone="wait";
    }else if(seatJob.dataset.tone==="wait"){
      seatJob.removeAttribute("data-seat-status");
      delete seatJob.dataset.tone;
    }
    if(tip.hasAttribute("data-seat-summary")!==summaryOnly)tip.toggleAttribute("data-seat-summary",summaryOnly);
    if(seatRef.hidden!==summaryOnly)seatRef.hidden=summaryOnly;
    if(seat?.tipOnly) {
      // 只挂一块浮签、不显示任务的人物（幕僚长）：签面就一行称呼（定版七项第 3 项）。
      seatName.textContent=seat.tipTitle;
      seatTeam.hidden=true; seatDress.hidden=true; seatQueue.hidden=true;
      seatState.hidden=true; seatJob.hidden=false; seatRef.replaceChildren();
      const model=latestCouncilModel;
      const stuck=model?.stuck;
      seatJob.title="";
      seatJob.textContent=stuck===null || !model?"正在核对殿内情况":tabletText(model).strip;
      const link=document.createElement("a");
      link.href="./home.html";
      link.textContent="查看调度台";
      const detail=document.createElement("button");
      detail.type="button";
      detail.textContent=stuck?.length?"查看卡住的任务":"查看殿内情形";
      detail.addEventListener("click",()=>{select(null);tablet.click();});
      seatRef.append(detail," ",link);
      if(announce) live.textContent=seat.tipTitle;
      requestDraw(true);
      return;
    }
    if(seat?.group) {
      seatName.textContent=displayName(seat);
      const task=(seat.jobPlain || seat.job || "").trim();
      const ticket=seatWorkTicket(seat);
      seatJob.textContent=screenMode ? task || (seat.tone==="idle"?"当前空闲":"暂无当前任务记录") :
        usesPlatformSeat(seat) ? platformSeatDetail(seat) :
        ticket ? "在干活 · "+ticket.ticket_no : ledgerLampSlots.has(seat.name) && ledgerLampBatch ?
          "当前无有效在干票" : "暂无主账在干记录";
      seatJob.title="";
      seatJob.hidden=false;
      seatTeam.hidden=true;
      seatDress.hidden=true;
      seatState.hidden=true;
      seatQueue.hidden=true;
      seatRef.replaceChildren();
      if(announce)live.textContent=seatName.textContent+"，"+seatJob.textContent;
      requestDraw(true);
      return;
    }
    if(seat) {
      seatState.hidden=false; seatJob.hidden=false;
      seatName.textContent=displayName(seat);
      seatTeam.textContent=seat.group ? [seat.group.office || seat.group.title,seat.group.engine,"席位 "+(seat.lineName || seat.name)].filter(Boolean).join(" · ") : "";
      seatTeam.hidden=!seat.group;
      const dress=seat.group?.dress;
      seatDress.hidden=!dress;
      if(dress)seatDress.textContent=dress.slice(1).join(" · ");
      seatState.dataset.tone=seat.tone;
      seatState.textContent=seat.status || seatLabels[seat.tone];
      seatJob.textContent=seat.job || (seat.tone==="idle"?"当前空闲":"暂无当前任务记录");
      // 展示用 gen_live 的人话版（plain），内部原文挂在悬停 title 里，鼠标停上去能看全。
      seatJob.title=seat.jobRaw && seat.jobRaw!==seat.job ? seat.jobRaw : "";
      // 排队待办放次要行，逐条都是 gen_live 逐条洗过的人话（queue），不许拿原始标题拼串当主描述。
      if(seatQueue){
        const queue=seat.queuePlains || [];
        seatQueue.hidden=!queue.length;
        if(queue.length)seatQueue.textContent="还排着："+queue.join("、");
      }
      if(seat===patrol) seatJob.textContent+=" · 巡查路线随在办台账更新";
      if(seat.group && seat.progressText)seatState.textContent+=" · "+seat.progressText;
      if(seat.group && Number.isFinite(seat.started) && seat.tone==="run")seatState.textContent+=" · 已干 "+(window.chituLive?.span(Date.now()-seat.started) || "");
      seatRef.replaceChildren();
      if(seat.group && window.chituLiveModel?.ledgerAudits?.running?.url && seat.tone==="run"){
        const a=document.createElement("a");const u=window.chituLiveModel.ledgerAudits.running.url;
        a.href=u.startsWith("/")?"."+u:u;a.target="_blank";a.rel="noopener";a.textContent="原始记录";seatRef.append(a);
      }
      if(announce) live.textContent=seatName.textContent+"，"+seatState.textContent+"，"+seatJob.textContent;
    }
    requestDraw(true);
  }
  function toggle(seat) {
    select(selected===seat?null:seat,true);
  }

  window.addEventListener(window.chituContract.events.office,({detail})=>{
    const rows=[...detail.slots,...(detail.unpaired || [])];
    const usable=detail.source.state==="ok";
    const priorJobs=new Map();
    pilgrimBusy=Boolean(usable && (detail.running || []).some(line=>isPilgrimTask(line.name) || isPilgrimTask(line.slot)));
    const assignments=detail.assignments || detail.running || [];
    const newTasks=assignments.filter(item=>item.id && item.slot && !seenJobs.has(item.id));
    for(const item of assignments)if(item.id && item.slot)seenJobs.add(item.id);
    const dispatch=newTasks.find(item=>typeof item.slot==="string");
    if(cuesReady && dispatch){
      const seat=seats.find(seat=>seat.name===seatFor(dispatch.slot));
      if(seat)taskFocus={x:seat.x,z:seat.z+1.22};
      sendDuty(actors[0],taskFocus,"officer",true);
    }
    if(usable && (detail.assignments || detail.running))cuesReady=true;
    for(const seat of seats) if(seat.tone==="run" && seat.job) {
      priorJobs.set(seat.job,priorJobs.has(seat.job)?null:seat);
    }
    for(const seat of seats) {
      const candidates=rows.filter(record=>seatFor(record.seat || record.id)===seat.name);
      const value=usable && candidates.length===1?candidates[0]:null;
      seat.tone=value?.tone || "unknown";
      seat.job=value?.order || "";
      const slotId=value?.id?.toLowerCase();
      const matches=value && detail.running?.filter(item=>typeof item.slot==="string" &&
        (item.slot.toLowerCase()===slotId || seatFor(item.slot)===seat.name));
      const progress=matches?.length===1 ? matches[0].echo?.progress : null;
      const started=matches?.length===1 ? matches[0].echo?.started : "";
      const mark=typeof started==="string" && started.match(/\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})?/);
      const date=mark ? mark[0].replace(" ","T") : "";
      const parsed=date && Date.parse(/(?:Z|[+-]\d{2}:\d{2})$/.test(date)?date:date+"+08:00");
      seat.started=Number.isFinite(parsed)?parsed:Infinity;
      seat.progress=Array.isArray(progress) && progress.length===2 &&
        progress.every(Number.isFinite) && progress[1]>0 && progress[0]>=0 && progress[0]<=progress[1] ?
        progress[0]/progress[1] : -1;
      seat.progressText=seat.progress>=0?"第 "+progress[0]+"/"+progress[1]+" 步":"";
      seat.status=value?.status || (usable?seatLabels.unknown:detail.source.state==="stale"?"数据过期":"数据读不到");
    }
    if(usable){
      for(const [job,seat] of priorJobs)rememberAssignment(job,seat);
      for(const row of detail.running || []){
        const id=seatFor(row.slot);
        if(id && row.name)rememberAssignment(row.name,seats.find(seat=>seat.name===id));
      }
      for(const seat of seats)if(seat.tone==="run" && seat.job)rememberAssignment(seat.job,seat);
    }
    if(usable && detail.receipts) {
      for(const row of detail.receipts) {
        const key=row.task+"|"+row.receipt;
        const observed=priorJobs.has(row.task)?priorJobs.get(row.task):knownAssignments.get(row.task);
        if(deliveriesReady && !delivered.has(key)){
          lastFinished=performance.now();
          if(observed)deliveries.push({seat:observed,task:row.task});
          if(isSalvageTask(row.task))sendDuty(actors[2],{x:3.75,z:-3.57},"salvage",true);
          if(isPilgrimTask(row.task))sendDuty({name:journey.title,...pilgrims[0]},{x:4.5,z:-3.54},"pilgrim",true);
        }
        delivered.add(key);
        if(observed && seatStillAssigned(observed,row.task)===false)knownAssignments.delete(row.task);
      }
      deliveriesReady=true;
    }
    applyLiveSeats();
    updatePatrol();
    workSource=detail.source;
    renderWorkList(workSource);
    if(selected?.group && seats.includes(selected) && !visibleSeat(selected,visibleGroups())) select(null);
    else if(selected) select(selected);
    else requestDraw(true);
  });

  // —— 朝堂席位真状态：改吃实时值班表 live.json（与值班表页同一份真数，每分钟更新），
  // 不再只听派单台账那份槽位账（那份全报空闲）。live.json 席位名 → 朝堂工位名；
  // work-new 已补常设工位（2026-12-05 线5审计问题 4：合同东京组第七席，见
  // workbench-contract.js）；WO 接云端 Work Buddy
  // 的调度助理席、小叶 Codex#1..#6 直对同名工位（2026-12-05 接真数据，老板亲裁）。
  const liveSeatMap=Object.freeze({work:"主会话","work-new":"work-new","work3-new":"work3-new",work4:"work4","work4-new":"work4-new",work5:"work5","专席":"专席",CO:"CO#1",WO:"调度助理","小叶 Codex#1":"小叶 Codex#1","小叶 Codex#2":"小叶 Codex#2","小叶 Codex#3":"小叶 Codex#3","小叶 Codex#4":"小叶 Codex#4","小叶 Codex#5":"小叶 Codex#5","小叶 Codex#6":"小叶 Codex#6","嘉豪 Codex#1":"JH#1","嘉豪 Codex#2":"JH#2","嘉豪 Codex#3":"JH#3","嘉豪 Codex#4":"JH#4","嘉豪 Codex#5":"JH#5","嘉豪 Codex#6":"JH#6",ZZ:"亲妈 1"});
  // live.json 过期殿面标记（2026-12-05 线5审计问题 5，与角柱甲10 同口径）：
  // 席位状态吃 live.json，它超 10 分钟没更新时页面整份拒绝、静默回退台账口径，
  // 满殿冻在旧状态还看不出。现在殿面正上方挂「数据过期」红标（样式与文案同
  // 角柱 pf-stale-badge），数据新鲜时不显；从没读到过一份时不挂（无数据≠过期
  // 数据，角柱同口径）。30 秒独立重判：供数链断后不等下一次刷新也自己冒出来。
  const liveStaleBadge=document.createElement("div");
  liveStaleBadge.className="pf-stale-badge court-live-freshness";
  liveStaleBadge.textContent="数据过期";
  liveStaleBadge.style.cssText="position:absolute;top:10px;left:50%;transform:translateX(-50%);z-index:30;background:#b3261e;color:#fff;border-radius:4px;padding:2px 12px;font-size:15px;font-weight:700;white-space:nowrap;pointer-events:none";
  liveStaleBadge.hidden=true;
  wall.appendChild(liveStaleBadge);
  let liveDataEpoch=0;
  function updateLiveStaleBadge(){
    const stale=!platformSeats && liveDataEpoch>0 && Date.now()/1000-liveDataEpoch>600;
    liveStaleBadge.hidden=!stale;
  }
  setInterval(updateLiveStaleBadge,30000);
  let liveSeats=null, liveWorkingCount=null, wbSeats=null;
  let platformSeats=null, platformGraySeats=new Set();
  const platformTones=Object.freeze({on:"run",stuck:"wait",off:"idle",unknown:"unknown"});
  // 云台把同一席位重复落票时的灰态：只拦这一席的 live 旧灯，不动别的席位。
  const graySeatState=Object.freeze({tone:"unknown",job:"",jobRaw:"",task:"",plain:"",
    queue:[],status:seatLabels.unknown,ticket:null});
  // 朝堂席位的亮屏、光束和在干文字共用主账工位及有效租约。
  const ledgerLampSlots=new Map([["亲妈 2","local-slot-1"],["CO#1","codex-slot-1"]]);
  let ledgerLampBatch=null;
  let paintedLedgerLamps={}, paintedSeatWork={};
  const activeSeatTickets=new Map();
  let leaseTimer;
  function refreshSeatLeases(){
    clearTimeout(leaseTimer);
    activeSeatTickets.clear();
    const now=Date.now();
    const asOf=Date.parse(ledgerLampBatch?.asOf);
    let nextExpiry=Infinity;
    for(const ticket of ledgerLampBatch?.tickets || []){
      const expires=Date.parse(ticket.lease_expiry);
      if(ticket.main_state!=="IN_PROGRESS" || ticket.stale || !(expires>Math.max(now,asOf)))continue;
      if(!activeSeatTickets.has(ticket.slot))activeSeatTickets.set(ticket.slot,ticket);
      nextExpiry=Math.min(nextExpiry,expires);
    }
    if(Number.isFinite(nextExpiry))leaseTimer=setTimeout(refreshSeatLeases,nextExpiry-now);
    if(selected?.group)select(selected);
    else requestDraw(true);
  }
  // 混合口径：云台新鲜时只接管云台列到的席位；云台没列的席位继续走 live.json 旧路。
  function platformSeatState(name){
    if(!platformSeats)return null;
    if(platformGraySeats.has(name))return graySeatState;
    return platformSeats.get(name) || null;
  }
  const usesPlatformSeat=seat=>Boolean(platformSeats &&
    (platformSeats.has(seat.name) || platformGraySeats.has(seat.name)));
  const seatWorkTicket=seat=>{
    const state=platformSeatState(seat.name);
    if(state)return state.ticket;
    return activeSeatTickets.get(ledgerLampSlots.get(seat.name));
  };
  const seatLampOn=seat=>{
    const state=platformSeatState(seat.name);
    if(state)return state.tone==="run";
    return Boolean(seatWorkTicket(seat));
  };
  function platformSeatDetail(seat){
    const state=platformSeatState(seat.name);
    const label=state?.tone==="run" ? "在干活" : state?.status || seatLabels.unknown;
    return [label,state?.ticket?.ticket_no,state?.ticket?.title].filter(Boolean).join(" · ");
  }
  const seatWorkLabel=seat=>screenMode ? (isWorking(seat)?displayName(seat):"") :
    (seatLampOn(seat)?"在干活":"");
  if(!screenMode)window.addEventListener("chitu:ledger-lamps",({detail})=>{
    ledgerLampBatch=detail;
    for(const [seat,button] of buttons){
      const slot=ledgerLampSlots.get(seat.name);
      if(slot)button.title=detail ? slot : "";
    }
    refreshSeatLeases();
  });
  function applyLiveSeats(states=liveSeats){
    if(!states)return;
    for(const [name,state] of states){
      const seat=seats.find(item=>item.name===name);
      if(!seat)continue;
      seat.tone=state.tone;
      seat.job=state.job;
      seat.jobRaw=state.jobRaw;
      seat.queuePlains=state.queue || [];
      seat.status=state.status;
      seat.started=Infinity;
      seat.progress=-1;
      seat.progressText="";
    }
  }
  async function readPlatformSeats(now){
    try{
      const response=await fetch("./platform-state.json",{cache:"no-store",signal:AbortSignal.timeout(8000)});
      if(!response.ok)return null;
      const data=await response.json();
      const at=typeof data?.generated_at==="string" &&
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(data.generated_at) &&
        Date.parse(data.generated_at);
      if(data?.source!=="platform" || !Number.isFinite(at) || Math.abs(now-at)>600000 ||
        !Array.isArray(data.seats) || !Array.isArray(data.tickets) ||
        !data.seats.every(row=>typeof row?.device==="string" && typeof row.seat==="string" &&
          Object.hasOwn(platformTones,row.lamp) &&
          (row.current_ticket===null || typeof row.current_ticket==="string")) ||
        !data.tickets.every(row=>typeof row?.ticket_no==="string" && typeof row.title==="string" &&
          typeof row.device==="string" && typeof row.seat==="string"))return null;

      const names=new Set([...seats,...wbStations].map(seat=>seat.name));
      const states=new Map();
      const gray=new Set();
      const slots=new Map([...ledgerLampSlots].map(([name,slot])=>[slot,name]));
      const tickets=new Map(data.tickets.map(ticket=>[ticket.ticket_no,ticket]));
      const seen=new Set();
      const unmatched=[];
      for(const row of data.seats){
        const key=row.seat.split("（")[0];
        const name=slots.get(key) || (Object.hasOwn(liveSeatMap,key) ? liveSeatMap[key] : key);
        if(!names.has(name)){
          unmatched.push({device:row.device,seat:row.seat});
          continue;
        }
        // 同一席位被云台重复落票：两份都不采纳，置灰并记冲突，交回执侧核对。
        if(seen.has(name)){
          unmatched.push({device:row.device,seat:row.seat});
          gray.add(name);
          states.delete(name);
          continue;
        }
        seen.add(name);
        const tone=platformTones[row.lamp];
        const found=tickets.get(row.current_ticket);
        const ticket=row.current_ticket ? {
          ticket_no:row.current_ticket,
          title:found?.device===row.device && found.seat===row.seat ? found.title : ""
        } : null;
        const job=ticket?.title || "";
        states.set(name,{tone,job,jobRaw:job,task:job,plain:job,queue:[],
          status:tone==="wait" ? "卡住" : seatLabels[tone],ticket});
      }
      if(unmatched.length)console.warn("platform-state.json 席位未匹配或重复",unmatched);
      // 只返回云台真正列到的席位；云台没列的席位交给 live.json，不在这里造灰态。
      return {states,gray};
    }catch(error){
      return null;
    }
  }
  async function refreshLiveSeats(){
    const platform=await readPlatformSeats(Date.now());
    // 云台新鲜：只接管云台列到的席位；云台文件缺失/过期/坏文件：整殿回退 live.json。
    platformSeats=platform ? platform.states : null;
    platformGraySeats=platform ? platform.gray : new Set();
    let data=null, liveFresh=false, nextLive=null, totalWorking=0;
    try{
      // 云台只接管席位。信堆、回执等联动仍使用旧文件的 events。
      const response=await fetch("./live.json",{cache:"no-store",signal:AbortSignal.timeout(8000)});
      if(!response.ok)throw new Error("live.json");
      data=await response.json();
      // 殿面过期标记按最近一份 live.json 的生成时刻判（哪怕这份本身已过期被拒，
      // 标记也要照它的年纪挂出来，见 updateLiveStaleBadge）。
      if(Number.isFinite(data.generatedEpoch))liveDataEpoch=data.generatedEpoch;
      // 生成时间超过 10 分钟视为过期：不拿旧数顶替，保持台账口径。
      liveFresh=Number.isFinite(data.generatedEpoch) && Date.now()/1000-data.generatedEpoch<=600;
      if(!liveFresh)throw new Error("live.json stale");
      const next=new Map();
      const wbNext=new Map();
      let tbhJob=null;   // 唐伯虎名下在干的活（他那个对话的线，第一条在干的为准）
      for(const row of data.seats || []){
        if(row.status==="在干")totalWorking++;
        // 本机活动保留全场计数和唐伯虎固定席位的归属。
        if(row.group===LOCAL_GROUP_NAME){
          const tone=row.status==="在干"?"run":row.status==="空闲"?"idle":"unknown";
          // 唐伯虎的线按对话归属认人：不落动态工位，聚合到他本人席位（见下）。
          if(row.chatId===TANGBOHU_CHAT_ID || (!row.chatId && TANGBOHU_CHAT_TITLES.has(row.chat))){
            if(tone==="run" && !tbhJob)tbhJob={job:row.plain || row.task || "",jobRaw:row.task || ""};
            continue;
          }
          continue;
        }
        // 张小龙团队席位（wb1..wb8）：单存一张表，画人物时照它定姿态与名牌。
        if(/^wb[1-8]$/.test(String(row.name || ""))){
          const tone=row.status==="在干"?"run":row.status==="空闲"?"idle":"unknown";
          wbNext.set(row.name,{tone,task:tone==="run"?(row.task || ""):"",
            plain:tone==="run"?(row.plain || row.task || ""):"",status:row.status || ""});
          continue;
        }
        const name=liveSeatMap[String(row.name || "").split("（")[0]];
        if(!name)continue;
        // 东京探针出错时东京席位全是「未知」，那不是真状态，跳过不覆盖。
        if(data.probeError && row.group==="东京 · 亲爹线")continue;
        const tone=row.status==="在干"?"run":row.status==="空闲"?"idle":"unknown";
        next.set(name,{tone,job:tone==="run"?(row.plain || row.task || ""):"",
          jobRaw:tone==="run"?(row.task || ""):"",status:row.status || "",
          queue:tone==="run" && Array.isArray(row.queue)?row.queue.filter(Boolean):[]});
      }
      // 唐伯虎席位状态只认他那个对话的线：有线在跑＝在干，没线＝空闲（缺行也是没线）。
      if(tbhJob){next.set(TANGBOHU_SEAT,{tone:"run",job:tbhJob.job,jobRaw:tbhJob.jobRaw,status:"在干",queue:[]});}
      else next.set(TANGBOHU_SEAT,{tone:"idle",job:"",jobRaw:"",status:"空闲",queue:[]});
      nextLive=next;
      liveSeats=next;
      wbSeats=wbNext;
    }catch(error){/* live.json 读不到或过期：保持台账口径，云台席位仍照云台灯 */}

    if(platformSeats){
      const merged=new Map();
      if(nextLive){
        // 云台没列到的席位用 live.json 的灯与状态：其余席位保持原样，绝不置灰。
        for(const seat of [...seats,...wbStations])merged.set(seat.name,graySeatState);
        for(const [name,state] of nextLive)merged.set(name,state);
      }
      for(const [name,state] of platformSeats)merged.set(name,state);
      for(const name of platformGraySeats)merged.set(name,graySeatState);
      applyLiveSeats(merged);
    }else if(nextLive){
      // 云台无效：整殿回退 live.json（现行行为保留）。
      applyLiveSeats(nextLive);
    }

    if(platformSeats || nextLive){
      if(liveFresh){
        liveWorkingCount=platformSeats ? (data.seats || []).filter(row=>row.status==="在干").length : totalWorking;
        if(tabletLines?.children[0])tabletLines.children[0].textContent="在干 "+liveWorkingCount;
        processEvents(data.events);
      }
      updatePatrol();
      renderWorkList(workSource);
      if(selected)select(selected);else requestDraw(true);
    }
    updateLiveStaleBadge();
    setTimeout(refreshLiveSeats,30000);
  }
  if(!screenMode)refreshLiveSeats();

  // —— 第二批 · 真状态联动（1506 第 4/10/11/6/9 条）：吃 live.json 的 events 段 ——
  // 纯判断在 events-linkage.mjs（游标去重、回执 done 识别、信堆档位、急件限流、封驳日计数），
  // 动线采样在 court-duty-motion.mjs；这里只做「事件→队列→逐帧推进→画出来」。
  // 开页不补放：intake 首次喂入只立基线。第 9 条皇帝走位优先吃数据侧触发（补件 4：
  // issue 事件带 fromBoss 标记），本页直派的本地触发保留作兜底（见文件尾 chitu:dispatch-sent）。
  const linkage=window.courtEventsLinkage || null;
  const eventIntake=linkage?.createEventIntake() || null;
  const urgentLimiter=linkage?.createUrgentLimiter() || null;
  const rejectDayCounter=linkage?.createDayCounter() || null;
  // 补件 3：当日封驳改读数据段 rejectToday（全天口径）；数据段缺失才用会话内累计兜底。
  let rejectTodaySeg=null;
  function rejectTodayCount(){
    if(rejectTodaySeg) return linkage.beijingDay(Date.now())===rejectTodaySeg.day ? (rejectTodaySeg.count || 0) : 0;
    return rejectDayCounter?.count(Date.now()) ?? 0;
  }
  const urgentTargets=new Map();
  const MINISTER_FRONT={x:officerPosts.minister.x,z:-3.47};   // 宰相站位正下方台阶脚
  const HAIRUI_POST={x:3.65,z:-3.38}, HAIRUI_FRONT={x:3.65,z:-2.55};  // 海瑞坐案后，送卷人立案前南侧
  const HAIRUI_WORKSTATION={x:HAIRUI_POST.x,z:-2.9}; // 画面对齐封驳案前沿，送卷脚点沿用原落位
  let seatPiles=new Map(), actorPiles=new Map(), centralPile=null;
  const completions=[]; let completion=null, completionSample=null, completionQingDone=false;
  const rejectRuns=[]; let rejectRun=null, rejectSample=null, rejectBatchedAt=-Infinity;
  const runnerWait=[]; let runnerRun=null, runnerSample=null;
  const royalQueue=[]; let royalRun=null, royalSample=null;
  const sweepQueue=[]; let sweepRun=null, sweepSample=null;

  function eventTarget(seatName){
    const mapped=linkage?.mapEventSeat(seatName,liveSeatMap);
    if(!mapped)return null;
    if(mapped.type==="actor"){const actor=actors.find(item=>item.name===mapped.name);return actor?{actor}:null;}
    const seat=seats.find(item=>item.name===mapped.name);
    return seat?{seat}:null;
  }
  function applyPile(pile){
    const nextSeats=new Map(), nextActors=new Map();
    let nextCentral=null;
    for(const [slot,info] of Object.entries(pile || {})){
      if(!info || !Number.isFinite(info.count))continue;
      if(slot==="公案"){nextCentral=info;continue;}   // 收件人解析不出的信：中央公案桶（补件 1）
      const mapped=linkage.mapEventSeat(slot,liveSeatMap);
      if(!mapped)continue;
      if(mapped.type==="actor")nextActors.set(mapped.name,info);
      else nextSeats.set(mapped.name,info);
    }
    seatPiles=nextSeats; actorPiles=nextActors; centralPile=nextCentral;
  }
  function queueCompletion(event){
    if(linkage.isReceiptDone(event))return;   // 回执行翻完成不算，只认原件翻完成
    const target=eventTarget(event.seat);
    if(!target || target.actor?.name==="宰相")return;   // 宰相自己的完成不演（走到自己面前没意义）
    completions.push(target);
  }
  function queueReject(event){
    const target=eventTarget(event.seat);
    if(target)rejectRuns.push(target);
  }
  // 第 9 条数据侧触发（补件 4）：老板直派的新发号事件（fromBoss）→ 皇帝走位到收件人桌前；
  // 本页直派的本地广播触发（文件尾 chitu:dispatch-sent）保留作兜底。
  function queueRoyal(event){
    const target=dispatchTarget({seat:event.seat});
    if(target)royalQueue.push(target);
  }
  function queueSweep(event){
    const target=eventTarget(event.seat);
    if(!target)return;   // 对不上工位不演（1506 通用口径：没有账就不演）
    const seatLike=target.seat || {x:target.actor.x,z:target.actor.z,name:target.actor.name};
    sweepQueue.push({seat:seatLike,count:linkage.sweepCount(event)});
  }
  function queueUrgent(item){
    const target=eventTarget(item.seat);
    if(!target)return;   // 收件槽不明确不跑
    urgentTargets.set(item.no,target);
    if(urgentLimiter.offer(item.no)==="run")runnerWait.push(item.no);
  }
  function processEvents(events){
    if(!eventIntake || !events)return;
    const {fresh,urgentFresh,pile,cursor,rejectToday}=eventIntake.push(events);
    if(rejectToday)rejectTodaySeg=rejectToday;
    if(pile)applyPile(pile);
    for(const event of fresh){
      if(event.kind==="done")queueCompletion(event);
      else if(event.kind==="reject"){rejectDayCounter.hit(event.at);queueReject(event);}
      else if(event.kind==="issue" && event.fromBoss)queueRoyal(event);
      else if(event.kind==="sweep")queueSweep(event);
    }
    for(const item of urgentFresh)queueUrgent(item);
    // 事件声效（court-sfx.js）：这一轮新事件交给声效模块分类播放——完工
    // （原件翻完成）/清道夫/新发号/封驳各至多一声；总开关、首次交互、
    // 防抖都在模块里把关。模块不在位或播放失败一律静默，不许影响联动。
    try{window.chituSfx?.notify?.(fresh,linkage?.isReceiptDone);}catch{/* 静默 */}
    wall.dataset.eventsCursor=String(cursor ?? "");
  }

  // 信堆（第 10 条）：worldX/worldZ 是堆底的世界坐标；层数与纸色由 linkage 按件数/年龄定档。
  function drawPileStack(surface,worldX,worldZ,info){
    if(!linkage || !info)return;
    const tier=linkage.pileTier(info.count);
    if(!tier)return;
    const age=linkage.pileAgeClass(info.oldestAt,Date.now());
    const point=projection(worldX,worldZ);
    const unit=point.scale*.17, layerH=Math.max(2,point.scale*.05);
    atDepth(worldZ,()=>{
      surface.save();
      surface.translate(point.x,point.y);
      for(let i=0;i<tier;i++){
        const w=unit*(1-i*.06), off=(i%2?-1:1)*unit*.05;
        surface.fillStyle=age==="fresh"?"#e9dfc8":"#dbb84f";
        surface.strokeStyle="#8a6d3b";surface.lineWidth=Math.max(.5,unit*.06);
        surface.fillRect(off-w/2,-layerH*(i+1),w,layerH*.86);
        surface.strokeRect(off-w/2,-layerH*(i+1),w,layerH*.86);
      }
      if(age==="red"){surface.fillStyle="#b5281c";surface.fillRect(-unit*.55,-layerH*(tier+.5),unit*1.1,layerH*.5);}
      surface.restore();
    });
  }

  // 海瑞（第 6 条）：案与史官案隔中线对称（占地已进 court-zones 的 FIXTURES）。
  // 人物素材先用现成明制交接官图（立/捧卷两态）顶着——海瑞专属坐案看卷/朱笔批卷
  // 素材欠 PC Codex 素材线，已在回执里报纪委。案桌与卷面朱批走画布绘制（同龙案奏折画法）。
  const audienceLines=[
    ["陛下，要先看卡在哪儿吗？","把卡点和下一步说清楚。"],
    ["陛下，要看哪一处的进展？","先说正在经手的那几件。"],
    ["陛下，可要翻看今日台账？","可以，先看看待终验的事。"]
  ];
  const audienceRoutes=chiefAudienceRoute(chief);
  const audienceWalk=audienceRoutes.out.length/.84*1000;
  const lineTime=3600;
  let nextAudience=0,audience=null,audienceSample=null,audienceAudio=null;

  function stopAudienceVoice(){
    audienceAudio?.pause();
    audienceAudio=null;
  }

  function advanceAudience(stamp,moving){
    if(!moving || screenMode){stopAudienceVoice();return;}
    if(!nextAudience)nextAudience=stamp+42000;
    const busy=Boolean(sceneState.current!=="none" || sceneState.pending || manualRoyalWalk() || royalRun || royalQueue.length || delivery);
    if(!audience && !busy && stamp>=nextAudience && wall.dataset.courtMotion==="端坐"){
      audience={start:stamp,script:Math.floor(Math.random()*audienceLines.length),spoken:-1,retreat:null};
    }
    if(!audience)return;
    const age=stamp-audience.start;
    const talkEnd=audienceWalk+2*lineTime;
    if(busy && !audience.retreat && age<talkEnd){
      audience.retreat={at:stamp,walked:Math.min(age,audienceWalk)};
      stopAudienceVoice();
    }
    const retreat=audience.retreat;
    const backAge=retreat?audienceWalk-retreat.walked+stamp-retreat.at:age-talkEnd;
    if(backAge>=audienceWalk){
      stopAudienceVoice();
      audience=null;
      audienceSample=null;
      nextAudience=stamp+150000+Math.random()*100000;
      delete wall.dataset.chiefAudience;
      return;
    }
    let pose,speaker=null,text="";
    const returning=retreat || age>=talkEnd;
    if(returning)pose=trackWalk(audienceRoutes.back,backAge/1000,audienceWalk/1000,"guard");
    else if(age<audienceWalk)pose=trackWalk(audienceRoutes.out,age/1000,audienceWalk/1000,"guard");
    else{
      pose={...audienceRoutes.out.points.at(-1),direction:"right",walking:false,frame:0};
      const line=Math.floor((age-audienceWalk)/lineTime);
      speaker=line===0?"chief":"royal";
      text=audienceLines[audience.script][line];
      if(audience.spoken!==line){
        stopAudienceVoice();
        audience.spoken=line;
        if(soundOn()){
          audienceAudio=new Audio("./assets/court-voice-audience-"+speaker+"-"+audience.script+".mp3");
          audienceAudio.volume=.72;
          audienceAudio.play().catch(()=>{});
        }
      }
    }
    const phase=speaker || (returning?"return":"approach");
    audienceSample={pose,speaker,text,phase};
    wall.dataset.chiefAudience=phase;
  }

  function drawChief(surface,time=0,collect=true){
    const t=(time||0)/1000;
    const pose=audienceSample?.pose || chief;
    const walking=Boolean(pose.walking && imageReady(asset("court-chief-walk-side")));
    const paging=!audience && t%17<2.2;
    const image=asset(walking?"court-chief-walk-side":paging?"court-chief-turn-page":
      Math.floor(t/1.3)%2?"court-chief-inhale":"court-chief-idle");
    const stature=1.73;
    const frames=walking?4:1;
    const point=window.courtProjectGround(projection,pose.x,pose.z);
    const h=point.scale*stature*room.standingProjection*depthScale(pose.z);
    const w=h*(imageReady(image)?image.naturalWidth/frames/image.naturalHeight:.53);
    const hit={seat:chief,x:point.x,y:point.y-h*.48,width:Math.max(w*.55,h*.29),height:h*.55,mode:"待命"};
    if(collect && imageReady(image)){
      const drawn=roleSprite(surface,image,pose,{stature,frames,frame:walking?pose.frame||0:0,groundContact:true,mirror:walking && audienceSample?.phase==="return"});
      if(drawn)drawRoleName("幕僚长",drawn.point,drawn.height,surface,{meters:stature,depthZ:pose.z,standing:personHeight(stature,pose.z)});
      if(time)zoneAudit.check("幕僚长","chief",pose.x,pose.z,{desks:deskZones});
      movingHits.set(chief,hit);
    }
    return hit;
  }

  // 清理事件按台账触发，原角色在杂役位、工位前和回程使用各自的动作。
  function drawSweeper(surface){
    const pose=sweepSample?.pose;
    const at=pose || SWEEPER_HOME;
    const sprite=pose?.sprite || "idle";
    const image=asset("court-sweeper-"+sprite);
    if(!imageReady(image))return;
    const direction=pose?.direction;
    const walking=sprite==="walk" || sprite==="return";
    // 去程素材向右，提袋回程素材向左。两张各自跟行进方向翻面。
    const mirror=walking && (sprite==="return"?direction==="right":direction==="left");
    const drawn=roleSprite(surface,image,{...at,direction:null},{stature:1.06,mirror,groundContact:true});
    if(pose)zoneAudit.check("清道夫","sweeper",pose.x,pose.z,{desks:deskZones});
    if(drawn)drawRoleName("清道夫",drawn.point,drawn.height,surface,{meters:1.06,depthZ:at.z,standing:personHeight(1.06,at.z)});
  }

  function drawHairui(surface,time){
    const batched=Boolean(time && time-rejectBatchedAt<2600);
    const composite=asset(batched?"court-hairui-workstation-mark":"court-hairui-workstation-read");
    const workImage=imageReady(composite) ? composite : asset("court-hairui-workstation-read");
    if(imageReady(workImage)){
      const post=HAIRUI_WORKSTATION;
      // 屏幕烘焙在海瑞合成图内。沿内屏轮廓绘制熄屏，保留原人物、桌子和封驳动作。
      const screenOff=screenMode ? null : [[.197,.142],[.402,.121],[.425,.302],[.222,.333]];
      const drawn=roleSprite(surface,workImage,post,{stature:profiles.officer*(profiles.seatedRatio/.72),groundContact:true,screenOff});
      if(screenOff)paintedSeatWork["海瑞"]={slot:null,lit:false,label:"",image:workImage.getAttribute("src"),
        activeImage:false,ticket:null,x:drawn.point.x,y:drawn.point.y};
      drawRoleName("海瑞",drawn.point,drawn.height,surface,{meters:profiles.officer,depthZ:post.z,standing:personHeight(profiles.officer,post.z)});
      return;
    }
    const deskPoint=projection(HAIRUI_POST.x,-3.02);
    const dw=deskPoint.scale*1.34*depthScale(-3.02), dh=dw*.30;
    atDepth(HAIRUI_POST.z-.03,()=>{
      surface.save();
      surface.translate(deskPoint.x,deskPoint.y);
      if(imageReady(emptyDesk)){
        const height=dw*emptyDesk.naturalHeight/emptyDesk.naturalWidth;
        surface.drawImage(emptyDesk,-dw*.73,-height,dw,height);
        surface.restore();
        return;
      }
      surface.fillStyle="#160b0660";surface.beginPath();surface.ellipse(0,1,dw*.5,dh*.16,0,0,Math.PI*2);surface.fill();
      const wood=surface.createLinearGradient(0,-dh,0,0);
      wood.addColorStop(0,"#4a200f");wood.addColorStop(1,"#241005");
      surface.fillStyle=wood;surface.fillRect(-dw/2,-dh,dw,dh);
      surface.strokeStyle="#d9a85a";surface.lineWidth=Math.max(.6,dw*.008);surface.strokeRect(-dw/2,-dh,dw,dh);
      // 案上卷宗；封驳批红时落一道朱痕。
      surface.fillStyle="#ead9ae";surface.fillRect(-dw*.16,-dh*1.10,dw*.32,dh*.20);
      surface.strokeStyle="#8a6d3b";surface.strokeRect(-dw*.16,-dh*1.10,dw*.32,dh*.20);
      if(batched){surface.fillStyle="#c0271b";surface.fillRect(-dw*.11,-dh*1.045,dw*.20,dh*.07);}
      surface.restore();
    });
    const image=asset(batched?"court-hairui-mark":"court-hairui-read");
    if(imageReady(image)){
      const drawn=roleSprite(surface,image,HAIRUI_POST,{stature:profiles.officer*(profiles.seatedRatio/.72),frames:1});
      if(drawn)drawRoleName("海瑞",drawn.point,drawn.height,surface,{meters:profiles.officer,depthZ:HAIRUI_POST.z,standing:personHeight(profiles.officer,HAIRUI_POST.z)});
    }
    // 封驳牌已撤（老板 2026-12-05 裁：海瑞就是封驳，不需要特意给他立一块牌）——
    // 殿上不再画「今日封驳 N 件」牌；计数本身保留（联动状态 rejectToday 仍在供数）。
  }

  function advanceLinkage(stamp,moving){
    if(!moving)return;
    // 第 4 条：完成交接（队列依次演，不重叠不漏）
    if(!completion && completions.length){
      const next=completions.shift();
      completion={...next,started:stamp,armed:false};
      completionSample=null; completionQingDone=false;
      if(next.actor)sendDuty(next.actor,MINISTER_FRONT,"officer",true);   // 纪委本人完成：他自己走过去交
      else completion.plan=seatErrandPlan(next.seat,MINISTER_FRONT);
      wall.dataset.linkDone=next.seat?.name || next.actor?.name || "";
    }
    if(completion?.plan){
      completionSample=sampleSeatErrand(completion.plan,(stamp-completion.started)/1000);
      if(completionSample?.phase==="dwell" && !completionQingDone){completionQingDone=true;if(soundOn())qing();}
      if(!completionSample){completion=null;delete wall.dataset.linkDone;}
    }else if(completion?.actor){
      if(roleMoves.has(completion.actor.name))completion.armed=true;
      else if(completion.armed){if(soundOn())qing();completion=null;delete wall.dataset.linkDone;}
    }
    // 第 6 条：封驳送卷
    if(!rejectRun && rejectRuns.length){
      const next=rejectRuns.shift();
      rejectRun={...next,started:stamp,armed:false};
      rejectSample=null;
      if(next.actor){
        sendDuty(next.actor,HAIRUI_FRONT,"officer",true);
        rejectRun.ceremonyAt=stamp+roleRoute(next.actor,HAIRUI_FRONT,"officer").out.length/1.03*1000;
      }else rejectRun.plan=seatErrandPlan(next.seat,HAIRUI_FRONT,{via:"aisle"});
      wall.dataset.linkReject=next.seat?.name || next.actor?.name || "";
    }
    if(rejectRun?.plan){
      rejectSample=sampleSeatErrand(rejectRun.plan,(stamp-rejectRun.started)/1000);
      if(rejectSample?.phase==="dwell" && rejectBatchedAt<rejectRun.started)rejectBatchedAt=stamp;
      if(!rejectSample){rejectRun=null;delete wall.dataset.linkReject;}
    }else if(rejectRun?.actor){
      if(roleMoves.has(rejectRun.actor.name))rejectRun.armed=true;
      if(rejectRun.armed && stamp>=rejectRun.ceremonyAt && rejectBatchedAt<rejectRun.started)rejectBatchedAt=stamp;
      if(rejectRun.armed && !roleMoves.has(rejectRun.actor.name)){rejectRun=null;delete wall.dataset.linkReject;}
    }
    // 第 11 条：急件跑腿（限流器管一分钟 3 趟，余数在急递匣里等窗口）
    if(!runnerRun && runnerWait.length){
      const no=runnerWait.shift(), target=urgentTargets.get(no);
      if(target){
        const seatLike=target.seat || {x:target.actor.x,z:target.actor.z};
        runnerRun={no,plan:runnerPlan(seatLike),started:stamp,seat:target.seat || null};
        runnerSample=null;
        if(soundOn())drum();
        wall.dataset.linkUrgent=String(no);
      }
    }
    if(runnerRun){
      runnerSample=sampleRunner(runnerRun.plan,(stamp-runnerRun.started)/1000);
      if(!runnerSample){
        runnerRun=null;delete wall.dataset.linkUrgent;
        const next=urgentLimiter?.release();
        if(next!=null)runnerWait.push(next);
      }
    }
    // 第 9 条：皇帝走位（连派依次走，不瞬移）
    if(!royalRun && !manualRoyalWalk() && royalQueue.length){
      const target=royalQueue.shift();
      royalRun={plan:royalErrandPlan(target.point),started:stamp,target};
      royalSample=null;
      wall.dataset.linkRoyal=target.label;
    }
    if(royalRun){
      royalSample=sampleRoyalErrand(royalRun.plan,(stamp-royalRun.started)/1000);
      if(!royalSample){royalRun=null;royalSample=null;delete wall.dataset.linkRoyal;}
    }
    // 第 8 条：清道夫出场（队列依次演，一次清理只演一次——去重在 intake 按记录唯一号）
    if(!sweepRun && sweepQueue.length){
      const next=sweepQueue.shift();
      sweepRun={...next,plan:sweeperPlan(next.seat),started:stamp};
      sweepSample=null;
      wall.dataset.linkSweep=next.seat?.name || "";
    }
    if(sweepRun){
      sweepSample=sampleSweeper(sweepRun.plan,(stamp-sweepRun.started)/1000);
      if(!sweepSample){sweepRun=null;sweepSample=null;delete wall.dataset.linkSweep;}
    }
    wall.dataset.linkState=JSON.stringify({
      done:completions.length+(completion?1:0),reject:rejectRuns.length+(rejectRun?1:0),
      box:urgentLimiter?.boxCount() ?? 0,rejectToday:rejectTodayCount(),
      central:centralPile?.count ?? 0,
      royal:royalRun?.target.label || null,sweep:sweepQueue.length+(sweepRun?1:0)});
  }

  function drawLinkage(surface,time){
    drawHairui(surface,time);
    drawChief(surface,time);
    drawSweeper(surface,time);
    // 工位办差的人：第 4 条交接、第 6 条送卷共用画法（走时用交接走帧，停时捧卷/空手官图）
    for(const [run,sample,id] of [[completion,completionSample,"交接人"],[rejectRun,rejectSample,"送卷人"]]){
      if(!run?.plan || !sample)continue;
      const pose=sample.pose, dynasty=run.seat?.group.dress?.[1];
      let image=null,frames=1,frame=0;
      if(pose.walking){
        const picked=dynastyWalkImage(dynasty,pose.direction,
          dynasty ? asset("court-handoff-official-"+dynasty) : null);
        image=picked.image;frames=picked.frames;frame=picked.frames>1?(pose.frame || 0):0;
      }
      else if(dynasty)image=asset("court-handoff-official-"+dynasty+(pose.carrying?"":"-empty"));
      if(!imageReady(image)){image=recovery;frames=1;frame=0;}
      roleSprite(surface,image,pose,{stature:profiles.officer*(pose.stance ?? 1),frames,frame,tint:seatTintOf(run.seat)});
      zoneAudit.check(id,"courier",pose.x,pose.z,{desks:deskZones});
    }
    // 跑腿（第 11 条）：有源头工位时按其朝代选条＋座位滤镜、停步用本朝代官图（与交接/交货同口径）；
    // 无源头工位（常驻人物处）保持共用图裸画。
    if(runnerRun && runnerSample){
      const pose=runnerSample.pose, runnerDynasty=runnerRun.seat?.group?.dress?.[1];
      let image=null,frames=4,frame=pose.frame || 0;
      if(pose.walking)image=walkImage(runnerDynasty,pose.direction);
      else if(runnerDynasty && imageReady(asset("court-handoff-official-"+runnerDynasty))){
        image=asset("court-handoff-official-"+runnerDynasty);frames=1;frame=0;
      }
      else image=asset("court-handoff-front");
      if(!imageReady(image)){image=recovery;frames=1;frame=0;}
      roleSprite(surface,image,pose,{stature:profiles.officer,frames,frame,tint:seatTintOf(runnerRun.seat),anchorFeet:true});
      zoneAudit.check("跑腿","courier",pose.x,pose.z,{desks:deskZones});
    }
    // 急递匣（第 11 条）：殿门口计数，只在有余件时出现
    const box=urgentLimiter?.boxCount() || 0;
    if(box>0 && RUNNER_DOOR){
      const signPoint=projection(RUNNER_DOOR.x+1.2,RUNNER_DOOR.z);
      const font=nameFont("team",personHeight(profiles.officer,RUNNER_DOOR.z));
      atDepth(RUNNER_DOOR.z,()=>drawTeamPlaque(surface,["急递匣 "+box+" 件"],signPoint.x,signPoint.y,font));
    }
    // 常驻人物站位前的信堆（宰相/纪委，第 10 条）
    for(const [name,info] of actorPiles){
      const actor=actors.find(item=>item.name===name);
      if(actor)drawPileStack(surface,actor.x+.62,actor.z+.42,info);
    }
    // 公案已挪进左上角柱（纪委 2026-12-04 定，老板口径）：殿上不再画纸堆、不再挂牌，
    // 角柱是唯一出处，免得两处数对不上。centralPile 的解析保留（干件数等逻辑还吃这个数），
    // 角柱数据走 panel-features 的 gongan 字段（读 live.json 的 pile 桶）。
  }

  function rememberAssignment(job,seat){
    if(seat===undefined)return;
    const previous=knownAssignments.get(job);
    if(!knownAssignments.has(job) || previous===seat)knownAssignments.set(job,seat);
    else knownAssignments.set(job,null);
    if(knownAssignments.size>384)knownAssignments.delete(knownAssignments.keys().next().value);
  }
  const seatStillAssigned=(seat,job)=>seat.tone==="run" && seat.job===job;

  function isWorking(seat){return seat.tone==="run" && ![delivery,...deliveries].some(item=>item?.seat===seat && item.task===seat.job);}

  // 「谁在干活」名单不上画面（1012：亮屏挂名的工位就是名单）；只留在干件数给史官动作用。
  function renderWorkList(source) {
    workingCount=source?.state==="ok" ? seats.filter(isWorking).length : null;
    // 模特队接线：把「正在干活」的工位按开工先后喂给接线层。接线层只读数据、不写 DOM，
    // 不触发 MutationObserver，也不碰 renderKey / pfSig 防冻守卫。开关关着时自动不上场。
    // 每行带本组 depth：接线层据此推导陪站姿态（低位 crawl、标准 kneel）。
    window.setModelTeamSeats?.([
      ...seats.filter(isWorking).map(seat=>({id:seat.name,tone:seat.tone,started:seat.started,depth:seat.group?.depth})),
      ...wbStations.filter(station=>(platformSeatState(station.name) || wbSeats?.get(station.name))?.tone==="run")
        .map(station=>({id:station.name,tone:"run",started:Infinity,depth:station.group?.depth}))
    ]);
  }
  renderWorkList();

  window.addEventListener(window.chituContract.events.officeRoles,({detail})=>{
    for(const actor of actors) {
      const record=detail.find(row=>row.name===actor.name);
      actor.tone=record?.tone || "unknown";
      actor.status=record?.status;
      actor.job=record?.task;
    }
    if(selected) select(selected);else requestDraw(true);
  });

  function requestDraw(force=false) {
    if(force===true) positionKey="";
    if(!scheduled) scheduled=requestAnimationFrame(render);
  }
  function polynomial(a,b,t){return a+(b-a)*t;}
  function clamp(value,min,max){return Math.min(max,Math.max(min,value));}

  function sceneScale(width,height) {
    const sx=width/overview.width;
    const sy=height/(overview.depth+(screenMode?0:roofSpace));
    if(width>=740) return {x:sx,z:Math.min(sy,sx*1.48)};
    return {x:sx,z:sx*1.31};
  }

  function makeProjection(width,height) {
    const base=sceneScale(width,height);
    const sx=base.x*camera.zoom,sz=base.z*camera.zoom;
    const target=camera.target || overview;
    const reserved=screenMode?0:roofSpace*base.z/2;
    const centerY=height*.50+reserved;
    const surfaceWidth=screenMode?Math.max(overview.width*sx,2*overview.depth*sz)
      :Math.max(1.2*overview.width*sx,2*overview.depth*sz);
    const horizontal=Math.min(screenMode?overview.width/2:overview.width/2+sideSpace,
      Math.max(0,(surfaceWidth-width)/(2*sx)));
    const top=-overview.depth/2-(screenMode?0:roofSpace);
    const bottom=overview.depth/2+(screenMode?0:lowerSpace);
    const targetX=clamp(target.x,-horizontal,horizontal);
    const targetZ=clamp(target.z,Math.min(0,top+centerY/sz),
      Math.max(0,bottom-(height-centerY)/sz));
    return (x,z)=>({x:width/2+(x-targetX)*sx,y:centerY+(z-targetZ)*sz,scale:Math.min(sx,sz)});
  }

  function face(points,fill,stroke,width=1,surface=ctx) {
    surface.beginPath();
    points.forEach((point,i) => i ? surface.lineTo(point.x,point.y) : surface.moveTo(point.x,point.y));
    surface.closePath();
    if (fill) { surface.fillStyle=fill; surface.fill(); }
    if (stroke) { surface.strokeStyle=stroke; surface.lineWidth=width; surface.stroke(); }
  }

  function line(points, color, width=1, surface=ctx) {
    surface.beginPath();
    points.forEach((point,i) => i ? surface.lineTo(point.x,point.y) : surface.moveTo(point.x,point.y));
    surface.strokeStyle=color;
    surface.lineWidth=width;
    surface.stroke();
  }

  function plate(x,z,width,height,fill,edge) {
    const left=x-width/2,right=x+width/2,back=z-height/2,front=z+height/2;
    face([projection(left,back),projection(right,back),projection(right,front),projection(left,front)],fill,edge);
  }

  let obstacles=[], dogs=[], depthLayers=[], trackedNames=[], guardMeasurement, typing=[];
  const atDepth=(z,paint)=>depthLayers.push({z,paint});
  const spriteBox=(x,y,w,h)=>({left:x-w/2,top:y-h,right:x+w/2,bottom:y});
  const intersects=(a,b)=>a.left<b.right+2 && a.right>b.left-2 && a.top<b.bottom+2 && a.bottom>b.top-2;
  // 名牌一把尺（1012 第一节、1090 第 3 条）：字高按人物身高定比例——
  //   队牌＝该队首排人身高 ×0.22（粗）；角色名牌＝本人身高 ×0.20（中粗）；工位名牌＝该座位人物身高 ×0.17（常规）。
  //   全景下限 9、上限 18 像素；放大视图时跟人一起放大。会走动的人，牌底离头顶固定 0.12 米，跟人走，不避让、不消失；
  //   两块叠住时不挪地方，景深靠后、级别低的那块淡到 30%。全场一种字体、一种描边。
  const NAME_FONT="'Noto Serif CJK SC','Source Han Serif SC','Songti SC','STSong','SimSun',serif";
  const NAME_LEVELS={team:{k:.22,weight:700},role:{k:.20,weight:600},seat:{k:.17,weight:400}};
  const GROUP_PLAQUE_SCALE=.48;
  const unoutlinedRoles=new Set(["纪委","宰相","史官"]);
  let nameplates=[];
  function nameFont(level,personPx){
    const zoom=camera.zoom;
    return clamp(personPx*NAME_LEVELS[level].k/zoom,9,18)*zoom;
  }
  function personHeight(meters,z){
    return projection(0,z).scale*meters*room.standingProjection*depthScale(z);
  }
  function queueName(text,{x,footY,height,meters=1.70,fontBase=height,depthZ=0,priority=2}){
    const font=nameFont("role",fontBase);
    const bottom=footY-height-.12*fontBase/meters;
    nameplates.push({text,x,y:bottom-font*.55,font,level:"role",depthZ,priority});
  }
  function queueSeatName(text,x,y,personPx,depthZ){
    const font=nameFont("seat",personPx);
    nameplates.push({text,x,y:y+font*.55,font,level:"seat",depthZ,priority:1});
  }
  function paintNames(surface){
    surface.save();
    surface.textAlign="center";
    surface.textBaseline="middle";
    surface.lineJoin="round";
    for(const n of nameplates){
      surface.font=NAME_LEVELS[n.level].weight+" "+n.font+"px "+NAME_FONT;
      n.width=surface.measureText(n.text).width;
      n.box={left:n.x-n.width/2-2,right:n.x+n.width/2+2,top:n.y-n.font*.6,bottom:n.y+n.font*.6,text:n.text};
      n.alpha=1;
    }
    for(let i=0;i<nameplates.length;i++)for(let j=i+1;j<nameplates.length;j++){
      const a=nameplates[i],b=nameplates[j];
      if(!intersects(a.box,b.box))continue;
      const lose=(a.priority-b.priority) || (a.depthZ-b.depthZ);
      (lose<0?a:b).alpha=.3;
    }
    for(const n of nameplates){
      surface.globalAlpha=n.alpha;
      surface.font=NAME_LEVELS[n.level].weight+" "+n.font+"px "+NAME_FONT;
      if(!unoutlinedRoles.has(n.text)){
        surface.strokeStyle="#1c120ce6";
        surface.lineWidth=Math.max(1,n.font*.09);
        surface.strokeText(n.text,n.x,n.y);
      }
      surface.fillStyle=n.level==="seat"?"#fbf1dc":"#fff3da";
      surface.fillText(n.text,n.x,n.y);
      teamTags.push(n.box);
    }
    surface.restore();
  }
  // 队牌：木牌（深漆底、细金边、金字），永远画出来，不参与避让；放在队区首排上方固定距离、左对齐。
  // 进深排序里按「首排后面一点」入层，所以从牌前面走过的人会挡住牌，牌不躲（1019 第四节、1090 第 1 条）。
  function drawTeamPlaque(surface,lines,left,bottom,font,rightLimit=Infinity){
    surface.save();
    const sub=font*.62;
    surface.font="700 "+font+"px "+NAME_FONT;
    const [,title,seatCount]=lines[0].match(/^(.*?)( · \d+ 席)$/u) || [null,lines[0],""];
    const titleWidth=surface.measureText(title).width;
    surface.font="600 "+font*.8+"px "+NAME_FONT;
    const seatCountWidth=seatCount ? surface.measureText(seatCount).width : 0;
    const w1=titleWidth+seatCountWidth;
    surface.font="500 "+sub+"px "+NAME_FONT;
    const w2=lines[1]?surface.measureText(lines[1]).width:0;
    const padX=font*.5,padY=font*.28;
    const w=Math.max(w1,w2)+padX*2, h=font*1.12+(lines[1]?sub*1.2:0)+padY*2;
    if(left<rightLimit && left+w>rightLimit)left=rightLimit-w;
    const top=bottom-h;
    const wood=surface.createLinearGradient(0,top,0,bottom);
    wood.addColorStop(0,"#4a200f");wood.addColorStop(.5,"#2c1208");wood.addColorStop(1,"#1d0b05");
    surface.shadowColor="#000a";surface.shadowBlur=font*.4;surface.shadowOffsetY=font*.12;
    surface.beginPath();surface.roundRect(left,top,w,h,font*.18);surface.fillStyle=wood;surface.fill();
    surface.shadowColor="transparent";
    surface.lineWidth=Math.max(1,font*.08);surface.strokeStyle="#d9a85a";surface.stroke();
    surface.beginPath();surface.roundRect(left+font*.16,top+font*.16,w-font*.32,h-font*.32,font*.1);
    surface.lineWidth=Math.max(.5,font*.04);surface.strokeStyle="#d9a85a77";surface.stroke();
    const gold=surface.createLinearGradient(0,top,0,bottom);
    gold.addColorStop(0,"#fff0c4");gold.addColorStop(.45,"#f2c873");gold.addColorStop(1,"#c48a35");
    surface.fillStyle=gold;surface.textBaseline="top";surface.textAlign="left";
    surface.font="700 "+font+"px "+NAME_FONT;
    surface.fillText(title,left+padX,top+padY);
    if(seatCount){
      surface.font="600 "+font*.8+"px "+NAME_FONT;
      surface.fillText(seatCount,left+padX+titleWidth,top+padY+font*.15);
    }
    if(lines[1]){surface.font="500 "+sub+"px "+NAME_FONT;surface.fillStyle="#e9cf98";surface.fillText(lines[1],left+padX,top+padY+font*1.12);}
    surface.restore();
    teamTags.push({left,top,right:left+w,bottom,text:lines[0]});
  }

  const wbIdleFringeCrop={"ming-crane":38,"qing-crane":67,"tang-purple":4};
  function drawFurniture(seat,surface=ctx,time=0,paint=true) {
    const {x,z}=seat;
    const ticket=seatWorkTicket(seat);
    const active=screenMode ? isWorking(seat) : seatLampOn(seat);
    const idle=seat.tone==="idle" || (!screenMode && seat.tone==="run" && !active);
    const on=selected===seat;
    const scale=projection(x,z).scale;
    const anchor=projection(x,z+.64);
    const widthM=seat.group.depth<5 ? room.workstationNarrowM : room.workstationWideM;
    let w=scale*widthM*depthScale(z);
    const away=(delivery?.seat===seat && Boolean(handoffPose?.worker) && imageReady(emptyDesk)) || awaySeats.has(seat);
    const imageIndex=(active?0:3)+(seat.group.deskVariation ?? groups.indexOf(seat.group)%3);
    const uniform=seat.group.dress && asset("court-uniform-"+seat.group.dress[0]+"-"+(active?"active":"rest"));
    const choice=imageReady(uniform) ? uniform : desks[imageIndex];
    const image=away || (!active && seat.tone==="unknown") ? emptyDesk : imageReady(choice) ? choice :
      active && imageReady(deskOn) ? deskOn : idle && imageReady(resting) ? resting : station;
    const aspect=imageReady(image) ? image.naturalHeight/image.naturalWidth : 1;
    const depthGap=projection(x,z+(seat.group.depth<5?1.64:2.05)).y-projection(x,z).y;
    w=Math.min(w,(depthGap*.66)/aspect);
    const h=w*aspect;
    const hit={seat,x:anchor.x,y:anchor.y-h*.49,width:w*.54,height:h*.57};
    if(!paint)return hit;
    if(!imageReady(image))return hit;
    obstacles.push(spriteBox(anchor.x,anchor.y,w,h));
    surface.save();
    surface.fillStyle="#070c1689";
    surface.beginPath();
    surface.ellipse(anchor.x,anchor.y-scale*.05,w*.45,scale*.13,0,0,Math.PI*2);
    surface.fill();
    if(on && surface===ctx) {
      plate(x,z,1.83,1.56,"#328d9039","#9bffdfb8");
    }
    if(imageReady(image)) {
      const contact=frameGroundContact(image,image.naturalWidth,0);
      const bottomGap=contact ? h*(1-contact.bottom/image.naturalHeight) : 0;
      surface.translate(anchor.x,anchor.y+bottomGap);
      if(x>0) surface.scale(-1,1);
      surface.filter=["none","brightness(0.87) saturate(0.86)","brightness(1.12) saturate(0.93)"][seat.variant];
      // 朝堂页：空闲工位压暗，与在干的提亮＋打字＋光束一眼分开（大屏页不走这条）。
      if(!screenMode && idle)surface.filter=(surface.filter==="none"?"":surface.filter+" ")+"brightness(0.68) saturate(0.75)";
      const crop=!active && image===uniform && wbStations.includes(seat) ? wbIdleFringeCrop[seat.group.dress[0]] : 0;
      if(crop){
        const top=h*crop/image.naturalHeight;
        surface.drawImage(image,0,crop,image.naturalWidth,image.naturalHeight-crop,-w/2,-h+top,w,h-top);
      }else{
        surface.drawImage(image,-w/2,-h,w,h);
      }
      // 唐伯虎的休息图也带亮屏，沿原图内屏轮廓熄屏。
      if(!screenMode && !active && !away && image===uniform && seat.name===TANGBOHU_SEAT){
        face([[.217,.169],[.435,.147],[.466,.314],[.247,.356]].map(([x,y])=>({x:(x-.5)*w,y:(y-1)*h})),
          "#151719",null,1,surface);
      }
      if(active && !away && image===deskOn) {
        const sx=-w/2,sy=-h;
        face([[.264,.128],[.53,.071],[.536,.266],[.27,.311]].map(([x,y])=>({x:sx+x*w,y:sy+y*h})), "#88dfd4c9",null,1,surface);
        for(const [start,end,y] of [[.30,.47,.171],[.30,.43,.205],[.30,.49,.239]]) {
          line([{x:sx+start*w,y:sy+y*h},{x:sx+end*w,y:sy+(y-.022)*h}],"#163d49",1,surface);
        }
      }
      if(active && time && !away && patrolFrame.chat?.id!==seat.name && (image===choice || image===deskOn)) {
        // 第二轮复盘（纪委亲验第一轮不过后逐张量原图）：在用的三张朝服在干图（tang-purple/tang-green/
        // ming-crane）全是同一侧身构图、根本没有正身图；双手与整块键盘的真位置在图面 x≈0.27–0.56、
        // y≈0.33–0.50。第一轮窗（x 0.23–0.45、y 0.385–0.50）只罩住左手与左半键盘，右手整只在窗外，
        // 且动作是整窗纹理横跳——手臂轮廓一动不动，全景尺度下肉眼按手臂比对等于零位移。
        // 第二轮：朝堂页对朝服图改双手分区连续下压——左手窗 x[-0.23w,-0.045w]、右手窗 x[-0.055w,0.06w]，
        // 同高 y[-0.67h,-0.495h]（即图面 x 0.27–0.56、y 0.33–0.505，双手＋键盘全罩住）；两手各以不同
        // 周期（233ms/317ms）上下浮动（0.002h–0.038h），相位互不重合，任意两帧必有一只手位置不同。
        // 大屏页与非朝服图（deskOn 兜底）保持旧窗旧幅度，行为不变。
        const uniformPose=image===choice && Boolean(uniform?.naturalWidth);
        const bigTaps=uniformPose && !screenMode;
        if(bigTaps){
          const center=anchor.x+(x>0?1:-1)*w*.085;
          typing.push({seat:seat.name,left:center-w*.145,top:anchor.y-h*.67,right:center+w*.145,bottom:anchor.y-h*.495});
          const dyL=(.020+.018*Math.sin(time/233+seat.x*7+seat.z*3))*h;
          const dyR=(.020+.018*Math.sin(time/317+seat.x*5-seat.z*2))*h;
          for(const [px0,px1,dy] of [[-.23,-.045,dyL],[-.055,.06,dyR]]){
            surface.save();
            surface.beginPath();
            surface.rect(w*px0,-h*.67,w*(px1-px0),h*.175);
            surface.clip();
            surface.drawImage(image,-w/2,-h+dy,w,h);
            surface.restore();
          }
        }else{
          const center=anchor.x+(x>0?-1:1)*w*.0275;
          typing.push({seat:seat.name,left:center-w*.064,top:anchor.y-h*.67,right:center+w*.064,bottom:anchor.y-h*.59});
          const taps=[0,.007,-.005,.004];
          const shift=taps[Math.floor(time/210+seat.x*7+220)%taps.length];
          // Animate the hands over the keyboard while anchoring the desk and monitor.
          surface.save();
          surface.beginPath();
          surface.moveTo(w*-.025,-h*.64);
          surface.lineTo(w*.075,-h*.67);
          surface.lineTo(w*.09,-h*.61);
          surface.lineTo(w*-.035,-h*.59);
          surface.closePath();
          surface.clip();
          surface.drawImage(image,-w/2+shift*w,-h-Math.abs(shift)*h*.56,w,h);
          surface.restore();
        }
      }
      surface.filter="none";
      // 第 10 条：桌角信堆（events.pile 定件数与最老一封的年龄档）
      const pileInfo=seatPiles.get(seat.name);
      if(pileInfo)drawPileStack(surface,seat.x+(widthM/2-.28),seat.z+.48,pileInfo);
      const lampOn=screenMode ? active && !away : active;
      if(!screenMode){
        const slot=ledgerLampSlots.get(seat.name) || null;
        const label=awaySeats.has(seat) ? "" : seatWorkLabel(seat);
        const position={x:anchor.x,y:anchor.y};
        paintedSeatWork[seat.name]={slot,lit:lampOn,label,image:image.getAttribute("src"),
          activeImage:active && !away,ticket:ticket?.ticket_no || null,...position};
        if(slot && ledgerLampBatch)paintedLedgerLamps[slot]={seat:seat.name,label:displayName(seat),
          lit:lampOn,...position,asOf:ledgerLampBatch.asOf,
          tickets:ledgerLampBatch.tickets.filter(row=>row.slot===slot).map(row=>row.ticket_no)};
      }
      if(lampOn){
        // 朝堂页：光束呼吸闪烁（透明度 0.24↔0.50，周期约 3.3s），静帧截图也能分辨；大屏页保持原静态光束（0.37）。
        const glowA=!screenMode && time ? .37+.13*Math.sin(time/520+seat.x*3.1+seat.z) : .37;
        const beam=surface.createRadialGradient(-w*.12,-h*.56,0,-w*.12,-h*.56,w*.38);
        beam.addColorStop(0,"rgba(175,255,242,"+glowA.toFixed(3)+")");
        beam.addColorStop(1,"rgba(175,255,242,0)");
        surface.fillStyle=beam;
        surface.fillRect(-w*.50,-h*.82,w*.82,h*.50);
      }
    }
    surface.restore();
    return hit;
  }




  function controlDeck() {
    const {x,z}=control;
    const start=projection(x-6.15,z-1.25),end=projection(x+6.15,z+1.25);
    controlBox={left:start.x,right:end.x,top:start.y,bottom:end.y};
  }

  function drawRoleName(text,point,height,surface,{meters=1.70,depthZ=0,standing=height}={}){
    queueName(text,{x:point.x,footY:point.y,height,meters,fontBase:standing,depthZ});
  }

  const groundContacts=new WeakMap();
  function frameGroundContact(image,frameWidth,frame){
    let frames=groundContacts.get(image);
    if(!frames)groundContacts.set(image,frames=new Map());
    if(frames.has(frame))return frames.get(frame);
    const sample=document.createElement("canvas");
    sample.width=frameWidth;
    sample.height=image.naturalHeight;
    const scan=sample.getContext("2d",{willReadFrequently:true});
    const {width,height}=sample;
    scan.drawImage(image,frame*frameWidth,0,frameWidth,height,0,0,width,height);
    const pixels=scan.getImageData(0,0,width,height).data;
    let top=height,bottom=-1;
    for(let y=0;y<height;y++){
      for(let x=0;x<width;x++){
        if(pixels[(y*width+x)*4+3]<96)continue;
        top=Math.min(top,y);
        bottom=y;
      }
    }
    let contact=null;
    if(bottom>=top){
      let low=width,high=-1;
      for(let y=Math.max(top,bottom-Math.floor((bottom-top)*.04));y<=bottom;y++){
        for(let x=0;x<width;x++){
          if(pixels[(y*width+x)*4+3]<96)continue;
          low=Math.min(low,x);
          high=Math.max(high,x);
        }
      }
      contact={x:(low+high+1)/2,bottom:bottom+1,height:bottom-top+1};
    }
    frames.set(frame,contact);
    return contact;
  }

  function roleSprite(surface,image,pose,style={}){
    if(!imageReady(image))return null;
    const count=style.frames || 1;
    const vat=style.frame ?? 0;
    const point=window.courtProjectGround(projection,pose.x,pose.z);
    const standingHeight=point.scale*(style.stature || profiles.officer)*room.standingProjection*depthScale(pose.z);
    const h=standingHeight*(style.heightRatio ?? 1);
    const frameWidth=image.naturalWidth/count;
    const contact=style.groundContact || style.anchorFeet ? frameGroundContact(image,frameWidth,vat) : null;
    const imageHeight=style.groundContact && contact ? h*image.naturalHeight/contact.height : h;
    const w=style.groundContact && contact ? imageHeight*frameWidth/image.naturalHeight : standingHeight*frameWidth/image.naturalHeight;
    const left=contact ? -w*contact.x/frameWidth : -w/2;
    const top=contact ? -imageHeight*contact.bottom/image.naturalHeight : -h;
    obstacles.push(spriteBox(point.x,point.y,w,h));
    atDepth(pose.z,()=>{
      surface.save();
      surface.translate(point.x,point.y);
      surface.fillStyle="#160b0660";
      surface.beginPath();
      surface.ellipse(0,-1,w*.27,h*.042,0,0,Math.PI*2);
      surface.fill();
      if(style.sway)surface.rotate(style.sway);
      // 次修滤镜只在调用点显式传 style.tint 时生效（工位来源人物），不传即裸画、行为与从前一致。
      if(style.tint!==undefined)surface.filter=style.tint;
      if(style.mirror || pose.direction==="left")surface.scale(-1,1);
      surface.drawImage(image,vat*frameWidth,0,frameWidth,image.naturalHeight,left,top,w,imageHeight);
      if(style.tint!==undefined)surface.filter="none";
      if(style.screenOff)face(style.screenOff.map(([x,y])=>({x:left+x*w,y:top+y*imageHeight})),
        "#151719",null,1,surface);
      surface.restore();
    });
    return {point,height:h,width:w};
  }

  function drawActor(actor,surface,time=0,collect=true) {
    const handoff=false;
    // 上朝 cast 期间以 cast 姿态为准（站队图定版位），出巡姿态让位、cast 结束自动恢复。
    const pose=castPoseOf(actor.name) ?? (collect?moveDuty(actor,time):null);
    if(pose && collect && time && !castWalks.has(actor.name))
      zoneAudit.check(actor.name,actor.profile,pose.x,pose.z,{desks:deskZones});
    const activity=actor.profile==="historian" || actor.profile==="salvage";
    let feet=actor;
    let image=actor.image;
    let frames=1,frame=0;
    let stature=profiles[actor.profile]*(actor.seated?profiles.seatedRatio/.72:1);
    if(pose && (pose.walking || pose.phase==="report" || pose.phase==="court" || handoff)){
      feet=pose;
      // cast（上朝入列）期间：打捞队不留坐姿分身在本位，改按行进方向用背/正/侧
      // 行走条站列；史官没有站立素材档，原 duty 图是数组（取不到图会退回连桌坐像），
      // cast 期间一律换专用站立背/正图——上朝毯上不许有人坐着。
      const fromCast=Boolean(castWalks.get(actor.name)?.pose);
      if(actor.profile==="salvage"){
        if(!fromCast)roleSprite(surface,asset("court-duty-salvage-home"),actor,{stature:profiles.salvage,groundContact:true});
        image=asset(fromCast && pose.direction==="front" ? "court-handoff-front"
          : fromCast && pose.direction==="back" ? "court-handoff-back" : "court-handoff-side");
      }else image=dutyAssets[actor.profile];
      if(imageReady(image)){frames=4;frame=pose.frame || 0;}
      else image=actor.image;
      if(fromCast && actor.profile==="historian"){
        const standing=asset(pose.direction==="front" ? "court-historian-front" : "court-historian-back");
        if(imageReady(standing)){image=standing;frames=1;frame=0;}
      }
      if(handoff && !pose.walking && imageReady(asset("court-handoff-minister"))){
        image=asset("court-handoff-minister");frames=1;frame=0;
      }
      const turning=asset("court-turns");
      if(pose.turning && actor.profile!=="salvage" && imageReady(turning)){
        image=turning;frames=3;frame=actor.profile==="minister"?1:2;
        feet={...feet,direction:pose.turning<0?"left":"right"};
      }
      stature=profiles[actor.profile];
    }else if(actor===actors[0] && completionSample?.phase==="dwell" && imageReady(asset("court-handoff-minister"))){
      // 第 4 条：交接人停在宰相面前交卷时，宰相换接卷姿（现成 court-handoff-minister 图）
      image=asset("court-handoff-minister");frames=1;frame=0;
    }else if(activity && time){
      const emphasis=actor.profile==="historian" && time-lastFinished<1900;
      const writing=actor.profile==="historian" ? workingCount>0 : actor.tone==="run";
      const cycle=emphasis?1:Math.floor(time/(actor.profile==="historian"?330:1100))%2;
      if(actor.profile==="historian" && patrolFrame.chat?.kind==="historian" && !emphasis && imageReady(actor.alternate))
        image=actor.alternate;
      else if((emphasis || writing) && imageReady(dutyAssets[actor.profile]?.[cycle]))image=dutyAssets[actor.profile][cycle];
    }
    const point=window.courtProjectGround(projection,feet.x,feet.z);
    const h=point.scale*stature*room.standingProjection*depthScale(feet.z);
    const w=h*(imageReady(image) ? image.naturalWidth/frames/image.naturalHeight : .53);
    if(collect){
      const drawn=roleSprite(surface,image,feet,{stature,frames,frame,groundContact:true,mirror:Boolean(handoff && !pose.walking && pose.direction==="right")});
      if(drawn){
        const meters=profiles[actor.profile] || profiles.officer;
        drawRoleName(actor.label,drawn.point,drawn.height,surface,{meters,depthZ:feet.z,standing:personHeight(meters,feet.z)});
      }
    }
    return {seat:actor,x:point.x,y:point.y-h*.48,width:Math.max(w*.55,h*.29),height:h*.55,
      mode:(pose && actor.errand ? actor.errand+" · " : "")+(pose?.phase || "")+(pose?"":"")||(actor.profile==="historian" && time-lastFinished<1900?"落笔":actor.tone==="run"?"在办":"待命")};
  }

  // 取经团队有自己的地方：一张经案（摆着经卷），一个蒲团（1012 第四节、1090 第 10 条）。
  const pilgrimProps=window.courtZones.PILGRIM_PROPS;
  function drawPilgrimProps(surface){
    const table=asset("court-pilgrim-table"),cushion=asset("court-pilgrim-cushion");
    if(imageReady(table)){
      const p=pilgrimProps.table, point=projection(p.x,p.z);
      // 经案连椅约 1.6 米宽，跟工位桌用同一把尺（宽度×景深）。
      const w=point.scale*1.6*depthScale(p.z), h=w*table.naturalHeight/table.naturalWidth;
      obstacles.push(spriteBox(point.x,point.y,w,h));
      atDepth(p.z,()=>{surface.save();surface.fillStyle="#140b0660";surface.beginPath();surface.ellipse(point.x,point.y-1,w*.45,h*.04,0,0,Math.PI*2);surface.fill();
        surface.drawImage(table,point.x-w/2,point.y-h,w,h);surface.restore();});
    }
    if(imageReady(cushion)){
      const p=pilgrims.find(member=>member.seated), point=projection(p.x,p.z);
      const w=point.scale*.55*depthScale(p.z), h=w*cushion.naturalHeight/cushion.naturalWidth;
      atDepth(p.z-.3,()=>surface.drawImage(cushion,point.x-w/2,point.y-h,w,h));
    }
  }
  function drawJourney(surface,time) {
    drawPilgrimProps(surface);
    const move=moveDuty({name:journey.title},time);
    if(move && time)zoneAudit.check(journey.title,"pilgrim",move.x,move.z,{desks:deskZones});
    let anchor;
    const gestures=[];
    for(const [index,pilgrim] of pilgrims.entries()){
      const movingNow=index===0 && move;
      const greeting=index===0 && !movingNow && patrolFrame.chat?.kind==="pilgrim";
      const gesture=greeting ? {pose:"gesture-"+Math.floor(time/1150)%2,action:"交谈",sway:Math.sin(time/270)*.013}
        : pilgrimGesture(index,time,pilgrimBusy);
      const nominal=gesture.pose.startsWith("gesture-")
        ? asset("court-journey-gesture-"+index+"-"+gesture.pose.at(-1))
        : asset("court-duty-pilgrim-"+index+"-"+gesture.pose);
      const feet=movingNow?move:seatWalks.get(pilgrim)?.pose || pilgrim;
      const walking=Boolean(movingNow && move.walking);
      const walkImage=asset("court-pilgrim-walk");
      const chosen=walking && imageReady(walkImage)?walkImage:imageReady(nominal)?nominal:pilgrim.image;
      const sprite=roleSprite(surface,chosen,feet,{
        stature:profiles.officer*(pilgrim.seated?.70:1),
        frames:walking && chosen===walkImage?4:1,frame:walking?move.frame:0,
        sway:movingNow || feet.walking?0:gesture.sway,mirror:pilgrim.mirror,groundContact:true
      });
      if(index===0 && sprite)anchor={...sprite,z:feet.z};
      if(pilgrim===monkey && sprite)recordFloorPerson(monkey,feet,sprite.point,sprite.height,sprite.width*.42);
      if(sprite)gestures.push({index,action:movingNow?(walking?"行走":"呈报"):gesture.action,height:sprite.height,
        x:sprite.point.x,y:sprite.point.y});
    }
    if(anchor)drawRoleName(journey.title,anchor.point,anchor.height,surface,{meters:profiles.officer,depthZ:anchor.z ?? 0});
    return {busy:pilgrimBusy,motion:move?.phase || (pilgrimBusy?"研讨":"待命"),gestures};
  }

  // 张小龙团队：跟其他席位一模一样的工位（桌＋人＋亮屏），画法直接走 drawFurniture——
  // 在干＝在干合成图＋打字＋光束＋名牌（写人话版任务名），空闲＝休息合成图＋朝堂页压暗、不挂名牌。
  function drawWBTeam(surface,time){
    const first=wbStations[0];
    const font=Math.max(9,nameFont("team",personHeight(profiles.officer,first.z))*GROUP_PLAQUE_SCALE);
    const anchor=projection(first.x,first.z);
    const left=projection(first.x-.5,first.z).x;
    const bottom=anchor.y-personHeight(profiles.officer,first.z)-Math.max(4,font*.35);
    // 组牌全场统一一行、同高（纪委 2026-12-04 定）：此处照旧两行是漏网，一并收成一行。
    // 席数读工位数据（线9审计 S10）：不许写死，工位增减牌子跟着变。
    atDepth(first.z-.06,()=>drawTeamPlaque(surface,[first.group.office+" · "+wbStations.length+" 席"],left,bottom,font));
    for(const station of wbStations){
      const state=platformSeatState(station.name) || wbSeats?.get(station.name) || {tone:"idle",task:"",plain:"",status:""};
      station.tone=state.tone;
      station.job=state.plain || "";
      station.jobRaw=state.task || "";
      station.status=state.status || "";
      atDepth(station.z+.64,()=>drawFurniture(station,surface,time));
      const label=screenMode && state.tone==="run" ? state.plain || state.task || "WorkBuddy" : seatWorkLabel(station);
      if(label && !awaySeats.has(station)){
        // 工位名牌跟工位席同一落点：钉在桌前正下方固定距离（0.13 米）。
        const point=projection(station.x,station.z+.64);
        queueSeatName(label,point.x,point.y+point.scale*.13,
          personHeight(profiles.officer,station.z),station.z+.64);
      }
    }
  }

  function drawTrackedName(surface,{text,...guard}){
    queueName(text,{x:guard.x,footY:guard.y,height:guard.height,meters:guard.meters || 1.72,depthZ:guard.z ?? 0});
  }

  function clipBehindDragonDesk(surface,pose){
    const {desk,deskOcclusionZ}=scene.layout;
    const edge=Math.min(pose.x-desk.minX,desk.maxX-pose.x);
    if(pose.z>desk.back || edge<=0)return false;
    const feet=projection(pose.x,pose.z).y;
    const cutoff=projection(pose.x,deskOcclusionZ+Math.abs(pose.x)*.025).y;
    const mix=Math.min(1,edge/.10);
    surface.beginPath();
    surface.rect(0,0,size.width,Math.max(0,feet+(cutoff-feet)*mix));
    surface.clip();
    return true;
  }

  function drawPatrol(surface,frame) {
    const {lead,escorts,station,chat}=frame;
    const members=[...(frame.visible?[{pose:lead,main:true}]:[]),...escorts.map(pose=>({pose,main:false}))].sort((a,b)=>a.pose.z-b.pose.z);
    let leadHit;
    for(const {pose,main} of members) {
      const anchor=projection(pose.x,pose.z);
      const height=(main?profiles.guard:profiles.escort)*anchor.scale*room.standingProjection*depthScale(pose.z);
      const walkImages={front:guardFront,back:guardBack,left:guardWalk,right:guardWalk};
      const idleIndex={front:0,right:1,left:1,back:2};
      const walkingSheet=walkImages[pose.direction];
      const image=pose.moving && imageReady(walkingSheet) ? walkingSheet : imageReady(guardIdle)?guardIdle:guard;
      if(!imageReady(image))continue;
      const count=image===guardIdle?3:image===guard?1:4;
      const sprite=image===guardIdle?idleIndex[pose.direction]:image===guard?0:pose.frame;
      const frameWidth=image.naturalWidth/count;
      const width=height*frameWidth/image.naturalHeight;
      const contact=frameGroundContact(image,frameWidth,sprite);
      const left=contact?-width*contact.x/frameWidth:-width/2;
      const top=contact?-height*contact.bottom/image.naturalHeight:-height;
      obstacles.push(spriteBox(anchor.x,anchor.y,width,height));
      atDepth(pose.z,()=>{
      surface.save();
      clipHall(surface);
      const behind=clipBehindDragonDesk(surface,pose);
      surface.translate(anchor.x,anchor.y);
      if(!behind){
        surface.fillStyle="#180a0592";
        surface.beginPath();
        surface.ellipse(0,-height*.016,width*.235,height*.036,0,0,Math.PI*2);
        surface.fill();
      }
      if(pose.direction==="left")surface.scale(-1,1);
      if(!main)surface.filter="brightness(.86) saturate(.95)";
      surface.drawImage(image,sprite*frameWidth,0,frameWidth,image.naturalHeight,left,top,width,height);
      surface.restore();
      });
      if(!main && anchor.x>hallBounds.left && anchor.x<hallBounds.right && anchor.y<hallBounds.bottom)
        drawRoleName("护卫",anchor,height,surface,{meters:profiles.escort,depthZ:pose.z});
      if(main){
        guardMeasurement={x:anchor.x,y:anchor.y,height,z:pose.z,meters:profiles.guard};
        leadHit={seat:patrol,x:anchor.x,y:anchor.y-height*.49,width:Math.max(width*.50,height*.20),height:height*.57};
      }
    }
    if(selected===patrol){
      seatState.textContent=chat?"交谈 · "+chat.label:lead.moving?"巡逻中":"停查中";
    }
    wall.dataset.courtPatrol=JSON.stringify({
      lead:{x:lead.x,z:lead.z,direction:lead.direction,frame:lead.frame,moving:lead.moving},
      heading:{dx:lead.dx,dz:lead.dz},
      escorts:escorts.map(({x,z,direction,frame,moving,phase})=>({x,z,direction,frame,moving,phase})),station,chat,desired:frame.desired,visible:frame.visible
    });
    return leadHit;
  }

  // 交货（1090 第 10 条）：交货人捧着奏折沿红毯走到台阶口，右侧侍从下台阶接过、转呈龙案，龙案上的奏折落朱批；交货人原路回座。
  function advanceDelivery(stamp,motion) {
    if(!motion)return;
    if(!delivery && deliveries.length && !manualRoyalWalk()){
      const next=deliveries.shift();
      delivery={...next,started:stamp,plan:courierHandoff(next.seat,null,deskZones)};
      wall.dataset.courtDelivery=delivery.seat.name;
    }
    handoffPose=delivery ? sampleCourier(delivery.plan,(stamp-delivery.started)/1000) : null;
    if(delivery && !handoffPose){
      delivery=null;
      delete wall.dataset.courtDelivery;
      delete wall.dataset.deliveryRoute;
      renderWorkList(workSource);
    }
  }
  function drawDelivery(surface) {
    if(!handoffPose)return null;
    const {phase,worker,attendant,onDesk,approved}=handoffPose;
    if(worker){
      const dynasty=delivery.seat.group.dress[1];
      let image=null,frames=1,frame=0;
      if(worker.walking){
        image=walkImage(dynasty,worker.direction);
        frames=4;frame=worker.frame || 0;
      } else image=asset("court-handoff-official-"+dynasty+(worker.carrying?"":"-empty"));
      if(!imageReady(image)){image=recovery;frames=1;frame=0;}
      roleSprite(surface,image,worker,{stature:profiles.officer*(worker.stance ?? 1),frames,frame,tint:seatTintOf(delivery.seat),anchorFeet:true});
      zoneAudit.check("交货人","courier",worker.x,worker.z,{desks:deskZones.filter(box=>box.name!=="工位桌 "+delivery.seat.name)});
    }
    if(attendant)zoneAudit.check("右侍从","attendant",attendant.x,attendant.z,{desks:deskZones});
    if(onDesk){
      // 呈到龙案上的奏折；皇帝朱批后封面落一道朱砂。
      const point=projection(.62,scene.layout.desk.front-.22);
      const h=point.scale*1.0;
      atDepth(scene.layout.desk.front+.01,()=>{
        surface.save();
        surface.translate(point.x,point.y-h*1.02);
        surface.fillStyle="#ead08a";surface.strokeStyle="#6b4513";surface.lineWidth=Math.max(.6,h*.012);
        surface.fillRect(-h*.15,-h*.05,h*.3,h*.1);surface.strokeRect(-h*.15,-h*.05,h*.3,h*.1);
        if(approved){surface.fillStyle="#c0271b";surface.fillRect(-h*.11,-h*.02,h*.16,h*.035);}
        surface.restore();
      });
    }
    wall.dataset.deliveryRoute=JSON.stringify({leg:phase,seat:delivery.seat.name,worker,attendant,onDesk,approved});
    return null;
  }

  function drawAttendants() {
    // 2026-12-04 老板令：两位侍女先摘除（回退画法同步停画），待新图替换后再恢复。
    return;
    for(const {x,z,image} of attendants) {
      if(!imageReady(image))continue;
      const point=projection(x,z);
      const height=point.scale*profiles.officer*room.standingProjection*depthScale(z);
      const width=height*image.naturalWidth/image.naturalHeight;
      ctx.fillStyle="#160b06a0";
      ctx.beginPath();
      ctx.ellipse(point.x,point.y,width*.37,height*.045,0,0,Math.PI*2);
      ctx.fill();
      ctx.drawImage(image,point.x-width/2,point.y-height,width,height);
    }
  }

  function photographFrame(origin,end,wide=false) {
    const width=end.x-origin.x,height=end.y-origin.y;
    const photoWidth=hall.naturalWidth || 4096,photoHeight=hall.naturalHeight || 2048;
    const drawnWidth=Math.max(width*(wide?1.2:1),height*photoWidth/photoHeight);
    return {left:origin.x+(width-drawnWidth)/2,top:origin.y,width:drawnWidth,
      height:wide?height:drawnWidth*photoHeight/photoWidth};
  }

  // 中轴红毯（老板 2026-12-04 定款 V2 回纹金边）：底图自带的龙纹毯不动，
  // 在照片坐标里预渲染一整块 V2 毯（深红织面＋两侧回纹描金边、中段留素）
  // 每帧贴回原毯轮廓。轮廓为底图 court-hall-hd.webp 实测值（照片像素/4096×2048）：
  // 毯头在台阶上沿 y=497，台阶脚 y=660 起为大殿地面梯形，毯尾出照片下沿。
  const RUG_TOP=497/2048,RUG_KINK=660/2048;
  const RUG_LX=[1897/4096,1870/4096,1641/4096],RUG_RX=[2198/4096,2215/4096,2520/4096];
  let rugCache=null;
  function rugEdgeAt(edge,y){
    const ys=[RUG_TOP,RUG_KINK,1];
    if(y<=ys[1]){const t=(y-ys[0])/(ys[1]-ys[0]);return edge[0]+(edge[1]-edge[0])*t;}
    const t=(y-ys[1])/(ys[2]-ys[1]);return edge[1]+(edge[2]-edge[1])*t;
  }
  function buildCourtRug(pw,ph){
    const bx0=Math.floor(.378*pw),bx1=Math.ceil(.628*pw),by0=Math.floor(.226*ph),by1=ph;
    const cv=document.createElement("canvas");cv.width=bx1-bx0;cv.height=by1-by0;
    const g=cv.getContext("2d");g.translate(-bx0,-by0);
    const X=(edge,y)=>rugEdgeAt(edge,y)*pw, Y=f=>f*ph;
    const topY=Y(RUG_TOP),kinkY=Y(RUG_KINK),botY=ph;
    const poly=[[X(RUG_LX,RUG_TOP),topY],[X(RUG_RX,RUG_TOP),topY],[X(RUG_RX,RUG_KINK),kinkY],
      [X(RUG_RX,1),botY],[X(RUG_LX,1),botY],[X(RUG_LX,RUG_KINK),kinkY]];
    const trace=()=>{g.beginPath();poly.forEach(([x,y],i)=>i?g.lineTo(x,y):g.moveTo(x,y));g.closePath();};
    trace();g.save();g.clip();
    // 深红织面：纵向轻微明暗（近台阶处沉、向下略亮），不是死平色。
    const base=g.createLinearGradient(0,topY,0,botY);
    base.addColorStop(0,"#6e2123");base.addColorStop(.18,"#7a282a");base.addColorStop(.45,"#752426");
    base.addColorStop(.75,"#7c292b");base.addColorStop(1,"#822e30");
    g.fillStyle=base;g.fillRect(bx0,by0,cv.width,cv.height);
    // 织纹：横向经线细纹＋定种随机噪点（预渲染一次，逐帧不闪）。
    g.fillStyle="rgba(0,0,0,0.045)";
    for(let y=topY;y<botY;y+=3)g.fillRect(bx0,y,cv.width,1);
    g.fillStyle="rgba(255,214,190,0.028)";
    for(let y=topY+3;y<botY;y+=6)g.fillRect(bx0,y,cv.width,1);
    let seed=20261204;const rnd=()=>{seed=(seed*1103515245+12345)&0x7fffffff;return seed/0x7fffffff;};
    for(let i=0;i<14000;i++){
      const x=bx0+rnd()*cv.width,y=by0+rnd()*cv.height,s=1+rnd()*1.6;
      g.fillStyle=rnd()<.5?`rgba(0,0,0,${.02+rnd()*.04})`:`rgba(255,225,205,${.015+rnd()*.035})`;
      g.fillRect(x,y,s,s);
    }
    // 台阶段：踏面/踢面节奏压回毯面（实测踢面行），免得台阶被糊平。
    for(const f of [516,540,564,588,610,634]){
      const y=Y(f/2048),gr=g.createLinearGradient(0,y-7,0,y+7);
      gr.addColorStop(0,"rgba(0,0,0,0)");gr.addColorStop(.5,"rgba(0,0,0,0.13)");gr.addColorStop(1,"rgba(0,0,0,0)");
      g.fillStyle=gr;g.fillRect(bx0,y-7,cv.width,14);
    }
    // 两侧回纹金边：深红带底＋外/内双金线＋回纹单元沿透视逐个放大。
    const gold=g.createLinearGradient(0,topY,0,botY);
    gold.addColorStop(0,"#d8af4e");gold.addColorStop(1,"#b3862c");
    const bandW=y=>(rugEdgeAt(RUG_RX,y)-rugEdgeAt(RUG_LX,y))*pw*.098;
    const edgeLine=(edge,inset)=>{ // inset: 向毯心偏移的照片像素（带符号按边）
      const pts=[RUG_TOP,RUG_KINK,1].map(f=>[rugEdgeAt(edge,f)*pw+inset(f),Y(f)]);
      g.beginPath();pts.forEach(([x,y],i)=>i?g.lineTo(x,y):g.moveTo(x,y));g.stroke();
    };
    for(const side of [-1,1]){
      const edge=side<0?RUG_LX:RUG_RX, into=-side; // into: 朝毯心的 x 方向
      const off=f=>into*bandW(f);
      g.beginPath();
      [RUG_TOP,RUG_KINK,1].forEach(f=>{const x=rugEdgeAt(edge,f)*pw,y=Y(f);f===RUG_TOP?g.moveTo(x,y):g.lineTo(x,y);});
      [1,RUG_KINK,RUG_TOP].forEach(f=>{const x=rugEdgeAt(edge,f)*pw+off(f),y=Y(f);g.lineTo(x,y);});
      g.closePath();g.fillStyle="#67191b";g.fill();
      g.strokeStyle=gold;g.lineWidth=5;edgeLine(edge,f=>into*4);
      g.lineWidth=5;edgeLine(edge,f=>into*(bandW(f)+2));
      g.lineWidth=3;g.globalAlpha=.8;edgeLine(edge,f=>into*(bandW(f)+13));g.globalAlpha=1;
      // 回纹单元：自毯头向毯尾逐个排，边宽多大单元多大；右侧镜像。
      let y=topY+bandW(RUG_TOP)*.62;
      while(y<botY-6){
        const f=y/ph,s=bandW(f)*.94,cx=rugEdgeAt(edge,f)*pw+into*bandW(f)/2;
        const key=[[-.30,-.30],[.30,-.30],[.30,.30],[-.08,.30],[-.08,-.06],[.10,-.06]];
        for(const [lw,style] of [[.22*s,"rgba(60,30,0,0.35)"],[.155*s,"#cfa53f"]]){
          g.beginPath();
          key.forEach(([kx,ky],i)=>{const px=cx+into*kx*s,py=y+ky*s;i?g.lineTo(px,py):g.moveTo(px,py);});
          g.lineWidth=lw;g.strokeStyle=style;g.lineJoin="miter";g.lineCap="square";g.stroke();
        }
        y+=s*1.05;
      }
    }
    // 毯头横金线（压在台阶上沿）。
    g.strokeStyle=gold;g.lineWidth=5;g.beginPath();
    g.moveTo(X(RUG_LX,RUG_TOP),topY);g.lineTo(X(RUG_RX,RUG_TOP),topY);g.stroke();
    g.restore();
    return {canvas:cv,x0:bx0,y0:by0,w:cv.width,h:cv.height};
  }
  function drawCourtRug(left,top,drawWidth,drawHeight){
    const pw=hall.naturalWidth||4096,ph=hall.naturalHeight||2048;
    if(!rugCache||rugCache.pw!==pw||rugCache.ph!==ph)rugCache={...buildCourtRug(pw,ph),pw,ph};
    ctx.drawImage(rugCache.canvas,left+rugCache.x0/pw*drawWidth,top+rugCache.y0/ph*drawHeight,
      rugCache.w/pw*drawWidth,rugCache.h/ph*drawHeight);
  }

  function placeAnnexes(project){
    if(screenMode)return;
    for(const annex of annexes){
      const location=annexPoints[annex.dataset.courtAnnex];
      const point=project(location.x,location.z);
      const nearSide=Math.abs(camera.target?.x || 0)>overview.width*.065;
      annex.style.left=point.x+"px";
      annex.style.top=point.y+"px";
      annex.hidden=!nearSide ||
        point.x<66 || point.x>size.width-66 || point.y<48 || point.y>size.height-48;
    }
  }

  function continuousFrame(){
    const height=hallFrame.height/mainHallFraction;
    return {...hallFrame,top:hallFrame.top-height*artHallTop,height};
  }

  document.fonts.load('18px "Court Plaque Calligraphy"', "赤兔营").then(
    () => requestDraw(true),
    () => {} // Keep the system calligraphy fallback if the font cannot load.
  );

  function drawContinuousHall(){
    if(screenMode || !continuousHall.naturalWidth)return false;
    const {left,top,width,height}=continuousFrame();
    ctx.save();
    ctx.imageSmoothingQuality="high";
    ctx.drawImage(continuousHall,left,top,width,height);
    const center=left+width*.5, y=top+height*.081;
    const font=Math.min(height*.027,width*.028);
    if(y+font>=0){
      const gold=ctx.createLinearGradient(0,y-font/2,0,y+font/2);
      gold.addColorStop(0,"#ffe4a5");
      gold.addColorStop(.57,"#e0b66b");
      gold.addColorStop(1,"#b17a2d");
      ctx.fillStyle=gold;
      ctx.font=font+'px "Court Plaque Calligraphy", KaiTi, STKaiti, '+NAME_FONT;
      ctx.textAlign="center";
      ctx.textBaseline="middle";
      ctx.shadowOffsetY=1;
      ctx.shadowColor="#2b1409";
      const title="赤兔营";
      for(let i=0;i<title.length;i++)ctx.fillText(title[i],center+(i-1)*width*.036,y);
    }
    ctx.restore();
    return true;
  }

  function drawHall(origin,end) {
    const width=end.x-origin.x,height=end.y-origin.y;
    const {left,width:drawWidth,height:drawHeight}=photographFrame(origin,end);
    ctx.save();
    ctx.beginPath();
    ctx.rect(origin.x,origin.y,width,height);
    ctx.clip();
    ctx.imageSmoothingQuality="high";
    ctx.drawImage(hall,left,origin.y,drawWidth,drawHeight);
    // The high-resolution insert occupies the original face crop in the hall artwork.
    if(hasCourt3D()) {
      ctx.drawImage(emptyThrone,left+(823/1774)*drawWidth,origin.y+(70/887)*drawHeight,(130/1774)*drawWidth,(96/887)*drawHeight);
    } else if(imageReady(faceDetail)) {
      const {x,y,width,height}=faceCrop;
      ctx.drawImage(faceDetail,left+x*drawWidth,origin.y+y*drawHeight,width*drawWidth,height*drawHeight);
    }
    drawCourtRug(left,origin.y,drawWidth,drawHeight);
    ctx.restore();
  }

  function groupDeck(group,surface) {
    const first=seats.filter(seat=>seat.group===group).sort((a,b)=>a.z-b.z||a.x-b.x)[0];
    if(!first)return;
    const desk=drawFurniture(first,traffic,0,false);
    const point=projection(first.x,first.z+.64);
    // 组牌席数数真席位（含 extraSeats 补席，如东京组 work-new），与殿上实际摆的桌子对齐。
    const count=seats.filter(seat=>seat.group===group).length;
    const font=Math.max(9,nameFont("team",personHeight(profiles.officer,first.z))*GROUP_PLAQUE_SCALE);
    // 组牌全场统一一行、同高（一行牌现行 27.7–29.7px 为基准）：定衙署名的只留衙署名＋席数
    // （英文行撤下），其余照旧标题＋数。
    // 组牌尾巴全场统一「· N 席」（线9审计 S5）：有衙署名的用衙署名、没有的用组名，
    // 尾巴一律带「席」，不许同级牌子两种半格式。
    const lines=[(group.office || group.title)+" · "+count+" 席"];
    // 例外（纪委 2026-12-04 定，海瑞解挡修法甲）：集贤院的牌不挂首座——首座桌上方正压着
    // 海瑞封驳案的画面空间（牌曾盖住海瑞全身 74%），故 contract 给集贤院标了 plaqueDx，
    // 牌锚点东移 1.1m 挂到二座上方，与海瑞留 16px 净空；人和座一律不动，其余组照旧挂首座。
    // 补丁（纪委 2026-12-05 验收特写亲抓）：东移后牌右下角又压住海瑞封驳牌一角（两牌横向
    // 叠 100px、纵向只隔 17px），故 contract 再标 plaqueDy，牌整体上移 0.55m：与封驳牌
    // 拉开约 35px 纵向净空、与海瑞名牌仍留 12px 以上；横向一字不动，海瑞 16px 净空不变。
    const plaqueShift=group.plaqueDx ? projection(first.x,first.z).scale*group.plaqueDx : 0;
    const plaqueLift=group.plaqueDy ? projection(first.x,first.z).scale*group.plaqueDy : 0;
    const plaqueLeft=desk.x-desk.width/.54/2+plaqueShift;
    const clearance=projection(HAIRUI_POST.x,-3).x+personHeight(profiles.officer,-3)*.55+12;
    const left=group.office==="集贤院"?Math.max(plaqueLeft,clearance):plaqueLeft;
    const bottom=point.y-desk.height/.57-Math.max(4,font*.35)-plaqueLift;
    atDepth(first.z-.06,()=>drawTeamPlaque(surface,lines,left,bottom,font,size.width-12));
  }

  function drawLocalWalkCue(surface,pose,project) {
    if(!pose.moving && !pose.walking)return;
    // The short marker is behind the feet and only appears on the open floor.
    if(pose.z<-3.68 || Math.abs(pose.x)>1.76)return;
    const p=project(pose.x,pose.z-.08);
    const span=p.scale*.31;
    const paint=surface.createLinearGradient(p.x-span,p.y,p.x+span,p.y);
    paint.addColorStop(0,"#69dcb600");
    paint.addColorStop(.5,"#69dcb699");
    paint.addColorStop(1,"#69dcb600");
    line([{x:p.x-span,y:p.y},{x:p.x+span,y:p.y}],paint,1.5,surface);
  }


  function clipHall(surface){
    const {left,top,right,bottom}=hallBounds;
    surface.beginPath();
    surface.rect(left,top,right-left,bottom-top);
    surface.clip();
  }

  function drawYorkie(pose,surface,time){
    const vertical=pose.direction==="front" || pose.direction==="back";
    const variant=(pose.moving?"run":"idle")+"-"+pose.direction;
    const sheet=vertical ? asset("court-yorkie-"+variant)
      : pose.moving && imageReady(yorkieRun) ? yorkieRun : imageReady(yorkieClear)?yorkieClear:yorkieRest;
    if(!imageReady(sheet))return;
    const point=window.courtProjectGround(projection,pose.x,pose.z);
    const height=point.scale*profiles.yorkie*yorkieScale*room.standingProjection*depthScale(pose.z);
    const frameWidth=sheet.naturalWidth/(vertical && !pose.moving?1:4);
    const width=height*frameWidth/sheet.naturalHeight;
    if(point.x+width/2<Math.max(0,hallBounds.left) || point.x-width/2>Math.min(size.width,hallBounds.right) ||
      point.y-height>Math.min(size.height,hallBounds.bottom) || point.y<Math.max(0,hallBounds.top))return;
    const frame=pose.moving?pose.frame:vertical?0:Math.floor(time/2400)%4;
    obstacles.push(spriteBox(point.x,point.y,width,height));
    dogs.push({breed:"yorkie",x:point.x,y:point.y,width,height,worldX:pose.x,worldZ:pose.z,
      frame,direction:pose.direction,variant:vertical?variant:pose.moving?"run-side":"idle-side",
      moving:pose.moving,distanceMeters:pose.distanceMeters,shadowX:point.x,shadowY:point.y-height*.026});
    atDepth(pose.z,()=>{
      surface.save();
      clipHall(surface);
      const behind=clipBehindDragonDesk(surface,pose);
      surface.translate(point.x,point.y);
      if(!behind)surface.fillStyle="#140b087a";
      surface.beginPath();
      surface.ellipse(0,-height*.026,width*.35,height*.059,0,0,Math.PI*2);
      if(!behind)surface.fill();
      if(pose.direction==="left")surface.scale(-1,1);
      surface.drawImage(sheet,frame*frameWidth,0,frameWidth,sheet.naturalHeight,-width/2,-height,width,height);
      surface.restore();
    });
  }

  const houndRoutes=new WeakMap();
  function houndTrack(seat){
    if(houndRoutes.has(seat))return houndRoutes.get(seat);
    const desk=deskZones.find(box=>box.name==="工位桌 "+seat.name);
    const start=nearestLegalPoint("schnauzer",seat.x+.24,(desk?.maxZ ?? seat.z+.64)+.16,{desks:deskZones});
    if(!start)return null;
    let endZ=start.z;
    const {zoneViolation}=window.courtZones;
    for(let step=1;step<=12;step++){
      const nextZ=start.z+step*.045;
      if(zoneViolation("schnauzer",start.x,nextZ,{desks:deskZones}))break;
      endZ=nextZ;
    }
    const track={x:start.x,startZ:start.z,endZ};
    houndRoutes.set(seat,track);
    return track;
  }

  function drawHound(seat,surface,time=0) {
    const track=houndTrack(seat);
    if(!track)return;
    const {x,startZ,endZ}=track;
    const breed="schnauzer";
    const running=imageReady(schnauzerClearRun)?schnauzerClearRun:schnauzerRun;
    const resting=imageReady(schnauzerClear)?schnauzerClear:schnauzerRest;
    if(!imageReady(resting) && !imageReady(hound))return;
    const seed=Math.abs(Math.round(seat.x*199+seat.z*273));
    const period=17500+seed%7200;
    const t=time ? (time+(seed%17000))%period : 0;
    const run=t>=11400 && t<14800 && endZ>startZ && imageReady(running);
    const p=run ? (t-11400)/3400 : 0;
    const travel=p<.5 ? p*2 : (1-p)*2;
    const restPose=t<6400?0:t<10400?1:t<11150?2:t<15140?3:0;
    const image=run ? running : imageReady(resting)?resting:hound;
    if(!imageReady(image))return;
    const count=image===hound?1:4;
    const distanceMeters=p*2*(endZ-startZ)/room.depthProjection;
    const pose=run?Math.floor(distanceMeters/.44*4)%4:restPose;
    const footZ=startZ+(endZ-startZ)*travel;
    const drawn=roleSprite(surface,image,{x,z:footZ},{
      stature:profiles[breed],frames:count,frame:count===1?0:pose,mirror:run && p>=.5,anchorFeet:true
    });
    if(drawn)dogs.push({breed,seat:seat.name,group:seat.group.title,x:drawn.point.x,y:drawn.point.y,
      width:drawn.width,height:drawn.height,floorY:hallFrame.top+hallFrame.height*.326,frame:pose,moving:Boolean(run),
      distanceMeters,shadowX:drawn.point.x,shadowY:drawn.point.y-1});
  }

  function updatePatrol() {
    const active=seats.filter(seat=>seat.tone==="run");
    const stops=[
      {id:"pilgrims",kind:"pilgrim",label:journey.title,side:-1,inner:false,x:-9.55,z:-1.55,facing:"left"},
      {id:"historian",kind:"historian",label:"史官",side:-1,inner:true,x:actors[4].x,z:-2.12,facing:"back"},
      ...active.filter(seat=>isWorking(seat) && seat.z+1.32<=patrolFrontLimit-.12).map(seat=>({
        id:seat.name,kind:"worker",label:displayName(seat),side:Math.sign(seat.group.x),
        inner:Math.abs(seat.group.x)<8,x:seat.x,z:seat.z+1.32,facing:"back"
      }))
    ];
    patrolMotion.set(active.length,[...visibleGroups()],stops,deskZones);
  }

  function paintCourtRemark(surface,text,x,bottom){
    const lines=text.match(/.{1,13}/gu) || [];
    if(!lines.length)return false;
    const lineHeight=14;
    surface.save();
    surface.font="500 11px "+NAME_FONT;
    const w=Math.max(...lines.map(line=>surface.measureText(line).width))+14;
    const h=lines.length*lineHeight+6;
    const left=clamp(x-w/2,6,Math.max(6,size.width-w-6));
    const y=bottom-h-4;
    const rect={left,right:left+w,top:y,bottom:y+h};
    if(y<5 || bottom>size.height || teamTags.some(box=>intersects(rect,box))){
      surface.restore();
      return false;
    }
    surface.fillStyle="#261b15df";
    surface.beginPath();surface.roundRect(left,y,w,h,4);surface.fill();
    surface.beginPath();surface.moveTo(x-3,y+h-1);surface.lineTo(x,y+h+4);surface.lineTo(x+3,y+h-1);surface.fill();
    surface.fillStyle="#f5e7cf";surface.textAlign="center";surface.textBaseline="middle";
    lines.forEach((line,i)=>surface.fillText(line,left+w/2,y+3+lineHeight*(i+.5)));
    surface.restore();
    teamTags.push(rect);
    return true;
  }

  function drawWorkRemarks(timestamp,moving){
    if(!officeChatter || !moving || screenMode || sceneState.current!=="none" || audienceSample?.speaker)return [];
    const byId=new Map([...seats,...wbStations].filter(isWorking).map(seat=>[seat.name,seat]));
    return officeChatter.tick(timestamp,[...byId].map(([id,seat])=>({id,job:seat.job || ""}))).filter(remark=>{
      const seat=byId.get(remark.id);
      const point=projection(seat.x,seat.z+.64);
      if(point.x<40 || point.x>size.width-40)return false;
      return paintCourtRemark(traffic,remark.text,point.x,point.y-personHeight(profiles.officer,seat.z)*.74-12);
    });
  }

  function drawTraffic(timestamp,force=false) {
    motionFrame=0;
    const moving=!wall.hidden && !document.hidden && !reducedMotion.matches;
    const manualMotion=!wall.hidden && !document.hidden
      && (deskServiceShow || seatWalks.size>0);
    if((moving || manualMotion) && !force && timestamp-lastMotionPaint<32) {
      motionFrame=requestAnimationFrame(drawTraffic);
      return;
    }
    lastMotionPaint=timestamp;
    traffic.clearRect(0,0,size.width,size.height);
    const canvasRect=canvas.getBoundingClientRect();
    obstacles=[...wall.querySelectorAll(".court-tablet,.office-camera,.office-home")].map(el=>{
      const b=el.getBoundingClientRect();
      return {left:b.left-canvasRect.left,top:b.top-canvasRect.top,right:b.right-canvasRect.left,bottom:b.bottom-canvasRect.top};
    });
    nameplates=[];
    floorPeople.clear();
    guardMeasurement=null;
    if(moving)zoneAudit.frame();
    trackedNames=[];
    typing=[];
    paintedLedgerLamps={};
    paintedSeatWork={};
    depthLayers=[];
    teamTags=[];
    dogs=[];
    // 场面期间交货与联动都暂停新开一趟：已在半路的在开场前已演完（requestScene 的 pending 把关），
    // 排队的完成/联动事件留在各自队列里，散场后照常补演（第 13 条验收第 5 项；联动队列同口径，
    // 否则上朝时皇帝走位/封驳送卷会与场面抢人）。
    if(sceneState.current==="none"){advanceDelivery(timestamp,moving);advanceLinkage(timestamp,moving);}
    advanceAudience(timestamp,moving);
    tickScene(moving?timestamp:0);
    tickSeatWalks(moving?timestamp:0,manualMotion?timestamp:0);
    tickCastWalks(moving?timestamp:0);
    const activeGroups=visibleGroups();
    for(const seat of seats) {
      if(!visibleSeat(seat,activeGroups)) continue;
      atDepth(seat.z+.64,()=>drawFurniture(seat,traffic,moving?timestamp:0));
      if(isWorking(seat) && !castWalks.has("雪纳瑞"))drawHound(seat,traffic,moving?timestamp:0);
      const label=seatWorkLabel(seat);
      if(label && !awaySeats.has(seat)){
        // 工位名牌：钉在桌前正下方固定距离（0.13 米），全场一致（第四轮 C2）。
        const point=projection(seat.x,seat.z+.64);
        queueSeatName(label,point.x,point.y+point.scale*.13,personHeight(profiles.officer,seat.z),seat.z+.64);
      }
    }
    // 上朝 cast 期间巡逻时钟冻结：锦衣卫由 cast 接管走位，散朝归位后从冻结点续巡。
    const guardWalk=seatWalks.get(patrol);
    patrolFrame=patrolMotion.tick(moving && patrolClock!==null && !castWalks.has("锦衣卫") && !guardWalk?timestamp-patrolClock:0);
    patrolClock=moving ? timestamp : null;
    const guardCast=castWalks.get("锦衣卫");
    const guardPose=guardCast?.pose || guardWalk?.pose;
    if(guardPose){
      const p=guardPose;
      patrolFrame={...patrolFrame,visible:true,chat:null,escorts:guardCast?[]:patrolFrame.escorts,
        lead:{x:p.x,z:p.z,direction:p.walking?p.direction:"back",frame:p.frame || 0,
          moving:Boolean(p.walking),dx:0,dz:0}};
    }
    if(moving && patrolFrame.visible){
      zoneAudit.check("锦衣卫","guard",patrolFrame.lead.x,patrolFrame.lead.z,{desks:deskZones});
      patrolFrame.escorts.forEach((pose,i)=>zoneAudit.check("护卫"+(i+1),"escort",pose.x,pose.z,{desks:deskZones}));
    }
    let royalSpeechAnchor=null;
    const manualCast=royalPeople.map(person=>seatWalks.get(person)?.pose);
    if(hasCourt3D()){
      const result=court3D.render(size.width,size.height,{
        project:projection,
        scaleHeight:(heightM,z)=>heightM*room.standingProjection*depthScale(z),
        officers:[actors[0],actors[3]],
        working:seats.filter(isWorking).map(seat=>({id:seat.name,x:seat.x,z:seat.z,groupX:seat.group.x})),
        seatedFramingHeight:1.31*Math.max(0,...hitboxes.filter(box=>box.seat.group).map(box=>box.height/.57))/projection(0,0).scale,
        attendantOverride:handoffPose?.attendant || null,
        manualCast,
        // 第 9 条：皇帝面谕中给出御驾覆盖位，并冻结自主剧目时钟（让路）
        royalOverride:royalSample?.pose || null,
        chiefAudience:Boolean(audience && !audience.retreat && audienceSample?.phase!=="return"),
        holdCourt:Boolean(manualRoyalWalk() || royalRun || (audience && !audience.retreat && audienceSample?.phase!=="return"))
      },timestamp,moving);
      if(moving){
        zoneAudit.check("皇帝","emperor",result.royal.x,result.royal.z);
        zoneAudit.check("左侍从","attendant",result.left.x,result.left.z);
        zoneAudit.check("右侍从(剧目)","attendant",result.right.x,result.right.z);
      }
      for(const {z,paint} of result.spriteCommands)atDepth(z,()=>paint(traffic));
      obstacles.push(...result.spriteBoxes);
      royalSpeechAnchor=result.measurements.emperor;
      [result.royal,result.left,result.right].forEach((pose,index)=>{
        const box=result.measurements[["emperor","attendant","rightAttendant"][index]];
        if(box)recordFloorPerson(royalPeople[index],pose,box,box.height,box.width*.42);
      });
      wall.dataset.courtMotion=result.action;
      wall.dataset.royalSunglasses=String(result.sunglasses);
      wall.dataset.workDance=JSON.stringify(result.workDance);
      if(result.performance)wall.dataset.courtTroupe=result.performance.join(":");
      else delete wall.dataset.courtTroupe;
      wall.dataset.courtFoot=[result.royal.x.toFixed(2),result.royal.z.toFixed(2)].join(",");
      const projectedFeet=[result.royal,result.left,result.right].map(({x,z})=>window.courtProjectGround(projection,x,z));
      const biggestDesk=Math.max(0,...hitboxes.filter(box=>box.seat.group).map(box=>box.height/.57));
      wall.dataset.courtGround=JSON.stringify({feet:projectedFeet,frame:hallFrame,cast:result.measurements,biggestDesk,elapsed:result.elapsed,royal:{x:result.royal.x,z:result.royal.z}});
    }
    // 动作挂真账（1008 第五节）：宰相先去卡住的工位「催问」，没有卡住的就轮着走工位调度；
    // 纪委先去进入自验阶段（进度 ≥80%）的工位「查验」，没有就轮着巡查。
    if(moving && timestamp-lastMinisterRound>28000){
      const blocked=seats.filter(seat=>seat.tone==="wait");
      const visit=blocked.length?blocked:seats.filter(isWorking);
      const seat=visit[Math.floor(timestamp/28000)%Math.max(1,visit.length)];
      if(seat){sendDuty(actors[0],{x:seat.x,z:seat.z+1.48});actors[0].errand=blocked.length?"催问 · "+displayName(seat):"调度 · "+displayName(seat);}
      lastMinisterRound=timestamp;
    }
    if(moving && workingGroups().size && timestamp-lastNotice>18000){
      const checking=seats.filter(seat=>isWorking(seat) && seat.progress>=.8);
      const visit=checking.length?checking:seats.filter(isWorking);
      const seat=visit[(Math.floor(timestamp/18000)+Math.max(1,Math.floor(visit.length/2)))%visit.length];
      if(seat){sendDuty(actors[3],{x:seat.x,z:seat.z+1.25});actors[3].errand=(checking.length?"查验 · ":"巡查 · ")+displayName(seat);}
      lastNotice=timestamp;
    }
    movingHits.clear();
    const roles=[];
    for(const actor of actors)if(actor!==patrol){
      const h=drawActor(actor,traffic,moving?timestamp:0);
      movingHits.set(actor,h);
      roles.push({name:actor.name,mode:h.mode,x:h.x,y:h.y,height:h.height/.55});
    }
    const pilgrimsState=drawJourney(traffic,moving?timestamp:0);
    drawWBTeam(traffic,moving?timestamp:0);
    for(const [person,walk] of seatWalks)if(person.group)drawSeatWalker(person,walk,traffic,moving?timestamp:0);
    const yorkieCast=castWalks.get("约克夏");
    if(yorkieCast || guardCast || guardWalk){
      // 锦衣卫和约克夏归位前保留巡逻尾迹。重建尾迹会在主将同深度向右补一条直线，
      // 该直线没有检查桌区，容易在散朝后让狗从桌里出现。
      const pose=yorkieCast?.pose || lastYorkiePose;
      if(pose)drawYorkie({x:pose.x,z:pose.z,
        direction:pose.walking?pose.direction:(pose.direction || "back"),
        moving:Boolean(pose.walking),frame:pose.frame || 0,distanceMeters:0},
        traffic,moving?timestamp:0);
    }else{
      const yorkie=yorkieTrail.tick(patrolFrame.lead,patrolFrame.visible);
      if(yorkie){
        lastYorkiePose={x:yorkie.x,z:yorkie.z,direction:yorkie.direction};
        drawYorkie(yorkie,traffic,moving?timestamp:0);
        if(moving)zoneAudit.check("约克夏","yorkie",yorkie.x,yorkie.z,{desks:deskZones});
      }
    }
    const schnauzerCast=castWalks.get("雪纳瑞");
    if(schnauzerCast?.pose){
      const sheet=imageReady(schnauzerClear)?schnauzerClear:schnauzerRest;
      if(imageReady(sheet)){
        const pose=schnauzerCast.pose;
        const drawn=roleSprite(traffic,sheet,pose,{stature:profiles.schnauzer,frames:4,anchorFeet:true,
          frame:pose.walking?(pose.frame || 0):Math.floor(timestamp/2400)%4});
        if(drawn)dogs.push({breed:"schnauzer",seat:null,group:"侍卫行",x:drawn.point.x,y:drawn.point.y,
          width:drawn.width,height:drawn.height,worldX:pose.x,worldZ:pose.z,frame:pose.frame || 0,
          moving:Boolean(pose.walking),distanceMeters:0,shadowX:drawn.point.x,shadowY:drawn.point.y-1});
      }
    }
    drawDelivery(traffic);
    drawLinkage(traffic,moving?timestamp:0);
    patrolHit=drawPatrol(traffic,patrolFrame);
    for(const group of activeGroups) groupDeck(group,traffic);
    deskServiceFrames=[];
    drawModelTeam(traffic,moving?timestamp:0);
    depthLayers.sort((a,b)=>a.z-b.z).forEach(layer=>layer.paint());
    const lampReadout=JSON.stringify(paintedLedgerLamps);
    if(!screenMode && canvas.dataset.ledgerLamps!==lampReadout)canvas.dataset.ledgerLamps=lampReadout;
    if(!screenMode){
      const seatReadout=JSON.stringify([...seats,...wbStations,{name:"海瑞",group:{title:"封驳案"}}].map(seat=>({
        seat:seat.name,group:seat.group.title,...paintedSeatWork[seat.name],
        painted:Object.hasOwn(paintedSeatWork,seat.name)
      })));
      if(canvas.dataset.seatWork!==seatReadout)canvas.dataset.seatWork=seatReadout;
    }
    if(patrolHit)placeHit(patrolHit);
    for(const hit of movingHits.values())if(buttons.has(hit.seat))placeHit(hit);
    if(guardMeasurement && guardMeasurement.x>=Math.max(hallBounds.left,0) &&
      guardMeasurement.x<=Math.min(hallBounds.right,size.width) &&
      guardMeasurement.y-guardMeasurement.height<size.height && guardMeasurement.y>0)
      trackedNames.push({text:"锦衣卫",...guardMeasurement});
    for(const name of trackedNames){
      if(name.x>=0 && name.x<=size.width && name.y-name.height>=0 && name.y-name.height<size.height)
        drawTrackedName(traffic,name);
    }
    paintNames(traffic);
    const remarks=drawWorkRemarks(timestamp,moving);
    if(audienceSample?.speaker){
      const hit=movingHits.get(chief);
      const anchor=audienceSample.speaker==="chief" && hit?
        {x:hit.x,y:hit.y-hit.height-19}:royalSpeechAnchor?
        {x:royalSpeechAnchor.x,y:royalSpeechAnchor.y-royalSpeechAnchor.height-8}:null;
      if(anchor)paintCourtRemark(traffic,audienceSample.text,anchor.x,anchor.y);
    }
    if(noGoMark){
      if(timestamp<noGoMark.until){
        traffic.save();
        traffic.font="600 12px "+NAME_FONT;
        const label="此处不可去";
        const w=traffic.measureText(label).width+16;
        traffic.fillStyle="#3d0f0ad9";
        traffic.beginPath();traffic.roundRect(noGoMark.x-w/2,noGoMark.y-32,w,20,5);traffic.fill();
        traffic.lineWidth=1;traffic.strokeStyle="#d9a85a";traffic.stroke();
        traffic.fillStyle="#ffd9a8";traffic.textAlign="center";traffic.textBaseline="middle";
        traffic.fillText(label,noGoMark.x,noGoMark.y-21);
        traffic.restore();
      }else noGoMark=null;
    }
    drawLanterns(traffic,timestamp);
    placeTablet();
    placeSeatTip();
    wall.dataset.courtLayout=JSON.stringify({labels:teamTags,obstacles,dogs,guard:guardMeasurement,typing,roles,pilgrims:pilgrimsState,
      duties:roleMoves.size,deskServices:deskServiceFrames,remarks,delivery:delivery?.seat.name || null});
    if(moving && zoneAudit.report().frames%30===0)wall.dataset.zoneAudit=JSON.stringify(zoneAudit.report());
    if(moving || manualMotion)motionFrame=requestAnimationFrame(drawTraffic);
  }

  function placeHit(hit){
    const button=buttons.get(hit.seat);
    const radiusX=Math.max(10,hit.width),radiusY=Math.max(11,hit.height);
    button.style.cssText="left:"+(hit.x-radiusX)+"px;top:"+(hit.y-radiusY)+
      "px;width:"+radiusX*2+"px;height:"+radiusY*2+"px";
  }

  function placeControls(){
    const key=JSON.stringify([size.width,size.height,camera.zoom,camera.target?.x,camera.target?.z,selected?.name,hitboxes.map(hit=>hit.seat.name)]);
    const shown=new Set(hitboxes.map(hit=>hit.seat));
    for(const seat of seats) buttons.get(seat).hidden=!shown.has(seat);
    buttons.get(chief).hidden=!shown.has(chief);
    for(const station of stationButtonSet) buttons.get(station).hidden=!shown.has(station);
    if(key===positionKey) return;
    positionKey=key;
    for(const hit of hitboxes) placeHit(hit);
  }

  function recordFloorPerson(seat,pose,point,height,width){
    if(screenMode)return;
    floorPeople.set(seat,{seat,pose,x:point.x,y:point.y-height*.5,width:Math.max(5,width),height:height*.5});
  }

  function currentHit(item){
    return item===patrol ? patrolHit : floorPeople.get(item) || movingHits.get(item) || hitboxes.find(hit=>hit.seat===item);
  }

  function placeSeatTip(){
    if(!selected)return;
    const hit=currentHit(selected);
    const visible=hit && hit.x>=0 && hit.x<=size.width && hit.y>=0 && hit.y<=size.height;
    tip.classList.toggle("out-of-view",!visible);
    tipPointer.hidden=!visible;
    if(!visible)return;
    const w=tip.offsetWidth,h=tip.offsetHeight;
    const gap=12;
    const candidates=[
      [hit.x-w/2,hit.y-hit.height-h-gap],[hit.x+hit.width+gap,hit.y-h/2],
      [hit.x-hit.width-w-gap,hit.y-h/2],[hit.x-w/2,hit.y+hit.height+gap]
    ].map(([x,y])=>{
      const left=clamp(x,8,Math.max(8,size.width-w-8));
      const top=clamp(y,8,Math.max(8,size.height-h-8));
      const targetOverlap=Math.max(0,Math.min(left+w,hit.x+hit.width)-Math.max(left,hit.x-hit.width))*
        Math.max(0,Math.min(top+h,hit.y+hit.height)-Math.max(top,hit.y-hit.height));
      return {left,top,score:targetOverlap+Math.hypot(left-x,top-y)};
    });
    const best=candidates.reduce((a,b)=>a.score<=b.score?a:b);
    const x=Math.round(best.left),y=Math.round(best.top);
    tip.style.left=x+"px";
    tip.style.top=y+"px";
    const ax=hit.x,ay=hit.y-hit.height*.56;
    const bx=clamp(ax,x,x+w),by=clamp(ay,y,y+h);
    tipPointer.style.left=ax+"px";
    tipPointer.style.top=ay+"px";
    tipPointer.style.width=Math.hypot(bx-ax,by-ay)+"px";
    tipPointer.style.transform="rotate("+Math.atan2(by-ay,bx-ax)+"rad)";
  }

  function render(timestamp){
    scheduled=0;
    if(wall.hidden || !ctx)return;
    if(!court3D){
      openingCast.forEach(imageReady);
      court3D=createAnimation();
    }
    const bounds=canvas.getBoundingClientRect();
    if(!bounds.width || !bounds.height)return;
    const dpr=Math.min(2,devicePixelRatio);
    if(bounds.width!==size.width || bounds.height!==size.height || dpr!==size.dpr) {
      size={width:bounds.width,height:bounds.height,dpr};
      canvas.width=Math.round(size.width*dpr);
      canvas.height=Math.round(size.height*dpr);
      routes.width=canvas.width;
      routes.height=canvas.height;
      traffic.setTransform(dpr,0,0,dpr,0,0);
    }
    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.clearRect(0,0,size.width,size.height);
    const frameProjection=makeProjection(size.width,size.height);
    hitboxes=[];
    teamTags=[];
    const {width,depth}=overview;
    const origin=frameProjection(-width/2,-depth/2),end=frameProjection(width/2,depth/2);
    hallBounds={left:origin.x,top:origin.y,right:end.x,bottom:end.y};
    hallFrame=photographFrame(origin,end,!screenMode && Boolean(continuousHall.naturalWidth));
    projection=(x,z)=>({x:hallFrame.left+(x/width+.5)*hallFrame.width,
      y:hallFrame.top+(z/depth+.5)*hallFrame.height,scale:hallFrame.height/room.depthM});
    if(!drawContinuousHall() && imageReady(hall)) {
      if(screenMode && camera.zoom===1 && (origin.y>1 || end.y<size.height-1)) {
        ctx.save();
        ctx.globalAlpha=.22;
        ctx.filter="blur(14px)";
        drawHall({x:0,y:0},{x:size.width,y:size.height});
        ctx.restore();
      }
      drawHall(origin,end);
    }
    placeAnnexes(frameProjection);
    controlDeck();
    if(!hasCourt3D())drawAttendants();
    const activeGroups=visibleGroups();
    for(const seat of seats) if(visibleSeat(seat,activeGroups)) hitboxes.push(drawFurniture(seat,ctx,0,false));
    for(const station of wbStations)hitboxes.push(drawFurniture(station,ctx,0,false));
    for(const actor of actors) if(actor!==patrol) hitboxes.push(drawActor(actor,traffic,0,false));
    const chiefHit=drawChief(traffic,0,false);
    if(chiefHit)hitboxes.push(chiefHit);
    cancelAnimationFrame(motionFrame);
    drawTraffic(timestamp,true);
    placeControls();
  }

  // —— 左上实物牌匾（1012 第三节、1090 第 7 条）——
  // 深色木匾、金边、金字，挂在左侧第一、二根柱子之间的梁下；按大殿底图坐标定位，跟着画面一起缩放。
  // 只写三行：在干 N · 卡住 N · 今天干成 N；字高＝队牌那一级再放大一倍。点开看详情（2 小时内警报、卡住的事）。
  const tablet=wall.querySelector("[data-tablet]");
  const tabletLines=wall.querySelector("[data-tablet-lines]");
  const tabletDetail=wall.querySelector("[data-tablet-detail]");
  const tabletBody=wall.querySelector("[data-tablet-body]");
  const TABLET_ANCHOR={x:640/4096,y:250/2048};
  function placeTablet(){
    if(!tablet || screenMode || !hallFrame)return;
    const font=2*nameFont("team",personHeight(profiles.officer,-1.4));
    tablet.style.setProperty("--tablet-font",font.toFixed(1)+"px");
    // 匾心对准左侧第一、二根柱子之间；画面左缘裁掉一截时，至少留出 14 像素，不让匾出画。
    const width=tablet.offsetWidth || 240;
    const x=Math.max(14,hallFrame.left+hallFrame.width*TABLET_ANCHOR.x-width/2), y=hallFrame.top+hallFrame.height*TABLET_ANCHOR.y;
    const key=x.toFixed(1)+","+y.toFixed(1);
    if(tablet.dataset.at!==key){tablet.dataset.at=key;tablet.style.left=x+"px";tablet.style.top=y+"px";}
    if(!tabletDetail.hidden){
      const box=tablet.getBoundingClientRect(),pane=canvas.getBoundingClientRect();
      tabletDetail.style.left=Math.max(8,box.left-pane.left)+"px";
      tabletDetail.style.top=Math.min(size.height-tabletDetail.offsetHeight-8,box.bottom-pane.top+8)+"px";
    }
  }
  function tabletText(model){
    const L=window.chituLive;
    const working=model.working ? model.working.length : "暂无";
    const stuckList=model.stuck;
    const longest=stuckList?.find(item=>Number.isFinite(item.since));
    const staleSecs=model.staleSections || [];
    const stuckStale=staleSecs.includes("waiting") || staleSecs.includes("roles");
    const doneStale=staleSecs.includes("release");
    const stuck=stuckList ? stuckList.length+(stuckStale?"（数据过期）":"") : "暂无";
    const done=model.doneToday ? model.doneToday.length+(doneStale?"（数据过期）":"") : "暂无";
    return {lines:["在干 "+working,"卡住 "+stuck,"今天干成 "+done],
      strip:"在干 "+working+" · 卡住 "+stuck+(longest?"（最久 "+L.span(model.now-longest.since)+"，等"+longest.who+"）":"")+" · 今天干成 "+done};
  }
  function renderTabletDetail(model){
    const L=window.chituLive;
    const block=(title,items,empty,stale)=>{
      const wrap=document.createElement("section");
      const h=document.createElement("h3");h.textContent=title+(stale?" · 数据过期":"");wrap.append(h);
      if(!items){const p=document.createElement("p");p.textContent="数据读不到";wrap.append(p);return wrap;}
      if(!items.length){const p=document.createElement("p");p.textContent=stale?empty+"（数据过期）":empty;wrap.append(p);return wrap;}
      const ol=document.createElement("ol");
      for(const item of items){
        const li=document.createElement("li");
        const url=item.ref?.url;
        const node=document.createElement(url?"a":"span");
        if(url){node.href=url.startsWith("/")?"."+url:url;node.target="_blank";node.rel="noopener";}
        node.textContent=item.text;li.append(node);ol.append(li);
      }
      wrap.append(ol);return wrap;
    };
    const staleSecs=model.staleSections || [];
    tabletBody.replaceChildren(
      block("谁在干活",model.working?.map(row=>({text:row.who+" · "+row.job,ref:row.ref})),"暂无在岗任务",false),
      block("警报（2 小时内）",model.alerts.map(a=>({text:a.where+" · "+L.span(model.now-a.since)+"前"+(a.stale?" · 数据过期":""),ref:a.ref})),"没有",staleSecs.includes("sessions") || staleSecs.includes("memory")),
      block("卡住",model.stuck?.map(s=>({text:s.where+" · 等"+s.who+" · "+(Number.isFinite(s.since)?L.span(model.now-s.since):"时长未登记"),ref:s.ref})),"没有",staleSecs.includes("waiting") || staleSecs.includes("roles")),
      block("今天干成",model.doneToday?.map(d=>({text:L.clock(d.at)+" "+d.title,ref:d.ref})),"今天还没有",staleSecs.includes("release"))
    );
  }
  let lastDone=null;
  window.chituLive?.subscribe(model=>{
    latestCouncilModel=model;
    if(selected===chief){seatJob.textContent=tabletText(model).strip;}
    const {lines}=tabletText(model);
    // 朝堂牌匾与横幅的「在干」只认 live.json 的真数：全场在干行数（各井真源之和，
    // 本机行就是桥/db 真值）。全屏只许这一个在干总数；卡住、今天干成照旧走台账模型。
    if(!screenMode && liveWorkingCount!==null){
      lines[0]="在干 "+liveWorkingCount;
    }
    if(tabletLines)tabletLines.replaceChildren(...lines.map(text=>{const span=document.createElement("span");span.textContent=text;return span;}));
    const stripText=document.querySelector("[data-strip-text]");
    if(stripText)stripText.textContent=lines.join("　·　");
    if(tabletDetail && !tabletDetail.hidden)renderTabletDetail(model);
    // 钟：今天又有一件终验通过（首次读数只立基线，不响）。
    const done=model.doneToday?.length ?? null;
    if(lastDone!==null && done!==null && done>lastDone)ringBell();
    if(done!==null)lastDone=done;
    let mark=document.querySelector(".demo-mark");
    if(model.demo && !mark){mark=document.createElement("div");mark.className="demo-mark";mark.textContent="示例数据";document.body.append(mark);}
  });
  tablet?.addEventListener("click",()=>{
    tabletDetail.hidden=!tabletDetail.hidden;
    tablet.setAttribute("aria-expanded",String(!tabletDetail.hidden));
    if(!tabletDetail.hidden && window.chituLiveModel)renderTabletDetail(window.chituLiveModel);
    placeTablet();
  });
  wall.querySelector("[data-tablet-close]")?.addEventListener("click",()=>{tabletDetail.hidden=true;tablet.setAttribute("aria-expanded","false");tablet.focus();});

  // —— 钟鼓：不用涟漪，改成殿内宫灯一齐亮一下、烛火一晃，配钟声（声音默认关，1012 第四节）——
  // 宫灯位置取自大殿底图（4096×2048 像素坐标）：梁下吊灯和台前座灯，左右对称。
  const LANTERNS=[[368,92,1.25],[800,122,1.1],[1378,68,1.1],[1057,348,.7],[1365,338,.7],[1722,318,.65]]
    .flatMap(([x,y,r])=>[[x,y,r],[4096-x,y,r]]);
  let bellAt=-Infinity;
  function drawLanterns(surface,time){
    const age=(time-bellAt)/1000;
    if(age>=0 && age<2.4)wall.dataset.lanternAge=age.toFixed(2);
    if(!(age>=0 && age<2.4) || !hallFrame){ if(canvas.style.filter)canvas.style.filter=""; return; }
    // 起亮 0.18 秒，满亮停 0.5 秒，再慢慢落回去；同时整殿暖光微微提一下。
    const envelope=age<.18?age/.18:age<.7?1:Math.exp(-(age-.7)*1.7);
    surface.save();
    surface.globalCompositeOperation="lighter";
    surface.fillStyle="rgba(255,190,110,"+(.07*envelope).toFixed(3)+")";
    surface.fillRect(hallFrame.left,hallFrame.top,hallFrame.width,hallFrame.height);
    // 整殿灯一亮：大殿底图本身提亮、略暖，带烛火一晃（亮度随时间小幅抖动）；灯周围再加一圈光晕落在木作上。
    const sway=1+.06*Math.sin(time/37)*Math.sin(time/91);
    canvas.style.filter="brightness("+(1+.24*envelope*sway).toFixed(3)+") saturate("+(1+.12*envelope).toFixed(3)+")";
    LANTERNS.forEach(([x,y,r],i)=>{
      const flicker=.82+.18*Math.sin(time/47+i*1.7)*Math.sin(time/83+i);
      const px=hallFrame.left+hallFrame.width*x/4096, py=hallFrame.top+hallFrame.height*y/2048;
      // 灯一亮，照亮灯周围的木作和地面（光晕约 3 倍灯径），不是灯本身发白。
      const radius=hallFrame.width*.075*r;
      const glow=surface.createRadialGradient(px,py,0,px,py,radius);
      glow.addColorStop(0,"rgba(255,220,150,"+(.85*envelope*flicker).toFixed(3)+")");
      glow.addColorStop(.3,"rgba(255,175,85,"+(.42*envelope*flicker).toFixed(3)+")");
      glow.addColorStop(1,"rgba(255,140,60,0)");
      surface.fillStyle=glow;
      surface.fillRect(px-radius,py-radius,radius*2,radius*2);
    });
    surface.restore();
  }
  const soundButton=wall.querySelector("[data-sound]");
  const soundOn=()=>{try{return localStorage.getItem("chitu.sound")==="on";}catch{return false;}};
  function syncSound(){soundButton?.setAttribute("aria-pressed",String(soundOn()));}
  soundButton?.addEventListener("click",()=>{try{localStorage.setItem("chitu.sound",soundOn()?"off":"on");}catch{}syncSound();try{window.chituBgm?.refresh?.();}catch{}if(soundOn())chime();else stopAudienceVoice();});
  syncSound();
  const modelButton=wall.querySelector("[data-model-team]");
  let deskServiceShow=null,lastServiceSeat=null,servicePerformer=0;
  function syncModelButton(){
    modelButton?.setAttribute("aria-pressed",String(Boolean(deskServiceShow)));
    if(modelButton)modelButton.title=deskServiceShow?"桌下服务进行中":"请模特到正在干活的席位做桌下服务";
  }

  function drawDeskServiceShow(surface,time){
    const show=deskServiceShow;
    if(!show)return;
    const elapsed=Math.max(0,time-show.started)/1000;
    const returnAt=show.duration+6.8;
    if(elapsed>=returnAt+show.duration){
      deskServiceShow=null;
      delete wall.dataset.deskServiceShow;
      syncModelButton();
      return;
    }
    const returning=elapsed>=returnAt;
    const holding=elapsed>=show.duration && !returning;
    const track=returning?show.route.back:show.route.out;
    const pose=trackWalk(track,returning?elapsed-returnAt:elapsed,show.duration,"attendant");
    if(holding){
      if(isWorking(show.seat)){
        drawDeskService(surface,show.seat,show.front,show.atlas,show.id,"理线",(elapsed-show.duration)*1000);
      }else{
        // The desk is no longer occupied. Start the return from its approach point.
        show.started=time-returnAt*1000;
      }
    }else{
      drawModelFigure(surface,show.walkFile,pose.x,pose.z,pose.direction==="left",0,show.id);
      zoneAudit.check(show.seat.name,"courier",pose.x,pose.z,{desks:deskZones});
    }
    wall.dataset.deskServiceShow=JSON.stringify({id:show.id,seat:show.seat.name,
      phase:holding?"桌下服务":returning?"回列":"出列",x:pose.x,z:pose.z});
    return show.id;
  }

  modelButton?.addEventListener("click",()=>{
    if(deskServiceShow || sceneState.current!=="none" || sceneState.pending || !modelCalibReady)return;
    const active=new Set((modelState?.models || []).map(model=>model.modelId));
    const working=[...seats,...wbStations].filter(isWorking);
    const start=working.findIndex(seat=>seat.name===lastServiceSeat)+1;
    for(const seat of [...working.slice(start),...working.slice(0,start)]){
      const front=modelServicePoint(seat,deskZones);
      if(!front)continue;
      for(let n=0;n<serviceModels.length;n++){
        const index=(servicePerformer+n)%serviceModels.length;
        const id=serviceModels[index];
        if(active.has(id) || seatWalks.has(modelPeople.get(id)))continue;
        const route=manualFloorRoute(modelHome(index),front,-1);
        if(!route || !route.out.length)continue;
        const atlas=modelImages.get(id+"-work");
        const walkFile="court-model-"+id+"-approach-calibrated.webp";
        if(!imageReady(atlas) || !imageReady(modelImages.get(walkFile)))continue;
        deskServiceShow={id,seat,front,atlas,walkFile,route,duration:route.out.length/1.18,started:performance.now()};
        lastServiceSeat=seat.name;
        servicePerformer=index+1;
        syncModelButton();
        requestDraw(true);
        return;
      }
    }
  });
  syncModelButton();
  let audio;
  // 共用上下文恢复兜底（全审线6问题 3）：上下文若在无用户手势时被数据
  // 回调先建成，会停在 suspended 且从不自愈——编钟/磬/鼓整页哑。起播前
  // 先 resume，再挂两个恢复点：首次手势（pointerdown/keydown）与页面
  // 回到前台（visibilitychange），挂起的上下文一有机会就拉回来。
  function audioCtx(){
    try{
      audio ||= new AudioContext();
      if(audio.state==="suspended"){const p=audio.resume();if(p&&p.catch)p.catch(()=>{});}
    }catch{}
    return audio;
  }
  function resumeAudio(){
    if(audio && audio.state==="suspended"){try{const p=audio.resume();if(p&&p.catch)p.catch(()=>{});}catch{}}
  }
  window.addEventListener("pointerdown",resumeAudio);
  window.addEventListener("keydown",resumeAudio);
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)resumeAudio();});
  function chime(){
    try{
      audioCtx();
      const t=audio.currentTime+.02;
      // 编钟式的钟声：几个非谐和泛音，各自指数衰减。
      for(const [ratio,gain,decay] of [[1,.32,3.2],[2.76,.14,1.8],[5.4,.07,1.1],[8.93,.035,.7]]){
        const osc=audio.createOscillator(),amp=audio.createGain();
        osc.type="sine";osc.frequency.value=196*ratio;
        amp.gain.setValueAtTime(0,t);amp.gain.linearRampToValueAtTime(gain,t+.008);amp.gain.exponentialRampToValueAtTime(.0001,t+decay);
        osc.connect(amp).connect(audio.destination);osc.start(t);osc.stop(t+decay+.05);
      }
    }catch{}
  }
  function ringBell(){
    bellAt=performance.now();
    wall.dataset.bell=String(Date.now());
    // 完工声互斥（全审线6问题 2）：与 court-sfx 的 complete 磬声共用令牌，
    // 先响的赢，后到的吞掉——灯亮与 dataset 标记照旧，只拦钟声本身。
    if(soundOn() && window.chituSfx?.claimDone?.() !== false)chime();
    requestDraw(true);
  }

  // 磬（第 4 条完成交接）：石磬声——高音泛音、快起慢落，与编钟的低音分开。受声效开关管（调用处判）。
  function qing(){
    try{
      audioCtx();
      const t=audio.currentTime+.02;
      for(const [ratio,gain,decay] of [[1,.20,1.6],[2.4,.09,.9],[4.1,.045,.5]]){
        const osc=audio.createOscillator(),amp=audio.createGain();
        osc.type="sine";osc.frequency.value=1568*ratio;
        amp.gain.setValueAtTime(0,t);amp.gain.linearRampToValueAtTime(gain,t+.006);amp.gain.exponentialRampToValueAtTime(.0001,t+decay);
        osc.connect(amp).connect(audio.destination);osc.start(t);osc.stop(t+decay+.05);
      }
    }catch{}
  }
  // 急促鼓点（第 11 条急件）：三连低鼓，短促。受声效开关管（调用处判）。
  function drum(){
    try{
      audioCtx();
      const t0=audio.currentTime+.02;
      for(let i=0;i<3;i++){
        const t=t0+i*.16;
        const osc=audio.createOscillator(),amp=audio.createGain();
        osc.type="sine";osc.frequency.setValueAtTime(150,t);osc.frequency.exponentialRampToValueAtTime(70,t+.09);
        amp.gain.setValueAtTime(0,t);amp.gain.linearRampToValueAtTime(.28,t+.008);amp.gain.exponentialRampToValueAtTime(.0001,t+.12);
        osc.connect(amp).connect(audio.destination);osc.start(t);osc.stop(t+.15);
      }
    }catch{}
  }

  // 上朝人声（第 13 条，定版七项第 4 项）：自家声音模型生成的两段人声随页面托管，
  // 第三批上朝场面在行礼后调 window.chituCourtVoice.sequence()：先齐呼、后皇帝
  // 回话，顺序定死、逐字原文。声效开关的唯一例外（定版七项第 6 项）：上朝是
  // 老板亲手点的场面，点下去即视为要听，这两段人声不受 chitu.sound 开关拦截；
  // 其余声效（钟/磬/鼓/腾云）照旧受开关管。音频文件缺失时静默降级，不许报错断页。
  const courtVoice={
    chant:new Audio("./assets/court-voice-chant.mp3"),
    emperor:new Audio("./assets/court-voice-emperor.mp3")
  };
  for(const clip of Object.values(courtVoice)){
    clip.preload="auto";
    clip.addEventListener("error",()=>{clip.dataset.failed="1";});
  }
  function playClip(clip){
    return new Promise(resolve=>{
      if(!clip || clip.dataset.failed){resolve(false);return;}
      const done=ok=>{clip.removeEventListener("ended",onEnd);clip.removeEventListener("error",onErr);resolve(ok);};
      const onEnd=()=>done(true), onErr=()=>done(false);
      clip.addEventListener("ended",onEnd);clip.addEventListener("error",onErr);
      try{clip.currentTime=0;}catch{}
      clip.play().catch(()=>done(false));
    });
  }
  async function playCourtVoices(){
    wall.dataset.courtVoice="chant";
    await playClip(courtVoice.chant);
    wall.dataset.courtVoice="emperor";
    await playClip(courtVoice.emperor);
    delete wall.dataset.courtVoice;
  }
  window.chituCourtVoice=Object.freeze({
    chant:()=>playClip(courtVoice.chant),
    emperor:()=>playClip(courtVoice.emperor),
    sequence:playCourtVoices
  });

  function sync(){
    fullscreenButton?.setAttribute("aria-pressed",String(document.fullscreenElement===wall));
    const fullscreenLabel=document.fullscreenElement===wall?"退出全屏":"全屏";
    fullscreenButton?.setAttribute("aria-label",fullscreenLabel);
    if(fullscreenButton)fullscreenButton.title=fullscreenLabel;
    requestDraw(true);
  }

  function adjust(action){
    if(action==="in" || action==="out"){
      const direction=action==="in"?1:-1;
      camera.zoom=clamp(camera.zoom*Math.pow(1.24,direction),.72,4);
      if(camera.zoom<=1)camera.target=null;
      else if(selected===patrol) {
        camera.target=patrolFrame.lead;
      } else if(selected)camera.target=floorPeople.get(selected)?.pose || selected;
    }
    if(action==="control"){
      if(camera.target===control)camera=initial();
      else {
        select(null);
        camera={...initial(),target:control,zoom:2.15};
      }
    }
    if(action==="fullscreen"){
      if(document.fullscreenElement===wall) document.exitFullscreen?.().catch(()=>{});
      else {camera=initial(); wall.requestFullscreen?.().catch(()=>{live.textContent="此浏览器不支持网页全屏，请使用浏览器的全屏功能。";});}
    }
    sync();
  }
  fullscreenButton?.addEventListener("click",()=>adjust("fullscreen"));
  tip.querySelector("[data-close-seat]").addEventListener("click",()=>{const last=selected;select(null);buttons.get(last)?.focus();});
  document.addEventListener("keydown",event=>{
    if(event.key==="Escape" && selected){ const last=selected; select(null);buttons.get(last)?.focus(); }
  });
  document.addEventListener("fullscreenchange",sync);
  // 名册页点木牌跳到朝堂那一队：?team=<队名>，镜头拉近到该队。
  const params=new URLSearchParams(location.search);
  const focusTeam=groups.find(group=>group.title===params.get("team"));
  if(focusTeam)camera={zoom:2.1,target:{x:focusTeam.x,z:focusTeam.z}};
  if(params.get("team")===journey.title)camera={zoom:2.1,target:{x:journey.x,z:journey.z-.65}};
  // 演示开关（验收截图用）：?play=delivery 立即演一趟交货；?play=bell 立即亮宫灯。
  const play=params.get("play");
  let playQueued=false;
  let playIndex=0;
  const queueDemoDelivery=()=>{
    const working=seats.filter(isWorking);
    const seat=working[playIndex++%Math.max(1,working.length)];
    if(seat && !delivery && !deliveries.length)deliveries.push({seat,task:seat.job});
  };
  window.addEventListener(window.chituContract.events.office,()=>{
    if(playQueued || play!=="delivery")return;
    playQueued=true;
    queueDemoDelivery();
    setInterval(queueDemoDelivery,45000);
  });
  if(play==="bell")setTimeout(()=>ringBell(),4000);
  document.addEventListener("visibilitychange",()=>requestDraw(true));
  reducedMotion.addEventListener("change",()=>requestDraw(true));
  new ResizeObserver(()=>requestDraw(true)).observe(stage);
  canvas.addEventListener("wheel",event=>{
    event.preventDefault();
    adjust(event.deltaY<0?"in":"out");
  },{passive:false});
  if(!screenMode){
    canvas.tabIndex=0;
    canvas.style.touchAction="none";
    canvas.addEventListener("keydown",event=>{
      const shifts={ArrowLeft:[-3,0],ArrowRight:[3,0],ArrowUp:[0,-1.5],ArrowDown:[0,1.5]};
      const step=shifts[event.key];
      if(!step)return;
      event.preventDefault();
      const target=camera.target || overview;
      camera.target={x:clamp(target.x+step[0],-overview.width/2-sideSpace,overview.width/2+sideSpace),
        z:clamp(target.z+step[1],-overview.depth/2,overview.depth/2+lowerSpace)};
      requestDraw(true);
    });
  }
  canvas.addEventListener("pointerdown",event=>{
    if(event.button!==0)return;
    drag={x:event.clientX,y:event.clientY,target:camera.target || overview,moved:false};
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove",event=>{
    if(!drag)return;
    const dx=event.clientX-drag.x,dy=event.clientY-drag.y;
    drag.moved ||= Math.hypot(dx,dy)>5;
    if(!drag.moved || screenMode)return;
    const base=sceneScale(size.width,size.height);
    camera.target={x:clamp(drag.target.x-dx/(base.x*camera.zoom),-overview.width/2-sideSpace,overview.width/2+sideSpace),
      z:clamp(drag.target.z-dy/(base.z*camera.zoom),-overview.depth/2,overview.depth/2+lowerSpace)};
    requestDraw(true);
  });
  canvas.addEventListener("pointerup",event=>{
    if(drag && !drag.moved){
      const rect=canvas.getBoundingClientRect(),x=event.clientX-rect.left,y=event.clientY-rect.top;
      const hit=[...floorPeople.values(),...hitboxes.map(h=>currentHit(h.seat)),patrolHit].filter(Boolean).filter(p=>Math.abs(x-p.x)<p.width && Math.abs(y-p.y)<p.height)
        .sort((a,b)=>Math.hypot(x-a.x,y-a.y)-Math.hypot(x-b.x,y-b.y))[0];
      if(hit){if(hit.seat!==selected)select(hit.seat,true);(buttons.get(hit.seat) || canvas).focus({preventScroll:true});}
      else if(controlBox && x>=controlBox.left && x<=controlBox.right && y>=controlBox.top && y<=controlBox.bottom) adjust("control");
      else if(selected && (seats.includes(selected) || selected===patrol || floorPeople.has(selected)) && sceneState.current==="none"
        && hallFrame && x>=hallFrame.left && x<=hallFrame.left+hallFrame.width && y>=hallFrame.top && y<=hallFrame.top+hallFrame.height)
        orderSeatWalk(selected,x,y);
    }
    drag=null;
  });
  canvas.addEventListener("pointercancel",()=>{drag=null;});
  // 第 9 条 · 皇帝走位（本地触发，兜底）：老板在本页点人派活成功（panel-dispatch.js 发
  // chitu:dispatch-sent）→ 皇帝下阶走到收件人桌前说话再回座；连派排队依次走。
  // 数据侧触发（补件 4：issue 事件 fromBoss）是正路，在 processEvents 里进同一条 royalQueue。
  function dispatchTarget(detail){
    if(!detail)return null;
    if(detail.label==="宰相")return {point:{x:officerPosts.minister.x,z:-3.47},label:"宰相"};
    if(detail.label==="纪委")return {point:{x:officerPosts.discipline.x,z:-3.47},label:"纪委"};
    const slot=detail.target || detail.seat;
    const mapped=linkage?.mapEventSeat(slot,liveSeatMap);
    if(mapped?.type==="seat"){
      const seat=seats.find(item=>item.name===mapped.name);
      if(seat)return {point:{x:seat.x,z:seat.z+1.32},label:displayName(seat)};
    }
    if(mapped?.type==="actor"){
      const post=mapped.name==="宰相"?officerPosts.minister:officerPosts.discipline;
      return {point:{x:post.x,z:-3.47},label:mapped.name};
    }
    return null;
  }
  window.addEventListener("chitu:dispatch-sent",({detail})=>{
    const target=dispatchTarget(detail);
    if(target)royalQueue.push(target);
  });
  // 第 1 条点选走路：已选中某人时再点地面——屏幕点反投影回地面坐标（与画人用的同一把投影尺，
  // hallFrame 是含镜头变换的底图框）。禁区或家具上拒绝指令并提示。
  function groundFromScreen(px,py){
    return {x:((px-hallFrame.left)/hallFrame.width-.5)*overview.width,
      z:((py-hallFrame.top)/hallFrame.height-.5)*overview.depth};
  }
  function orderSeatWalk(seat,px,py){
    if(isWorking(seat))return;
    const ground=groundFromScreen(px,py);
    const legal=nearestLegalPoint("courier",ground.x,ground.z,{desks:deskZones});
    if(!legal || legal.adjusted){
      noGoMark={x:px,y:py,until:performance.now()+1800};
      requestDraw(true);
      return;
    }
    const target={x:legal.x,z:legal.z};
    if(sceneState.pending)return;
    const royalIndex=royalPeople.indexOf(seat);
    if(royalIndex>=0 && (delivery || royalRun || audience))return;
    const modelId=seat.modelId;
    if(modelId && (deskServiceShow?.id===modelId || modelState?.models?.some(model=>model.modelId===modelId)))return;
    const previous=seatWalks.get(seat);
    if(previous && previous.kind!=="tap")return;
    const from=previous?.pose || (seat===patrol?patrolFrame.lead:floorPeople.get(seat)?.pose
      || (seats.includes(seat)?{x:seat.x,z:seat.z+1.05}:null));
    if(!from)return;
    const route=manualFloorRoute(from,target,royalIndex,seat===patrol);
    if(!route){
      noGoMark={x:px,y:py,until:performance.now()+1800};
      requestDraw(true);
      return;
    }
    if(previous){
      // Retarget from the visible pose and keep a continuous return to the original post.
      const {out,back}=previous.routes;
      let remaining=back.points.slice(1);
      if(previous.phase==="out"){
        const traversed=out.spans.filter(span=>span.start<(previous.distance ?? 0));
        remaining=[...traversed.map(span=>span.from).reverse(),...back.points.slice(out.points.length)];
      }else if(previous.phase==="back"){
        remaining=back.spans.filter(span=>span.start+span.meters>(previous.distance ?? 0)).map(span=>span.to);
      }
      route.back=window.courtWorkerMotion.makeTrack([...route.back.points,...remaining]);
    }
    startSeatWalk(seat,target,{holdMs:20000,route,gait:royalIndex===0?"emperor":royalIndex>0?"attendant":"guard"});
    requestDraw(true);
  }

  function manualFloorRoute(from,target,royalIndex,guard=false){
    const {zoneViolation,ZONE}=window.courtZones;
    const {makeTrack}=window.courtWorkerMotion;
    const step=.035;
    const clear=(track,role)=>track.spans.every(span=>{
      const count=Math.max(1,Math.ceil(span.meters/step));
      for(let i=0;i<=count;i++){
        const x=span.from.x+(span.to.x-span.from.x)*i/count;
        const z=span.from.z+(span.to.z-span.from.z)*i/count;
        if(zoneViolation(role,x,z,{desks:deskZones}))return false;
      }
      return true;
    });
    let prefix=[];
    if(royalIndex>=0 && from.z<ZONE.stairFoot){
      const stairs=scene.paths.dance[royalIndex];
      const foot=stairs.findIndex(point=>point.z>=-3.48);
      // 接回最近的合法台阶路径节点，御座区与龙案之间沿定版绕行线走。
      const exits=stairs.slice(0,foot+1);
      const onStairs=from.z>=ZONE.daisFront;
      const options=exits.flatMap((point,index)=>{
        if(onStairs ? point.z<ZONE.daisFront || Math.abs(point.x-from.x)>.08 : point.z>=ZONE.daisFront)return [];
        const points=[from,...exits.slice(index)];
        const track=makeTrack(points);
        return clear(track,"emperor")?[{points,track}]:[];
      });
      const best=options.sort((a,b)=>a.track.length-b.track.length)[0];
      if(!best)return null;
      prefix=best.points;
    }
    const floor=seatRoute(prefix.at(-1) || from,target,{desks:deskZones,collisionStep:step}).out;
    if(!clear(floor,guard?"guard":"courier"))return null;
    const points=[...prefix.slice(0,-1),...floor.points];
    return {out:makeTrack(points),back:makeTrack(points.slice().reverse())};
  }
  wall.querySelectorAll("[data-scene]").forEach(button=>button.addEventListener("click",()=>requestScene(button.dataset.scene)));
  requestDraw(true);
})();







