// veyballs uses the shared sort test
process.env.M3_GAME = 'veyballs';
await import('./smoke-sort.mjs');
