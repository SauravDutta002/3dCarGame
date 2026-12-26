// Every stage is a closed loop: hand-placed control points, everything else grown from the seed.
export const MAPS = {
  dustbone: {
    name: 'Dustbone Canyon', blurb: 'Dead trees, blind dunes, long slides', seed: 11, half: 5.5,
    pts: [[-60,-380],[120,-400],[290,-340],[380,-200],[300,-80],[150,-90],[60,10],[140,120],[310,130],[390,260],[290,390],[90,380],[-20,270],[-130,190],[-270,270],[-400,190],[-390,20],[-250,-60],[-240,-190],[-330,-300],[-220,-400]],
    hills: { amp: 34, scale: 150, ridge: 0.45 }, jumps: [[0.33, 1.5], [0.71, 1.7]],
    surface: { road: 0.92, off: 0.74, offDrag: 0.5 },
  },
  greenmoor: {
    name: 'Greenmoor', blurb: 'Fast open crests. You will leave the ground', seed: 23, half: 6,
    pts: [[0,-400],[180,-390],[350,-300],[410,-120],[330,50],[380,220],[290,380],[110,400],[10,290],[60,150],[-30,40],[-170,90],[-210,240],[-330,330],[-430,200],[-400,20],[-300,-90],[-340,-240],[-200,-350]],
    hills: { amp: 24, scale: 210, ridge: 0 }, jumps: [[0.1, 1.7], [0.27, 1.6], [0.56, 1.4], [0.82, 1.9]],
    surface: { road: 1, off: 0.8, offDrag: 0.42 },
  },
  rainwood: {
    name: 'Rainwood', blurb: 'Wet mud under tall trees', seed: 37, half: 5,
    pts: [[-50,-330],[110,-370],[260,-310],[270,-170],[140,-120],[130,0],[260,50],[370,170],[320,320],[170,350],[80,240],[-40,190],[-90,310],[-230,380],[-360,300],[-350,150],[-220,90],[-190,-40],[-320,-110],[-350,-260],[-210,-350]],
    hills: { amp: 26, scale: 130, ridge: 0.2 }, jumps: [[0.62, 2.1], [0.3, 1.9]],
    surface: { road: 0.84, off: 0.68, offDrag: 0.55 }, water: true,
  },
  pinefall: {
    name: 'Pinefall Ridge', blurb: 'Fenced mountain road above the haze', seed: 53, half: 5.5,
    pts: [[40,-410],[220,-380],[330,-260],[250,-140],[100,-160],[10,-60],[110,40],[290,20],[410,120],[380,290],[230,370],[120,250],[-20,200],[-110,320],[-270,390],[-400,280],[-360,110],[-220,50],[-190,-90],[-310,-190],[-280,-340],[-120,-400]],
    hills: { amp: 44, scale: 190, ridge: 0.3 }, jumps: [[0.45, 2.1], [0.86, 1.9]],
    surface: { road: 0.97, off: 0.76, offDrag: 0.48 }, fences: true,
  },
  whitepass: {
    name: 'White Pass', blurb: 'Packed snow, big crowd, no grip', seed: 71, half: 6.5,
    pts: [[-90,-390],[90,-350],[260,-400],[400,-290],[370,-120],[210,-70],[190,70],[340,150],[380,310],[230,400],[60,330],[20,170],[-110,110],[-220,210],[-200,350],[-350,390],[-430,240],[-370,70],[-260,-30],[-340,-160],[-370,-310],[-230,-380]],
    hills: { amp: 38, scale: 180, ridge: 0.25 }, jumps: [[0.21, 2.1], [0.66, 2.2]],
    surface: { road: 0.7, off: 0.56, offDrag: 0.62 }, fences: true,
  },
  frostlake: {
    name: 'Frostlake', blurb: 'Flat out across a frozen lake', seed: 97, half: 7.5, density: 620, crowd: true,
    pts: [[0,-420],[200,-430],[370,-350],[430,-170],[360,10],[420,200],[330,370],[130,410],[-30,330],[-50,170],[80,50],[110,-110],[-20,-210],[-180,-130],[-200,60],[-230,240],[-370,320],[-450,160],[-420,-60],[-430,-270],[-240,-390]],
    hills: { amp: 26, scale: 210, ridge: 0 }, lake: -1.5, jumps: [[0.12, 1.6], [0.8, 1.8]],
    surface: { road: 0.66, off: 0.55, offDrag: 0.5 },
  },
  northlight: {
    name: 'Northlight', blurb: 'Night stage under the aurora. Headlights on', seed: 113, half: 6.5, density: 1050, crowd: true, night: true,
    pts: [[-120,-410],[80,-430],[240,-350],[230,-200],[100,-130],[160,10],[330,0],[440,110],[400,290],[240,330],[120,220],[-10,310],[-150,420],[-330,400],[-430,260],[-330,130],[-170,120],[-130,-20],[-270,-80],[-430,-140],[-410,-320],[-270,-400]],
    hills: { amp: 40, scale: 190, ridge: 0.25 }, jumps: [[0.05, 1.8], [0.5, 1.9]],
    surface: { road: 0.74, off: 0.58, offDrag: 0.58 }, fences: true,
  },
  stormgap: {
    name: 'Storm Gap', blurb: 'A blizzard in a mountain pass. Trust the signs', seed: 131, half: 6, density: 900,
    pts: [[60,-400],[240,-420],[400,-310],[420,-110],[270,-40],[120,-120],[0,-30],[60,130],[230,130],[390,220],[380,380],[200,420],[40,320],[-110,390],[-290,420],[-420,310],[-340,170],[-180,190],[-140,40],[-300,-30],[-430,-140],[-380,-310],[-200,-260],[-90,-340]],
    hills: { amp: 58, scale: 170, ridge: 0.45 }, jumps: [[0.4, 1.9], [0.75, 2]],
    surface: { road: 0.72, off: 0.54, offDrag: 0.64 }, fences: true,
  },
};
export const MAP_IDS = Object.keys(MAPS);
