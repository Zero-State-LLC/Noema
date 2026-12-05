// A second structural bay beyond the playable floor, seen at resident height.
// The full-width openings preserve sightlines through the existing portals.
export function workshopArcade() {
  const iron = [], lamps = [];
  const dark = 0x28333c, brass = 0xbe8046, copper = 0x78432c;
  iron.push([0,-1.84,0,20,4,0.72,0x273343],[0,0.27,0,20,0.15,0.83,copper]);
  for (const y of [0, 4.8]) {
    iron.push([0,y,0,20,0.38,0.52,dark], [0,y+0.18,0,20,0.06,0.58,brass]);
  }
  for (let i=-2; i<=2; i++) {
    const x=i*4;
    for (let j=0;j<12;j++) {
      const a=(j+0.5)*Math.PI/12;
      iron.push([x+1.84*Math.cos(a),2.74+1.84*Math.sin(a),0,0.23,0.5,0.38,copper,a]);
    }
    iron.push([x,4.52,0,0.31,0.46,0.46,brass],[x,4.03,0,0.045,0.66,0.045,dark],
      [x,3.69,0,0.58,0.09,0.52,brass],[x,3.33,0,0.33,0.06,0.32,copper]);
    iron.push([x,3.78,0,0.4,0.1,0.36,copper],[x,3.88,0,0.19,0.13,0.19,brass]);
    for (const sign of [-1,1]) {
      iron.push([x+sign*0.16,3.51,0,0.032,0.32,0.32,dark]);
      iron.push([x+sign*1.52,0.84,0,0.09,1.15,0.1,brass]);
    }
    iron.push([x,1.39,0,4,0.085,0.13,copper]);
    lamps.push([x,3.51,0,0.25,0.33,0.25,0xffc473]);
  }
  for (let x=-10;x<=10;x+=4) {
    iron.push([x,-1.62,0,0.76,4.4,1.04,dark],[x,0.64,0,0.53,0.52,0.66,copper]);
    iron.push([x,2.35,0,0.33,5,0.44,dark],[x,2.33,0,0.13,4.7,0.48,copper]);
    for (const y of [0.36,2.68,2.85,4.57]) iron.push([x,y,0,0.49,0.12,0.6,brass]);
  }
  return {iron, lamps};
}
