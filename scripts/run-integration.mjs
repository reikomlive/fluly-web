// Runs tests/integration against the Firebase emulators (Auth and Firestore) with the REAL firestore.rules of the Flutter app.
//   npm run test:integration
// - the demo project id (demo-fluly) means no real project can ever be reached
// - the rules are copied at run time into tests/integration/.work/ (the original is only read)
// - the repo's own firebase.json is not used or touched; tests/integration/firebase.json configures the emulators
// - Java: JAVA_HOME if set, else the JDK bundled with Android Studio
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';

const rules = process.env.FLULY_RULES ?? '/Users/mac/projects/fluly_codebase/apps/fluly/firestore.rules';
if (!existsSync(rules)) throw new Error(`firestore.rules not found at ${rules} (set FLULY_RULES)`);
mkdirSync('tests/integration/.work', { recursive: true });
copyFileSync(rules, 'tests/integration/.work/firestore.rules');

// Default: the monorepo's firestore.rules as it is (it contains backend-patches/firestore-rules-social.patch since it was applied).
// `--rules=pre-patch` uses the saved copy of the file from before that patch (PRE_PATCH_RULES, or backend-patches/firestore.rules.pre-social-patch)
// and keeps the assertions that document the old holes. `--rules=rooms-patch` applies backend-patches/firestore-rules-rooms.patch (not applied in the
// monorepo yet) to the copy. No mode touches the original file.
const flag = process.argv.slice(2).find((a) => a.startsWith('--rules='));
let mode = flag ? flag.slice('--rules='.length) : 'current';
if (!['current', 'pre-patch', 'rooms-patch'].includes(mode)) throw new Error(`--rules must be current, pre-patch or rooms-patch, got ${mode}`);
if (mode === 'pre-patch') {
	const backup = process.env.PRE_PATCH_RULES ?? resolve('backend-patches/firestore.rules.pre-social-patch');
	if (!existsSync(backup)) throw new Error(`pre-patch rules not found: ${backup} (set PRE_PATCH_RULES)`);
	copyFileSync(backup, 'tests/integration/.work/firestore.rules');
}
// The rooms patch has been applied to the monorepo rules (2026-11-29). When the copied rules already contain it, the
// default run and `--rules=rooms-patch` are the same thing, so both run with the rooms-patch assertions.
const roomsApplied = readFileSync('tests/integration/.work/firestore.rules', 'utf8').includes('changesOnlyOwnEntry(');
if (mode === 'current' && roomsApplied) mode = 'rooms-patch';
else if (mode === 'rooms-patch' && !roomsApplied) {
	const p = spawnSync('patch', ['--silent', '--forward', 'tests/integration/.work/firestore.rules', 'backend-patches/firestore-rules-rooms.patch'], { stdio: 'inherit' });
	if (p.status !== 0) throw new Error('backend-patches/firestore-rules-rooms.patch does not apply to the current rules');
}
// backend-patches/firestore-wallet-lock.patch (NOT applied in the monorepo): `WALLET_LOCK=1 npm run test:integration` applies it to the copy
// (any mode) and the tests assert the locked behaviour (WALLET_LOCK_PATCHED=1). Detected when the copied rules already contain it.
let walletLocked = readFileSync('tests/integration/.work/firestore.rules', 'utf8').includes('function coinFields()');
if (process.env.WALLET_LOCK === '1' && !walletLocked) {
	const p = spawnSync('patch', ['--silent', '--forward', 'tests/integration/.work/firestore.rules', 'backend-patches/firestore-wallet-lock.patch'], { stdio: 'inherit' });
	if (p.status !== 0) throw new Error('backend-patches/firestore-wallet-lock.patch does not apply to the current rules');
	walletLocked = true;
}
// backend-patches/firestore-admin-notifications.patch (NOT applied in the monorepo): `ADMIN_NOTIFICATIONS=1 npm run test:integration` applies it
// to the copy and tests/integration/admin-tabs.test.ts asserts that only the admin can add a learning opportunity (ADMIN_NOTIFICATIONS_PATCHED=1).
let adminNotifications = readFileSync('tests/integration/.work/firestore.rules', 'utf8').includes('function claimsAdmin()');
if (process.env.ADMIN_NOTIFICATIONS === '1' && !adminNotifications) {
	const p = spawnSync('patch', ['--silent', '--forward', 'tests/integration/.work/firestore.rules', 'backend-patches/firestore-admin-notifications.patch'], { stdio: 'inherit' });
	if (p.status !== 0) throw new Error('backend-patches/firestore-admin-notifications.patch does not apply to the current rules');
	adminNotifications = true;
}
console.log(`integration rules: ${mode}${walletLocked ? ' + wallet lock' : ''}${adminNotifications ? ' + admin notifications' : ''}`);

const studioJava = '/Applications/Android Studio.app/Contents/jbr/Contents/Home';
const env = { ...process.env, RULES_MODE: mode };
// The lesson comments and game leaderboard patches were applied to the monorepo rules on 2026-11-29: when the copied rules contain them,
// the strict halves of those tests run (the same switches can still be set by hand with FLULY_RULES).
const copied = readFileSync('tests/integration/.work/firestore.rules', 'utf8');
if (copied.includes('LessonComment.toMap writes')) env.LESSON_COMMENTS_PATCHED ??= '1';
if (copied.includes('MatchmakingService.updateLeaderboard writes')) env.LEADERBOARD_PATCHED ??= '1';
if (walletLocked) env.WALLET_LOCK_PATCHED ??= '1';
if (adminNotifications) env.ADMIN_NOTIFICATIONS_PATCHED ??= '1';
if (!env.JAVA_HOME && existsSync(`${studioJava}/bin/java`)) env.JAVA_HOME = studioJava;
if (env.JAVA_HOME) env.PATH = `${env.JAVA_HOME}/bin:${env.PATH}`;

const args = [
	'emulators:exec', '--config', 'tests/integration/firebase.json', '--only', 'auth,firestore', '--project', 'demo-fluly',
	`npx vitest run --config vitest.integration.config.ts --mode integration ${process.argv.slice(2).filter((a) => !a.startsWith('--rules=')).join(' ')}`
];
const r = spawnSync('firebase', args, { stdio: 'inherit', env });
process.exit(r.status ?? 1);
