// veyorb uses the shared bubble test
process.env.M3_GAME = 'veyorb';
await import('./smoke-bubble.mjs');
