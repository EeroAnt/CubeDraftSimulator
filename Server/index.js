import { config } from 'dotenv';
import fs from 'fs';
import { startServer } from './service/StartServer.js';
process.on('uncaughtException', (err) => {
  console.error('Uncaught Exception:', err);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection:', reason);
});

if (fs.existsSync('.env')) {
  config();
} else {
  console.log('.env file not found, skipping');
}

startServer({ port: 3001 });
