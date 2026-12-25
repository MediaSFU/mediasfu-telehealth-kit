import { loadDotEnv, readConfig } from './config.ts';
import { createStore } from './store.ts';
import { createMediaSFUClient } from './mediasfu.ts';
import { createApp } from './app.ts';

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
