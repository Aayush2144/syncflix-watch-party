import { loadConfig } from './config';
import { createSyncflixServer } from './app';

const config = loadConfig();
const server = createSyncflixServer(config);

server.httpServer.listen(config.port, config.host, () => {
  console.log(`Syncflix server listening on http://${config.host}:${config.port}`);
  console.log(`WebSocket endpoint ready at ws://${config.host}:${config.port}/ws`);
});

process.on('SIGINT', async () => {
  await server.close();
  process.exit(0);
});
