// Gold is a flat-out lap by the AI in an average car, in seconds. Silver and bronze give more room.
const GOLD = { dustbone: 85, greenmoor: 76.5, rainwood: 88.5, pinefall: 90, whitepass: 104.5, frostlake: 99, northlight: 101, stormgap: 118 };
export const MEDALS = ['gold', 'silver', 'bronze'];
export const targets = (map) => [1, 1.07, 1.2].map((k) => Math.round(GOLD[map] * k * 2) * 500);
/** 'gold', 'silver', 'bronze' or null for a lap time in ms. */
export const medalFor = (map, ms) => (ms ? MEDALS[targets(map).findIndex((t) => ms <= t)] || null : null);
/** The next medal to go for, or null once gold is won. */
export const nextMedal = (map, ms) => { const i = targets(map).findLastIndex((t) => !ms || ms > t); return i < 0 ? null : { name: MEDALS[i], ms: targets(map)[i] }; };
