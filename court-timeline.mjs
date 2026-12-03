export const courtTimeline=Object.freeze({
  cycle:300,
  inspection:60,
  scene:99,
  speed:{emperor:1,attendant:.95},
  procession:{enter:7,performance:19,exit:8}
});

export function courtClock(seconds) {
  const {cycle,inspection,scene}=courtTimeline;
  const elapsedInCycle=Math.max(0,seconds)%cycle;
  const hasInspection=seconds>=cycle;
  if(hasInspection && elapsedInCycle<inspection) return {beat:elapsedInCycle,inspection:true};
  const offset=hasInspection?inspection:0;
  const elapsed=elapsedInCycle-offset;
  return {beat:elapsed<Math.floor((cycle-offset)/scene)*scene?elapsed%scene:0,inspection:false};
}

