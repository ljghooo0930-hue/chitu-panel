
from pathlib import Path
from PIL import Image
import json,sys,statistics,hashlib
base=Path(sys.argv[1]);assets=base/"public/assets"
def mask(im): return im.getchannel("A").point(lambda a:255 if a>=96 else 0)
def crop(asset,frames):
 im=Image.open(assets/(asset+".webp")).convert("RGBA")
 width=im.width//frames
 return [im.crop((width*i,0,width*(i+1),im.height)) for i in range(frames)]
def shoe_parts(im):
 a=mask(im); _,top,_,bottom=a.getbbox()
 occupied=[]
 for x in range(a.width):
  if a.crop((x,bottom-9,x+1,bottom)).getbbox():occupied.append(x)
 runs=[]
 for x in occupied:
  if not runs or x>runs[-1][-1]+1:runs.append([x])
  else:runs[-1].append(x)
 return top,bottom,[(r[0]+r[-1])/2 for r in runs if len(r)>=4]
walking={}
for role,stature,asset in [("emperor",1.75,"court-royal-side"),("guard",1.75,"court-guard-walk"),("attendant",1.68,"court-attendant-walk-left")]:
 measurement=[shoe_parts(frame) for frame in crop(asset,4)]
 contact=[(max(feet)-min(feet))*stature/(bottom-top) for idx,(top,bottom,feet) in enumerate(measurement) if idx in [0,2] and len(feet)>1]
 assert contact,role
 walking[role]={"asset":asset,"heightM":stature,"frameFeet":[feet for _,_,feet in measurement],
  "visibleHeights":[bottom-top for top,bottom,_ in measurement],"contactMeters":contact,
  "cycleMeters":round(statistics.median(contact)*2,4)}
checked={}
frames_by_name={
 "court-royal-back":4,"court-royal-stairs":4,"court-royal-side":4,"court-turns":3,
 "court-attendant-red-stairs":4,"court-attendant-white-stairs":4,
 "court-attendant-red-dance":4,"court-attendant-white-dance":4,
 "court-handoff-side":4,"court-handoff-back":4,"court-handoff-front":4,
 "court-guard-walk":4,"court-guard-front":4,"court-guard-back":4,"court-guard-idle":3,
 "court-emperor-walk":4,"court-attendant-walk-left":4,"court-attendant-walk-right":4,
 "court-women-poses":4,"court-emperor-poses":4,"court-officer-poses":2,"court-dance-steps":4,"court-troupe-poses":4
}
for name,count in frames_by_name.items():
 fs=[]
 for cell in crop(name,count):
  a=mask(cell);box=a.getbbox()
  if not box: raise ValueError((name,"empty"))
  cut=cell.crop(box)
  height=368
  cut=cut.resize((round(cut.width*height/cut.height),height),Image.Resampling.LANCZOS)
  am=mask(cut)
  feet=am.crop((0,height-12,cut.width,height)).getbbox()
  foot=(feet[0]+feet[2])/2
  fs.append((cut,foot))
 width=round(max(max(foot,f.width-foot) for f,foot in fs)*2)+16
 out=Image.new("RGBA",(width*count,376))
 for idx,(frame,foot) in enumerate(fs):
  out.alpha_composite(frame,(round(idx*width+width/2-foot),4))
 target=assets/(name+"-calibrated.webp")
 out.save(target,quality=92,method=4)
 done=[]
 for cell in crop(name+"-calibrated",count):
  a=mask(cell); _,top,_,bottom=a.getbbox()
  sole=a.crop((0,bottom-12,width,bottom)).getbbox()
  done.append({"height":bottom-top,"bottomGap":cell.height-bottom,"footX":round((sole[0]+sole[2])/2,1)})
 assert max(f["height"] for f in done)/min(f["height"] for f in done)<=1.03
 assert max(f["bottomGap"] for f in done)-min(f["bottomGap"] for f in done)<=2
 assert (max(f["footX"] for f in done)-min(f["footX"] for f in done))/width<=.05,(name,done)
 checked[name]={"file":target.name,"cells":count,"cellWidth":width,"poses":done,"sha256":hashlib.sha256(target.read_bytes()).hexdigest()}
# 单帧校准（2026-12-04 纪委补）：新 court-* 动作帧是单张帧图、不是多格图集，
# 登记不进 frames_by_name（那张表只管多格图集的切格），改走本表逐帧校准。
# 口径（老板定版）：
# - stand：直立帧，归一到该人物直立高（成年人物 368px；模特队按各人自然身高差，
#   红旗袍 360px——不许把十人拉成同一身高；新模特的首批直立帧定下各自身高后登记进本表）。
# - sweeper：清道夫 5 帧例外，归一到 230px（定版区间 221–239px 中值）。
# - pose：动作帧（跪、爬、鞠躬、叩首、坐姿、跑动中、伸懒腰等）只验不缩——
#   帧高本身就是动作（跪约 258、爬 171、叩首 145），硬拉到 368 等于把跪着的人
#   拉成站着一样高，违反“坐/跪/站切换不许尺寸跳变”的定版标准；只验脚底贴地
#   （bottomGap=4）、脚位在、帧高在合理带内，数值记档，尺寸对错由同框对比图人眼验。
FRAMES_SINGLE={
 # (kind, target_px)；pose 的 target 为 None
 "court-chief-idle":("stand",368),"court-chief-inhale":("stand",368),"court-chief-turn-page":("stand",368),
 "court-runner-handoff":("stand",368),
 "court-salute-bow-ready":("stand",368),
 "court-rest-neck-ready":("stand",368),"court-rest-neck-recover":("stand",368),
 "court-rest-tea":("stand",368),"court-rest-tea-ready":("stand",368),"court-rest-tea-recover":("stand",368),
 "court-rest-wrists":("stand",368),"court-rest-wrists-ready":("stand",368),"court-rest-wrists-recover":("stand",368),
 "court-rest-yawn":("stand",368),"court-rest-yawn-ready":("stand",368),"court-rest-yawn-recover":("stand",368),
 "court-rest-neck":("stand",368),
 "court-rest-back-tap":("stand",368),"court-rest-back-tap-ready":("stand",368),"court-rest-back-tap-recover":("stand",368),
 "court-rest-stretch-ready":("stand",368),"court-rest-stretch-recover":("stand",368),
 "court-model-qipao-leave-line":("stand",360),"court-model-qipao-approach":("stand",360),"court-model-qipao-return":("stand",360),
 "court-sweeper-idle":("sweeper",230),"court-sweeper-walk":("sweeper",230),"court-sweeper-extract":("sweeper",230),"court-sweeper-bag":("sweeper",230),"court-sweeper-return":("sweeper",230),
 "court-hairui-read":("pose",None),"court-hairui-mark":("pose",None),"court-hairui-return-dossier":("pose",None),
 "court-runner-run-a":("pose",None),"court-runner-run-b":("pose",None),"court-runner-return":("pose",None),
 "court-salute-bow":("pose",None),"court-salute-bow-rise":("pose",None),
 "court-salute-kowtow-lower":("pose",None),"court-salute-kowtow":("pose",None),"court-salute-kowtow-rise":("pose",None),
 "court-model-qipao-kneel":("pose",None),"court-model-qipao-crawl":("pose",None),"court-model-qipao-rise":("pose",None),
 "court-worker-base":("pose",None),"court-worker-startle":("pose",None),
 "court-rest-stretch":("pose",None),
}
def measure_single(im):
 a=mask(im);box=a.getbbox()
 if not box: raise ValueError("empty frame")
 cut=im.crop(box)
 am=mask(cut);sole=am.crop((0,cut.height-12,cut.width,cut.height)).getbbox()
 if not sole: raise ValueError("no foot")
 return cut,(sole[0]+sole[2])/2
frames_checked={}
for name,(kind,target) in FRAMES_SINGLE.items():
 im=Image.open(assets/(name+".webp")).convert("RGBA")
 cut,foot=measure_single(im)
 vis_h=cut.height
 if kind in ("stand","sweeper"):
  cut=cut.resize((round(cut.width*target/cut.height),target),Image.Resampling.LANCZOS)
  height=target
  _,foot=measure_single(cut)
 else:
  assert 100<=vis_h<=390,(name,vis_h)
  height=vis_h
 width=round(max(foot,cut.width-foot)*2)+16
 out=Image.new("RGBA",(width,height+8))
 out.alpha_composite(cut,(round(width/2-foot),4))
 target_file=assets/(name+"-calibrated.webp")
 out.save(target_file,quality=92,method=4)
 done_im=Image.open(target_file).convert("RGBA")
 dcut,dfoot=measure_single(done_im)
 assert abs(dcut.height-height)<=1,(name,dcut.height,height)
 gap=done_im.height-(4+dcut.height)
 assert 3<=gap<=5,(name,gap)
 foot_x=round(width/2-foot)+dfoot
 assert abs(foot_x-width/2)<=2,(name,foot_x,width)
 frames_checked[name]={"file":target_file.name,"kind":kind,"target":target,
  "poses":[{"height":dcut.height,"bottomGap":gap,"footX":round(foot_x,1)}],
  "sha256":hashlib.sha256(target_file.read_bytes()).hexdigest()}
(base/"court-sprite-measurements.json").write_text(json.dumps({"walking":walking,"atlases":checked,"frames":frames_checked},ensure_ascii=False,indent=2)+"\n",encoding="utf8")
print({role:entry["cycleMeters"] for role,entry in walking.items()})
print("frames",len(frames_checked),{n:(f["kind"],f["poses"][0]["height"]) for n,f in frames_checked.items() if f["kind"]!="stand"}|{"stand368":sum(1 for f in frames_checked.values() if f["kind"]=="stand" and f["target"]==368),"stand360":sum(1 for f in frames_checked.values() if f["kind"]=="stand" and f["target"]==360)})

