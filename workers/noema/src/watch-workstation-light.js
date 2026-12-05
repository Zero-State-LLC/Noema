// World-space pools align with the scaled workstations. Each tuple gives
// x/y/z and intensity. The first pool adds to the room's live pressure cue.
const pools = {
  // Turbine housings and the control dial.
  generator: [[0,2.7,-3.1,10],[-4.7,3.2,-0.8,13],[4.8,3,-0.8,10],1.55],
  // Paired relay consoles and the field encoder.
  relay: [[4.8,2.6,-1.2,6],[-3.4,2.7,2.2,11],[-4.9,2.6,-1.6,6],1.44],
  // Coach boarding step and both ticket bays.
  transit: [[4.5,2.6,-1.9,7],[-4,3,3.6,13],[-4.5,2.6,-1.9,7],1.75],
  // Canvas stalls and merchant counters.
  civic: [[3.3,3.2,-2,8],[-3.5,3.2,-2,12],[0,3.7,3.1,5],1.82],
  // Suspended hoists and dispatch desk.
  storage: [[0,3.3,5.3,8],[-3,3.5,-1,12],[3,3.5,-1,9],1.68],
  // Map table and survey instrument at the exposed rim.
  outer: [[4.4,2.6,4,8],[-4.8,2.6,3.7,11],[0,3.8,-3.5,5],2.47],
  // Boundary booth and gatehouse.
  frontier: [[5,3.1,-2.5,8],[-4.8,3.4,-3,13],[0,3.4,3.2,5],1.96],
};

export function workstationLight(kind) {
  if (!Object.hasOwn(pools,kind)) return null;
  const [task, bounce, fill, sun] = pools[kind];
  return {task, bounce, fill, sun};
}
