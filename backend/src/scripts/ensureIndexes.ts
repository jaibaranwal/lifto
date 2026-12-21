import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { env } from '../config/env.js';
import { ensureAllIndexes } from '../models/index.js';

async function run() {
  if (!env.MONGODB_URI) {
    throw new Error('MONGODB_URI must be set before provisioning indexes');
  }
  await connectDatabase(env.MONGODB_URI);
  await ensureAllIndexes();
  console.log('Successfully created/verified all LIFTO MongoDB indexes across 19 collections.');
  await disconnectDatabase();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
