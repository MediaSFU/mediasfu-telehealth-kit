import { loadDotEnv, readConfig } from './config.js';
import { createStore } from './store.js';
import { createMediaSFUClient } from './mediasfu.js';
import { createApp } from './app.js';

loadDotEnv();
const { config, problems } = readConfig();
if (problems.length) {
  console.error('The kit server is not configured:\n- ' + problems.join('\n- ') + '\nSee .env.example.');
  process.exit(1);
}

const app = createApp({ config, store: createStore(config.dataFile), mediasfu: createMediaSFUClient(config) });
app.listen(config.port, () => {
  console.log(`Telehealth kit server on http://localhost:${config.port}`);
  console.log(config.mock ? 'MediaSFU mock mode: no real rooms.' : `Rooms: ${config.roomsEndpoint} (region preference: ${config.region})`);
});
