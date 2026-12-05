// Static set dressing outside the south rail. These loads are scenery, never
// inventory, delivery events, or additional exits.
export function freightPorch(kind) {
  const storage = kind === "storage";
  if (!storage && kind !== "transit") return [];
  const parts = [];
  const oak = 0x9a5832, band = 0xe4aa58, iron = 0x39404a, enamel = 0x206064;
  const center = storage ? 4.98 : 4.9;
  const span = storage ? 3.7 : 3.1;
  const add = (x,y,z,w,h,d,c) => parts.push([center+x,y,7.62+z,w,h,d,c]);
  add(0,-0.19,0,span,0.32,1.68,iron);
  for (let i=-3;i<=3;i++) add(0,-0.025,i*0.22,span,0.05,0.203,oak);
  add(0,-0.13,0.854,span,0.065,0.05,band);
  for (const x of [0.25-span/2,span/2-0.25]) {
    add(x,-0.56,-0.29,0.22,0.53,1.18,iron);
    add(x,-0.91,-0.52,0.28,0.22,0.88,band);
  }
  function load(x,y,w,h,d,color) {
    add(x,y+h/2,0,w,h,d,color);
    for (const sign of [-1,1]) {
      add(x+sign*w*0.34,y+h/2,0,0.065,h+0.025,d+0.035,storage?iron:band);
      add(x,y+h/2+sign*(h/2-0.055),0,w+0.035,0.085,d+0.03,storage?oak:iron);
    }
    if (storage) {
      for (const z of [-1,1]) add(x,y+h*0.6,z*(d/2+0.023),0.23,0.17,0.018,0xf4d499);
    } else {
      add(x,y+h+0.05,0,0.26,0.08,0.09,oak);
      add(x,y+h*0.63,d/2+0.03,0.12,0.14,0.045,band);
    }
  }
  if (storage) {
    load(-0.82,0,1.54,0.81,1.13,0xbd8148);
    load(0.82,0,1.49,0.81,1.13,enamel);
    load(-0.62,0.83,1.26,0.68,0.94,0x935330);
    for (const x of [-1.69,1.69]) {
      add(x,1.12,0.65,0.14,2.26,0.14,iron);
      add(x,2.12,0.65,0.27,0.14,0.27,band);
    }
    add(0,2.3,0.65,3.65,0.19,0.21,iron);
    add(0,2.36,0.65,3.69,0.055,0.24,band);
    add(0.75,2.14,0.65,0.4,0.24,0.32,oak);
    for (const x of [0.62,0.88]) add(x,1.61,0.65,0.034,0.84,0.034,band);
    add(0.75,1.17,0.65,0.37,0.12,0.16,iron);
  } else {
    load(-0.91,0,0.91,0.57,0.76,0x873d2a);
    load(0.13,0,1,0.69,0.82,enamel);
    load(1.04,0,0.68,0.85,0.68,0xad6534);
    for (const x of [-1.44,1.44]) add(x,0.45,0.67,0.078,0.9,0.078,iron);
    add(0,0.88,0.67,2.98,0.07,0.07,band);
  }
  return parts;
}
