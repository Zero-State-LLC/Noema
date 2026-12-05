// Permanent emblems on the rear lintel, independent of market and world state.
export function hallCrest(kind, metal, glass) {
  if (kind !== "archive" && kind !== "civic") return;
  const archive = kind === "archive";
  const gold = 0xe9ac55, iron = 0x24313b, bronze = 0x925532;
  const ivory = 0xffdd95, enamel = archive ? 0x184a59 : 0x71382c;
  const cy = archive ? 5.34 : 4.96;
  const bar = (x,y,w,h,c,z=-6.55,d=0.15,a=0) =>
    metal.push([x,y,z,w,h,d,c,a]);
  const light = (x,y,w,h,a=0) => glass.push([x,y,-6.31,w,h,0.06,ivory,a]);
  for (const sign of [-1,1]) {
    const x = sign*2.12;
    bar(x,2.12,0.23,4.44,iron,-6.69,0.34);
    for (const y of [2.98,3.78,4.16]) bar(x,y,0.38,0.12,gold,-6.69,0.43);
    bar(x,4.55,0.1,0.95,bronze);
    light(x,5,0.17,0.28);
    bar(x,5.19,0.32,0.09,gold);
    bar(x,4.83,0.29,0.07,gold);
  }
  bar(0,4.05,4.68,0.33,iron,-6.64,0.42);
  bar(0,4.19,4.78,0.07,gold,-6.64,0.48);
  bar(0,3.89,4.62,0.055,bronze,-6.64,0.45);
  const radius = archive ? 1.46 : 1.34;
  for (let i=0;i<32;i++) {
    const a=i*Math.PI/16;
    const x=Math.cos(a), y=Math.sin(a);
    bar(radius*x,cy+radius*y,0.12,radius*0.204,gold,-6.56,0.19,a);
    bar((radius-0.13)*x,cy+(radius-0.13)*y,0.16,radius*0.2,enamel,-6.57,0.14,a);
    if (archive && i%2===0) light(x*1.24,cy+y*1.24,i%4===0?0.19:0.08,0.042,a);
  }
  if (archive) {
    for (let i=0;i<4;i++) {
      const a=i*Math.PI/4;
      const len=i%2===0?2.22:1.38;
      bar(0,cy,len,0.105,gold,-6.45,0.11,a);
      light(0,cy,len-0.08,0.045,a);
    }
    light(0,cy,0.35,0.35,Math.PI/4);
  } else {
    bar(0,cy,0.14,1.94,gold);
    light(0,cy+0.77,0.24,0.24,Math.PI/4);
    light(0,cy+0.38,2.32,0.085);
    for (const s of [-1,1]) {
      const x=s*0.83;
      for(const dir of [-1,1]) light(x+dir*0.16,cy+0.01,0.045,0.8,dir*0.42);
      light(x,cy-0.36,0.74,0.09);
      bar(x,cy-0.47,0.51,0.15,gold,-6.36);
    }
    bar(0,cy-0.79,0.76,0.15,gold);
  }
}
