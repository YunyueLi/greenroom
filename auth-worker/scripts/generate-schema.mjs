import { writeFile } from 'node:fs/promises';
import { getMigrations } from 'better-auth/db/migration';
import { startLab } from './harness.mjs';
import { authOptions } from '../src/auth.ts';
console.log('Starting schema generator');
const lab=await startLab({withAuth:false});
try {
  console.log('D1 emulator ready');
  const migration=await getMigrations(authOptions({...lab.bindings,DB:lab.db}));
  if(migration.unsafeChanges.length || migration.schemaProblems.length) throw new Error('Unsafe auth migration');
  await writeFile(new URL('../schema-auth.sql',import.meta.url),await migration.compileMigrations()+'\n');
  console.log('Authentication schema generated');
} finally { await lab.mf.dispose(); }
