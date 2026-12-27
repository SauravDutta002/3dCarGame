// Gold is a flat-out lap by the AI in an average car, in seconds. Silver and bronze give more room.
const GOLD = { dustbone: 79.5, greenmoor: 72, rainwood: 81.5, pinefall: 83.5, whitepass: 97, frostlake: 92.5, northlight: 94, stormgap: 110 };
export const MEDALS = ['gold', 'silver', 'bronze'];
export const targets = (map) => [1, 1.07, 1.2].map((k) => Math.round(GOLD[map] * k * 2) * 500);
/** 'gold', 'silver', 'bronze' or null for a lap time in ms. */
export const medalFor = (map, ms) => (ms ? MEDALS[targets(map).findIndex((t) => ms <= t)] || null : null);
/** The next medal to go for, or null once gold is won. */
export const nextMedal = (map, ms) => { const i = targets(map).findLastIndex((t) => !ms || ms > t); return i < 0 ? null : { name: MEDALS[i], ms: targets(map)[i] }; };
