import { start } from './server.js';
const s = await start({ port: Number(process.env.PORT) || 3001 });
console.log(`Dustline server on :${s.port}${process.env.CLIENT_ORIGIN ? '' : ' (CLIENT_ORIGIN not set, accepting any origin)'}`);
process.on('SIGTERM', () => s.close().then(() => process.exit(0)));
