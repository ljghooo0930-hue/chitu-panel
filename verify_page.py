from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from pathlib import Path
import re
from playwright.sync_api import sync_playwright
class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=Path(__file__).resolve().parent))
Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_port}'
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=r'C:/Program Files/Google/Chrome/Application/chrome.exe',headless=True)
 page=browser.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce')
 errors=[]
 page.on('pageerror',lambda e:errors.append(str(e)))
 page.add_init_script("""window.paints={};
 for(const key of ["drawImage","fillText","strokeRect","createLinearGradient","createRadialGradient"]){
   const original=CanvasRenderingContext2D.prototype[key];
   CanvasRenderingContext2D.prototype[key]=function(first,...args){
     if(this.canvas.matches(".office-routes")){
       const value=typeof first==="object"?first.getAttribute?.("src") || "": first;
       const id=this.canvas.nextElementSibling?.matches("canvas") ? "scene":"labels";
       const row=id+" "+key+" "+value;
       paints[row]=(paints[row]||0)+1;
     }
     return original.call(this,first,...args);
   }
 }""")
 checks=[('06:00','dawn',.58),('06:10','dawn',.745),('06:20','dawn',.91),('07:10','day',.985),('13:00','day',1.06),('17:05','dusk',.9975),('19:01','night',.7985),('00:00','night',.58)]
 for path in ('court.html','screen.html'):
  for clock,phase,brightness in checks:
   page.goto(f'{base}/{path}?clock={clock}')
   page.wait_for_function('phase=>document.querySelector(".office-wall").dataset.courtLight===phase',arg=phase,timeout=6000)
   page.wait_for_function('Object.keys(paints).some(x=>x.includes("court-chief-idle"))')
   layers=page.locator('.office-routes')
   assert layers.count()==2
   assert abs(float(re.search(r'brightness\(([^)]+)',layers.first.evaluate('el=>getComputedStyle(el).filter'))[1])-brightness)<.002
   assert layers.last.evaluate('el=>getComputedStyle(el).filter')=='none'
   assert page.evaluate('Object.keys(paints).some(x=>x.startsWith("labels fillText ")&&x.includes("中书省"))')
   if phase=='day': assert page.evaluate('Object.keys(paints).some(x=>x.startsWith("scene createLinearGradient"))')
  chief=page.get_by_role('button',name='幕僚长',exact=True)
  box=chief.bounding_box()
  page.mouse.click(box['x']+box['width']/2,box['y']+box['height']/2)
  assert page.locator('[data-seat-name]').inner_text()=='幕僚长 · 主对话'
  assert page.locator('[data-seat-job]').is_hidden()
  page.get_by_role('button',name='关闭工位任务').click()
  for state,tone,expected in [('ok','idle','court-rest.webp'),('ok','run','-active.webp'),('offline','idle','court-rest.webp')]:
   page.evaluate("""([state,tone])=>{paints={};
    dispatchEvent(new CustomEvent('chitu:office',{detail:{slots:[{seat:'主会话',tone,order:'fixture',status:tone}],source:{state}}}));
   }""",[state,tone])
   page.wait_for_function('suffix=>Object.keys(paints).some(x=>x.includes(suffix))',arg=expected)
   if state=='offline':
    page.wait_for_function('Object.keys(paints).some(x=>x==="scene fillText ?")')
    button=page.get_by_role('button',name=page.evaluate("window.chituContract.courtName('\u4e3b\u4f1a\u8bdd')"),exact=True)
    button.first.focus()
    page.keyboard.press('Enter')
    assert '数据读不到' in page.locator('[data-seat-status]').inner_text()
  page.evaluate("""()=>{paints={};dispatchEvent(new CustomEvent('chitu:office',{detail:{slots:[{seat:'主会话',tone:'idle'}],source:{state:'ok'}}}));window.setCourtUnreadSeats(['主会话']);}""")
  page.wait_for_function('Object.keys(paints).some(x=>x.startsWith("scene strokeRect"))')
  print(path,'8 clock checks, unfiltered labels, chief pointer, workstation state fixtures')
 page.emulate_media(reduced_motion='no-preference')
 page.goto(f'{base}/court.html?clock=13:00')
 page.wait_for_function('typeof window.setCourtUnreadSeats==="function"')
 page.wait_for_function('Object.keys(paints).some(x=>x.includes("court-chief-idle"))')
 page.evaluate("""()=>{
  paints={};
  const send=(slots,receipts)=>dispatchEvent(new CustomEvent('chitu:office',{
    detail:{slots,receipts,source:{state:'ok'}}
  }));
  send([{seat:'主会话',tone:'run',order:'local-fixture'}],[]);
  send([{seat:'主会话',tone:'idle'}],[{task:'local-fixture',receipt:'local-only'}]);
 }""")
 page.wait_for_function('document.querySelector(".office-wall").dataset.courtDelivery',timeout=12000)
 page.wait_for_function('Object.keys(paints).some(x=>x.includes("court-empty-desk.webp"))',timeout=12000)
 print('court.html delivery displays empty desk while courier is away')
 assert not errors,errors
 browser.close()
server.shutdown()
