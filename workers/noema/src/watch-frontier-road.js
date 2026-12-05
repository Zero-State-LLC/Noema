import { BufferAttribute, BufferGeometry, Color, DoubleSide, Mesh, MeshStandardMaterial } from "three";

// The two authored north arch centres, in deck space after the GLB scale.
// Continue only the advertised lanes. These strips carry no interaction.
export function frontierLane(id, distance) {
  const side = id === "room.transit-ring" ? -1 : id === "room.outer-works" ? 1 : 0;
  if (!side) return null;
  const d = distance;
  const bend = (1 - Math.cos(Math.min(1, d / 16) * Math.PI)) * .5;
  const drift = Math.max(0, d - 16);
  const x = side * (1.42 * 1.31 + bend * (side < 0 ? 12 : 4) + (side < 0 ? .72 : .4)*drift)
    + 1.7 * Math.sin(drift * .27);
  return [x, -.025 - .055*d - .008*d*d - (side < 0 ? .38 : .08)*drift, -4.73 * 1.39 - d];
}

export function dressFrontierRoad(parent, exits) {
  const positions = [], colors = [];
  const color = new Color();
  function quad(a,b,c,d,tint) {
    color.setHex(tint);
    for (const p of [a,b,c,a,c,d]) {
      positions.push(...p);
      colors.push(color.r, color.g, color.b);
    }
  }
  const north = new Set(exits.filter(e => e.direction === "north").map(e => e.to_room_id));
  for (const id of north) {
    const arch = frontierLane(id, 0);
    if (!arch) continue;
    // Enamel and brass set into the approach. Keep both lanes in the road
    // batch and below the resident marker. Local north is negative Z.
    const enamel = id === "room.transit-ring" ? 0x125362 : 0x803a28;
    const gold = 0xe8ae60, ivory = 0xffdf9b;
    function strip(x1,z1,x2,z2,width,tint,y=.043) {
      const k = width / (2*Math.hypot(x2-x1,z2-z1));
      const dx = (z2-z1)*k, dz = (x1-x2)*k;
      const point = (x,z,side) => [arch[0]+x+side*dx,y,z+side*dz];
      quad(point(x1,z1,1),point(x2,z2,1),point(x2,z2,-1),point(x1,z1,-1),tint);
    }
    strip(0,-5.7,0,2.3,1.64,enamel,.028);
    for (const side of [-1,1]) {
      strip(side*.8,-5.7,side*.8,2.3,.085,gold);
      strip(side*.66,-5.7,side*.66,2.3,.035,gold);
      for (const z of [-4.55,-2.9,-1.25]) {
        strip(0,z,side*.35,z+.32,.11,ivory);
      }
      strip(side*.8,2.3,0,2.3,.085,gold);
      strip(0,.02,side*.49,.72,.09,gold);
      strip(side*.49,.72,0,1.42,.09,gold);
    }
    if (id === "room.transit-ring") {
      for (const x of [-.105,.105]) strip(x,.42,x,1.02,.09,ivory);
    } else {
      strip(0,.33,0,1.11,.1,ivory);
      strip(-.29,.72,.29,.72,.1,ivory);
    }
    // Section coordinates run from the ravine wall, over the coping and twin
    // wheel tracks, to the opposite wall. Shared sections seal every bend.
    let previous;
    for (let i = 0; i <= 48; i++) {
      const [x,y,z] = frontierLane(id, i*.75);
      const width = (1.35 - .01*i) * (id === "room.transit-ring" ? 1 + .48*Math.sin(Math.PI*Math.min(i/22,1))**2 : 1);
      const a = .16*Math.sin(i*1.49), b = .12*Math.cos(i*.75);
      const section = [
        [-2.6+a,-10],[-1.65+a,-1.35],[-1.51,-.45],[-1.57,-.33],
        [-1.42,-.23],[-1.42,.12],[-1.25,.12],[-1.25,0],
        [-1.11,0],[-1.04,0],[-.65,0],[-.5,0],[.5,0],[.65,0],
        [1.04,0],[1.11,0],[1.25,0],[1.25,.12],[1.42,.12],[1.42,-.23],
        [1.57,-.33],[1.51,-.45],[1.65+b,-1.35],[2.6+b,-10],
      ].map(([u,v]) => [x+width*u/1.42, y+v, z]);
      // Uneven rock spurs weather away on either side of the road.
      const shoulders = [];
      for (const side of [-1, 1]) {
        const shelf = side < 0;
        // The two shoulders share a narrow median until the lanes diverge.
        const inner = shelf === (id === "room.outer-works");
        const spread = inner ? Math.min(1, .09 + i*i*.009) : 1;
        const h = i <= 3 ? -.4 : (shelf ? .3 : -.9) + .39*Math.cos(i*.93) + .53*Math.sin(i*.37);
        const crag = .8*Math.sin(i*.42+side) + .6*Math.sin(i*1.76);
        const reach = width + 1.1 + .52*Math.sin(i*.61+side);
        const ridge = [[width,-.18],[reach,h-.23],[reach+.1,h],
          [reach+1.5+b,h-.12],[reach+1.82+a,h-1.25],[reach+2.4,h-1.35],
          [reach+3+a,h-2.5],[reach+4.5+crag,h-2.2+crag],
          [reach+6+b,h-2+crag],[reach+7+crag,-9]].map(([u,v])=>
          [x+side*(width+(u-width)*spread), y+v - Math.max(0,u-width)*.14, z]);
        const index = shoulders.length;
        if (previous) {
          const tones=[0x533b43,0x855448,0x68596b,0x353247,0x765046,0x292638,0x564762,0x76584d,0x29243d];
          for (let k=0; k<tones.length; k++)
            quad(previous.shoulders[index][k],ridge[k],ridge[k+1],previous.shoulders[index][k+1],tones[k]);
        }
        shoulders.push(ridge);
      }
      if (previous) {
        const basalt = i%3 ? 0x594756 : 0x4a4251;
        const road = i%4 ? 0x997c69 : 0x84685a;
        const curb = i%3 ? 0x866049 : 0xffca72;
        const tints = [basalt,0x956044,0x452e30,0xb68955,0x54423d,curb,0x614337,
          road,0xffce74,road,0x634c46,road,0x634c46,road,0xffce74,road,
          0x614337,curb,0x54423d,0xb68955,0x452e30,0x956044,basalt];
        for (let k=0; k<tints.length; k++)
          quad(previous.section[k],previous.section[k+1],section[k+1],section[k],tints[k]);
      }
      previous = { section, shoulders };
    }
  }
  if (!positions.length) return;
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(positions),3));
  geometry.setAttribute("color", new BufferAttribute(new Float32Array(colors),3));
  geometry.computeVertexNormals();
  const roads = new Mesh(geometry, new MeshStandardMaterial({
    vertexColors:true, roughness:.88, side:DoubleSide,
  }));
  roads.raycast = () => {};
  parent.add(roads);
}
