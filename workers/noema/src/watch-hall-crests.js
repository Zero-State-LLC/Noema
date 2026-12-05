// Permanent emblems on the rear lintel, independent of market and world state.
export function hallCrest(kind, metal, glass) {
  if (kind === "storage") return freightGantry(metal, glass);
  if (kind === "relay") return relayAerial(metal, glass);
  if (kind === "vault") return vaultLintel(metal, glass);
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

// A fixed stepped lintel echoes the teeth of the Vault wheel. The lamps
// are architectural lighting and never indicate whether the door is open.
function vaultLintel(metal, glass) {
  const brass = 0xe2a251, iron = 0x243542;
  const beam = (x,y,w,h,color,z=-6.48) => metal.push([x,y,z,w,h,0.15,color]);
  for (const side of [-1,1]) {
    const x = side*2.71;
    beam(x,2.28,.32,4.56,iron,-5.32);
    metal.push([x,4.56,-5.9,.52,.2,1.34,brass]);
    for (const y of [.3,1.87,3.18,4.56]) beam(x,y,.54,.13,brass,-5.21);
    for (const dx of [-.19,.19]) beam(x+dx,2.52,.055,1.2,brass,-5.15);
    for (let i=0;i<3;i++) glass.push([x,2.13+i*.39,-5.18,.29,.32,.06,0xffcb79]);
  }
  beam(0,4.74,6.06,.33,iron);
  beam(0,4.6,6.13,.085,brass,-6.39);
  beam(0,4.93,6.26,.105,brass,-6.39);
  for (let i=-4;i<=4;i++) {
    const h = 1.26-Math.abs(i)*.21;
    beam(i*.36,4.94+h/2,.33,h,iron);
    beam(i*.36,4.94+h,.35,.09,brass,-6.4);
    glass.push([i*.36,4.96+h/2,-6.36,.12,h-.18,.06,0xffdb92]);
  }
}

// Fixed aerial behind the dish. The ceramic insulators are decorative,
// independent of the connection state of the spectator or the relay.
function relayAerial(metal, glass) {
  const brass = 0xdda250, steel = 0x395560;
  const bar = (x,y,w,h,color,angle=0) => metal.push([x,y,-6.59,w,h,.16,color,angle]);
  bar(0,3.62,3.98,.28,steel);
  bar(0,3.8,4.08,.09,brass);
  for (const side of [-1,1]) {
    bar(side*1.86,2.34,.21,2.68,steel);
    bar(side*.49,5.52,.14,3.6,brass,side*.15);
    for (let i=0;i<4;i++) {
      const half = .76-i*.13;
      bar(0,4.24+i*.78,Math.hypot(2*half,.78),.085,steel,side*Math.atan2(.78,2*half));
    }
  }
  for (let tier=0;tier<3;tier++) {
    const y=5.47+tier*.86, span=1.86-tier*.46;
    bar(0,y,2*span,.12,brass);
    for (const side of [-1,1]) {
      const x=side*(span-.13);
      bar(x,y+.13,.09,.44,steel);
      for (const h of [.13,.27]) glass.push([x,y+h,-6.46,.21,.085,.1,0xaff5fa]);
    }
  }
  bar(0,7.55,.12,.84,brass);
  glass.push([0,8,-6.59,.23,.28,.2,0xffd28d]);
}

// A fixed freight truss spans the north aisle between the two sheds.
function freightGantry(metal, glass) {
  const iron = 0x25474a, brass = 0xe3a352;
  const beam = (x,y,w,h,color,angle=0,z=-6.55) =>
    metal.push([x,y,z,w,h,.19,color,angle]);
  for (const side of [-1,1]) {
    const x = side*2.22;
    beam(x,2.65,.27,5.3,iron);
    for (const y of [.2,3.69,4.31,5.21]) beam(x,y,.46,.14,brass,0,-6.45);
    const lamp = side*1.61;
    beam(lamp,4.06,.06,.5,iron);
    beam(lamp,3.9,.48,.12,brass);
    glass.push([lamp,3.71,-6.49,.29,.29,.16,0xffdc95]);
    beam(lamp,3.53,.36,.07,iron);
  }
  for (const y of [4.33,5.23]) {
    beam(0,y,5.05,.2,iron);
    beam(0,y,5.12,.055,brass,0,-6.41);
  }
  for (let i=0;i<8;i++) {
    beam((i-3.5)*.555,4.78,1.05,.105,brass,(i%2 ? 1 : -1)*Math.atan2(.9,.555));
  }
  beam(0,4.78,1.26,1.26,brass,Math.PI/4,-6.42);
  beam(0,4.78,1.08,1.08,iron,Math.PI/4,-6.32);
  for (const x of [-.23,0,.23]) {
    glass.push([x,4.78,-6.235,.115,x ? .47 : .8,.04,0xffdc95]);
  }
}
