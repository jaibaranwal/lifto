import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { env } from '../config/env.js';
import { ALL_MODELS, ensureAllIndexes } from '../models/index.js';

async function run() {
  if (!env.MONGODB_URI) {
    throw new Error('MONGODB_URI must be set before provisioning indexes');
  }
  const useVerifyDb = process.argv.includes('--verify-db');
  const targetDb = useVerifyDb ? env.MONGODB_VERIFY_DB : env.MONGODB_DB_NAME;
  await connectDatabase(env.MONGODB_URI, { dbName: targetDb });
  await ensureAllIndexes();
  console.log(`Successfully created/verified all LIFTO MongoDB indexes across ${ALL_MODELS.length} collections in database "${targetDb}".`);
  await disconnectDatabase();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
