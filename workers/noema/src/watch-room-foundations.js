// Non-interactive service galleries below the public floor. Keep every sill
// and light below the deck on all four sides, including the reverse orbit.
export function serviceGalleries(kind) {
  const stone = [], lamps = [];
  const buried = kind === "vault" || kind === "archive";
  const industrial = ["storage","generator","foundry","outer"].includes(kind);
  const frame = buried ? 0x37495a : industrial ? 0x704036 : 0x666056;
  const edge = industrial ? 0xb56739 : 0xb89359;
  const light = ["vault","relay","transit"].includes(kind) ? 0x87dbea : 0xffba5a;
  for (const sign of [-1,1]) for (const alongX of [true,false]) {
    const wall = alongX ? 7.16 : 8.16;
    const part = (x,y,z,w,h,d,color,group=stone) => {
      const depth = (wall+z)*sign;
      group.push(alongX ? [x,y,depth,w,h,d,color] : [depth,y,x,d,h,w,color]);
    };
    const count = alongX ? 8 : 7;
    const width = 2*count;
    part(0,-0.41,0,width,0.18,0.28,frame);
    part(0,-0.54,0.12,width,0.055,0.13,edge);
    for (let i=0;i<count;i++) {
      const x=2*i-count+1;
      const pier = x-0.92;
      const h=buried ? 2.55 : 1.65 + (i%3)*0.25;
      part(pier,-0.55-h/2,0.1,0.25,h,0.42,frame);
      part(pier,-0.68,0.13,0.44,0.24,0.50,edge);
      part(pier,-0.91,0.14,0.34,0.18,0.44,frame);
      part(x,-1.17,0.02,1.58,1.12,0.16,0x101b26);
      part(x,-1.71,0.11,1.65,0.12,0.23,frame);
      if (industrial && i%3 === 1) {
        for (let j=0;j<4;j++) part(x,-0.82-j*0.20,0.14,1.32,0.10,0.16,edge);
      } else {
        for (let j=-2;j<=2;j++) {
          const height = 0.8-0.09*j*j;
          part(x+0.225*j,-1.48+height/2,0.12,0.158,height,0.06,light,lamps);
        }
        part(x,-1.21,0.17,1.27,0.06,0.075,frame);
      }
    }
  }
  return { stone, lamps };
}

// The shaft is a cutaway. Sink its near wall as the camera orbits while
// keeping individual columns fixed in plan and the far rock face continuous.
export function rimHeight(x, z, dx, dz, height) {
  const distance = Math.hypot(dx,dz);
  if (distance < 0.0001) return -1;
  const t = Math.max(0,Math.min(1,(-(x*dx+z*dz)/distance - 3)/7));
  return -1 + (height+1)*t*t*(3-2*t);
}
