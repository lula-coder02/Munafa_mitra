import { MongoClient } from 'mongodb';
import dotenv from 'dotenv';

dotenv.config();

const client = new MongoClient(process.env.MONGODB_URI);
let isConnected = false;

export async function connectMongo() {
  if (!isConnected) {
    await client.connect();
    isConnected = true;
    console.log('MongoDB connected');
  }
  return client;
}

export function getUserDbName(email) {
  const slug = String(email || 'guest')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]/g, '_')
    .replace(/_+/g, '_');
  return `munafa_mitra_u_${slug}`;
}

export async function getUserDb(email) {
  await connectMongo();
  const dbName = getUserDbName(email);
  return { dbName, db: client.db(dbName) };
}