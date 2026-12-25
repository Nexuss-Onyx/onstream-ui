import { createApp } from '../server/src/express-app.js';

const app = createApp({ serveClient: false });

export default app;
