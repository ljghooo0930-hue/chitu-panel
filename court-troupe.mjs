
import {courtTimeline} from "./court-timeline.mjs";
const {cycle:interval,procession:{enter,performance,exit}}=courtTimeline;
const turnBack=enter+performance,end=turnBack+exit;
export const performanceZones=Object.freeze([
  {id:"upper-left",name:"左上",center:{x:-11.65,z:-3.52},entrance:{x:-14.5,z:-3.54}},
  {id:"upper-right",name:"右上",center:{x:11.65,z:-3.52},entrance:{x:14.5,z:-3.54}},
  {id:"lower-left",name:"左下",center:{x:-14.54,z:5.31},entrance:{x:-15.1,z:5.28}},
  {id:"lower-right",name:"右下",center:{x:10.75,z:7.42},entrance:{x:13.8,z:7.75}},
  {id:"axis",name:"中轴",center:{x:0,z:6.61},entrance:{x:0,z:7.65}}
]);
const makeRng=(seed)=>{
  let state=(seed|0)||1;
  return limit=>{
    state^=state<<13;
    state^=state>>>17;
    state^=state<<5;
    return (state>>>0)%limit;
  };
};
const clamp=(x)=>Math.max(0,Math.min(1,x));
const ramp=(t)=>{const x=clamp(t);return x*x*(3-2*x);};
const blend=(a,b,t)=>a+(b-a)*t;
export function createPerformanceSchedule(seed){
  const numbers=makeRng(seed);
  const order=[];
  function zoneFor(performance){
    while(order.length<=performance){
      const next=performanceZones.slice();
      for(let i=next.length-1;i>0;i--){
        const j=numbers(i+1);
        [next[i],next[j]]=[next[j],next[i]];
      }
      if(order.length && next[0]===order.at(-1))[next[0],next[1]]=[next[1],next[0]];
      order.push(...next);
    }
    return order[performance];
  }
  return {
    at(elapsed){
      const event=Math.floor(elapsed/interval);
      const beat=elapsed-event*interval;
      if(!event || beat>=end)return null;
      const zone=zoneFor(event-1);
      const phase=beat<enter?"入场":beat<turnBack?"表演":"退场";
      const motion=phase!=="表演";
      const progress=phase==="入场"?ramp(beat/enter):phase==="退场"?1-ramp((beat-turnBack)/exit):1;
      const dancers=[-1,0,1].map((wing,i)=>{
        const ax=blend(zone.entrance.x,zone.center.x,progress);
        const az=blend(zone.entrance.z,zone.center.z,progress);
        const pulse=phase==="表演"?Math.sin((beat-enter)*2.3+i*.7):0;
        const distance=Math.hypot(zone.center.x-zone.entrance.x,(zone.center.z-zone.entrance.z)*1.5);
        const walked=(phase==="退场" ? 1-progress : progress)*distance;
        return {x:ax+wing*.98+pulse*.09,z:az+Math.abs(wing)*.20,facing:motion?
          (Math.sign((zone.center.x-zone.entrance.x)*(phase==="退场"?-1:1))||1):1,
          frame:motion?Math.floor(walked/.48)%2:(1+Math.floor((beat-enter)*1.7+i*.34)%3),scale:1};
      });
      const opacity=phase==="入场"?clamp(beat/1.5):phase==="退场"?clamp((end-beat)/1.5):1;
      return {zone,phase,dancers,opacity};
    }
  };
}
