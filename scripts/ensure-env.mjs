// Creates .env from .env.example when missing, then checks that the Firebase web config is filled in.
// The real values live only in .env (not committed), like firebase_options.dart in the Flutter app.
import { copyFileSync, existsSync, readFileSync } from 'node:fs';
if (!existsSync('.env')) copyFileSync('.env.example', '.env');
const env = readFileSync('.env', 'utf8');
const missing = ['PUBLIC_FIREBASE_API_KEY', 'PUBLIC_FIREBASE_APP_ID', 'PUBLIC_FIREBASE_PROJECT_ID'].filter(
	(k) => !new RegExp(`^${k}=\\S+`, 'm').test(env) && !process.env[k]
);
if (missing.length) console.warn(`[ensure-env] Missing in .env: ${missing.join(', ')}. Copy them from the Firebase console.`);
