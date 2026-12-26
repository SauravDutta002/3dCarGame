// top m/s, accel m/s², grip multiplier, turn = steering response, tail = how easily the back steps out, off = off-road ability
export const CARS = {
  kestrel: { name: 'Kestrel GT', kind: 'Coupe', color: '#b3202a', number: 7, top: 62.0, accel: 13.3, grip: 1.0, turn: 1.0, tail: 1.15, off: 0.95, mass: 1.0, wb: 2.58, r: 0.335, track: 0.78, note: 'Balanced, with a tail that likes to wander' },
  otter: { name: 'Otter 16', kind: 'Hatch', color: '#5c6350', number: 92, top: 58.1, accel: 13.8, grip: 1.05, turn: 1.12, tail: 0.95, off: 1.0, mass: 0.95, wb: 2.44, r: 0.33, track: 0.78, note: 'Planted and quick to turn in' },
  badger: { name: 'Badger LWB', kind: '4×4', color: '#3f62a3', number: 4, top: 54.1, accel: 13.1, grip: 0.98, turn: 0.9, tail: 0.8, off: 1.28, mass: 1.45, wb: 2.66, r: 0.41, track: 0.86, note: 'Barely notices when the road ends' },
  pip: { name: 'Pip 1275', kind: 'City car', color: '#2f7a5c', number: 37, top: 54.1, accel: 13.6, grip: 1.12, turn: 1.25, tail: 0.75, off: 0.9, mass: 0.7, wb: 2.04, r: 0.29, track: 0.68, note: 'Tiny, light, corners like a thrown stone' },
  heron: { name: 'Heron Estate', kind: 'Wagon', color: '#c9a25a', number: 58, top: 62.7, accel: 12.3, grip: 1.0, turn: 0.92, tail: 1.2, off: 1.02, mass: 1.15, wb: 2.78, r: 0.335, track: 0.79, note: 'Long, stable, and enormous sideways' },
  lynx: { name: 'Lynx RS', kind: 'Saloon', color: '#2b4fa8', number: 22, top: 64.7, accel: 14.0, grip: 0.97, turn: 0.98, tail: 1.05, off: 0.86, mass: 1.05, wb: 2.66, r: 0.345, track: 0.83, note: 'Fastest on gravel, hates grass' },
  mule: { name: 'Mule 250', kind: 'Pickup', color: '#c4622d', number: 81, top: 58.1, accel: 13.2, grip: 0.92, turn: 0.92, tail: 1.35, off: 1.2, mass: 1.4, wb: 2.92, r: 0.4, track: 0.86, note: 'Light over the rear, so expect slides' },
  locust: { name: 'Locust', kind: 'Buggy', color: '#d9a419', number: 13, top: 56.8, accel: 14.8, grip: 0.96, turn: 1.12, tail: 1.2, off: 1.25, mass: 0.75, wb: 2.55, r: 0.4, track: 0.88, note: 'Quickest off the line, loves jumps' },
};
export const CAR_IDS = Object.keys(CARS);
export const PAINTS = ['#b3202a', '#c4622d', '#d9a419', '#5c6350', '#2f7a5c', '#3f8f9c', '#2b4fa8', '#5d4a86', '#d98ba0', '#efe9dc', '#7c7f83', '#26282c'];
