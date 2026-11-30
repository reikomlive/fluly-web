# Backend patches

Changes the web app needs in code that lives outside this repository. They are written as patch files so that nothing in the Flutter
monorepo is edited from here. Each patch was checked with `git apply --check` against the monorepo working tree at the time it was written
(nothing was applied). Nothing here is deployed.

## `web-tools-daily-quiz.patch` (Supabase function `web-tools`)

Adds a `daily-quiz` action next to `article`, `story`, `captions` and the push actions, so the quiz generator of Flutter's `QuizService`
can run without a Gemini key in any client.

- **Input** (POST, same headers as the other actions: `apikey`, `Authorization: Bearer <gateway JWT>`, `X-Fluly-Firebase-Authorization: Bearer <Firebase ID token>`):
  `{ action: "daily-quiz", type: "dailyPractice" | "topicSpecific", targetLanguage, nativeLanguage, topic?, userVocabulary?: string[<=30], quizHistory?: string[<=50] }`.
  The client reads the vocabulary and the history itself (the Firestore rules already let it) and sends them, exactly the context `QuizService` used to build the prompt.
- **Output**: `{ questions: [{ id, type: "target_to_native" | "native_to_target", targetSentence, correctAnswer, options: string[] }] }`, the shape `QuizQuestion.fromMap` reads.
  Questions that do not fit the shape (empty sentence or answer, fewer than 2 options) are dropped; at most 20 are returned; an empty result is an error (502).
- **Prompt**: the text of `QuizService._getPromptTemplate`, unchanged. Placement tests are never generated (the `type` must be `dailyPractice` or `topicSpecific`).
- **Quota**: its own counter in `web_tool_usage`, kind `daily-quiz`, 10 a day per person (429 "Daily quiz limit reached." afterwards).
- **Limits**: request body up to 24 KB for this action only (8 KB for the others, as before); the model is `FLULY_WEB_GEMINI_MODEL` and the key `FLULY_WEB_GEMINI_API_KEY`, the two variables `story` already uses.
- **Checked**: `deno check` on the patched function passes (with the real `_shared` and the other files of the function), the diff applies cleanly. It was not run against Gemini.
- **Apply**: this patch is stacked on `web-tools-card-sources.patch` (both add code at the same spots, so they cannot be applied independently). From the monorepo root: `git apply backend-patches/web-tools-card-sources.patch && git apply backend-patches/web-tools-daily-quiz.patch`, then deploy the function. Checked 2026-11-29: both apply in that order, the result passes `deno check`, and the daily-quiz patch alone is refused.

## `web-tools-story-validate.patch` (Supabase function `web-tools`, action `story`)

Used by the home's AI story creator (`src/lib/features/home/StoryCreator.svelte`). The action already existed and is called as Flutter Web calls it (`{ action: "story", topic, language, level }`, same gateway headers and Firebase token header as the other actions). What it lacked: a model answer that is not valid JSON, or that has no title, no text or empty sentences, reached the catch-all and came back as 503 "The service is temporarily unavailable", and a story that `GeminiService.generateLesson` would reject was passed on. The patch parses and checks the answer (a title, a text and a non-empty list of non-empty sentences) and answers a retryable **502 "The story was incomplete."** otherwise. A good answer is returned unchanged, so no client changes. The client treats a missing `difficulty` as the requested level, as Flutter does. No change to keys, model, quota (15 stories a day per person, 429 afterwards) or limits.
- **Checked:** `git apply --check` against the monorepo working tree, and alone; `web-tools-daily-quiz.patch` applies on top of it (see that entry); `deno check` on the patched function passes. Not run against Gemini.
- **Status:** applied to `apps/fluly/supabase/functions/web-tools/index.ts` in the monorepo on 2026-11-29 (with the user's approval), `deno check` passes, not deployed. Deploy the function to take effect. Without it the creator still works; a bad answer only shows the generic error.
- Not covered: the Flutter mobile app still holds a Gemini key (see ARCHITECTURE.md, "Secrets held by the Flutter client").

## Tatoeba virtual units (`tatoeba_N` quiz levels): ported at build time

Flutter downloads whole Tatoeba pair files (up to 20 MB each) from GitHub releases and pages through them on the device. A browser cannot (no CORS headers on release downloads). The web does it at build time instead (option 1 of the earlier proposal), so there is no backend change:

- `scripts/build-tatoeba.ts` (part of `prebuild`, also `npm run tatoeba`) finds each pair file in the `reikomlive/tatoeba-sentences` releases (`language-pairs-batch-01..11`), reads only the first 40 units (800 lines; the download is stopped there) and writes `static/tatoeba/<pair>/p<k>.json` (10 units of 20 lines per file, about 7 KB gzip) plus `static/tatoeba/index.json`. Pair names are Tatoeba's two codes in alphabetical order, as in `TatoebaService.getPairFileName`. Cache: `.cache/tatoeba`.
- A build without network only warns (set `STRICT_TATOEBA=1` to make it fail); the quiz then says "This quiz was not found." for those units.
- `/quiz/tatoeba_N` fetches one page file, so a quiz costs one small request. Audio stays on `audio.tatoeba.org` (plain `<audio>`).
- Unit numbering and the 20-line units match Flutter. One difference: Flutter takes `text2` as the sentence to learn, which is wrong whenever the pair file lists the other language first (the file order is alphabetical, not native first); the web reads the row's language codes.
- The data budget: about 6 MB of static files for all 231 pairs of the 22 supported languages, none of it in any first load. Flutter has no unit limit; the web stops at 40 units (800 sentences) per pair.

## Other patches

More patches are added here as the ported features need them (the live room token server, see below).

> **Rules deploy, 2026-11-29:** monorepo `firestore.rules` at 23d966b deployed with `firebase deploy --only firestore:rules` (indexes not deployed). Checked first: every rule removed from the old live ruleset is replaced by a stricter one; production data has no lesson without `userId` (12,253 lessons: 60 user, 12,193 system), no odd room member entries (2 rooms), no leaderboard rows yet, and `forum_posts` only has `likes` and `comments` subcollections; Flutter only edits lessons the person owns (`lesson_card_utils.dart` `isOwner`, otherwise a copy with a new id); integration suite 125 passed. After deploy: anonymous unfiltered `generated_lessons` query refused, `isPublic == true` query and `lessons` reads work. Still to do: the released-app check of rooms, join requests, video requests and reports.

## `firestore-rules-social.patch` (Firestore rules, `apps/fluly/firestore.rules`)

One patch for every rules problem the web port found with the emulator tests, so it can be decided once. **Status: applied to `apps/fluly/firestore.rules` in the monorepo (with the user's approval) and DEPLOYED on 2026-11-29 (ruleset e8794c99; the previous live ruleset 11d074a2 can be re-released to roll back).** The patch file is kept as the record of the change.
`npm run test:integration` runs the suite against the rules file as it is now (patched): follow, like and comment work, and every abuse case (counter +5, a second like, changing another field, somebody else's uid, a private generated lesson) is denied.
`npm run test:integration -- --rules=pre-patch` runs it against `firestore.rules.pre-social-patch` (the file from before the patch) and asserts the old holes: refused follow, like and comment, lesson takeover, private generated lessons readable.
The writes in those tests are the ones the Flutter apps make (`UserService.followUser`, `CommunityLessonsService.toggleLike`, `addComment`, `incrementLessonViews`), so the patch is meant not to change anything for mobile.

| Change | Why | Risk |
| --- | --- | --- |
| `users/{id}` update: a signed-in user may add or remove **only their own uid** in `followers`, and change nothing else (a no-op write is allowed) | Following writes the target's `followers` too; today the batch is refused, so nobody can follow on web or mobile | Low. The `following` list of the person and all other fields of the target stay owner only. A person can still add themselves to `followers` without adding the target to `following` (the two lists are not tied by a rule), which only inflates a follower count by one per account |
| `forum_posts/{id}` update: any signed-in user may change **only** `likes` (exactly +1 when their own `likes/{uid}` document is created in the same batch, exactly -1 when it is deleted) and `commentCount` (exactly +1) | Likes and comments on other people's posts are refused today because of the counter update | `commentCount` +1 is not tied to a comment document (comment ids are random), so one account can still inflate it by one per call; likes cannot be inflated, because the like document is keyed by the uid and must appear in the same batch (`existsAfter`) |
| `forum_posts/{id}/likes/{uid}`, `comments/{id}`: replaces the catch-all `{subcol}` rule | The catch-all let anyone write any like document (in somebody else's name) and edit anyone's comment | Medium: if any other subcollection of `forum_posts` is used by an app version, it needs its own `match` (none was found in the code) |
| `lessons/{id}` update: the same counter rule for `likes`, `commentCount` and `views` (`incrementLessonViews`: exactly +1) | Liking a shared lesson is refused today | `views` and `commentCount` can still be inflated by +1 per call |
| `lessons/{id}` update also now requires the **existing** `userId` to be the caller's | The old rule only looked at the new `userId`, so anyone signed in could take over or deface any lesson by writing their own uid into it (the emulator test shows it). `delete` stays admin only, as it effectively was (the old rule could not evaluate a delete) | Medium: a lesson whose stored `userId` is missing or different from its editor (legacy data) can no longer be edited by that person; check before deploying |
| `lessons/{id}/likes/{uid}`: write only as yourself | A like document could be written in anybody's name | Low |
| `generated_lessons/{id}` read: `isPublic == true`, or the owner, or an admin | Private generated lessons are readable by anyone who knows an id | Medium: single `get`s of a private lesson by a non-owner now fail (the Flutter reader already ignores non-public documents and swallows the error), and **list queries must keep filtering on `isPublic == true`** (`fetchAILessons` does). An owner-side list of private lessons must filter on `userId == uid` |

Not covered, still open: following needs no consent and any signed-in user can read every field of every `users` document (including email and location); that is a separate privacy decision.

## Security fixes of November 2026 (web client)

Source of truth: `docs/security-fixes-2026-11.md` of the security branch. The token server and the `rooms/{id}/private/secret` rules are deployed. The web client now does the following.

- **Token server:** `getToken` is called with `Authorization: Bearer <ID token>` only. The unauthenticated `username` retry and `LEGACY_TOKEN_FALLBACK` are gone (the server answers 401 without a token).
- **Joining a password room:** the code goes in the `X-Room-Password` header, `encodeURIComponent(code)`, never in the URL. A code is asked for when `room.hasPassword === true` or a legacy `room.password` is non-empty (not `isPaid`). Legacy rooms are also checked in the browser. `403 wrong_password` shows "Incorrect access code", `429 too_many_attempts` asks to wait a few minutes, `403 banned` and `blocked` as before. The host is never asked.
- **Creating a password room:** one batch writes `rooms/{id}` (`hasPassword: true`, no `password`) and `rooms/{id}/private/secret` (`{v:1, alg:'pbkdf2-sha256', iterations:100000, keyLength:32, salt, hash}`, WebCrypto PBKDF2, 16 random salt bytes, base64). Deleting a room deletes the secret in the same batch. `tests/unit/room-secret.test.ts` checks the hash against the vectors that the Dart and Node tests share.
- **Profile privacy:** `email`, `birthDate`, `location`, `city` and `payoutSettings` are written to `users/{uid}/private/profile` (merge), never to `users/{uid}`. A location also writes `coarseLocation` (0.2 degree grid) to the public document. Sign-up creates the private profile in the same batch. The own profile reads the private document first and falls back to the legacy public fields. The web never shows or derives anything from another person's email. Nearby is ported with the coarse position only (see ARCHITECTURE.md, Round 3 notes).
- **Admin search by email:** the collection-group rule for `private` documents holding an `email` (admin only) is DEPLOYED in the monorepo rules; `tests/integration/privacy.test.ts` runs the admin query against the real rules (admin finds the user, nobody else can, room secrets stay unreadable). The matching `private.email` collection-group index (`firestore-admin-email-search.patch`, indexes part) is NOT deployed yet, because `firestore.indexes.json` has unrelated uncommitted analytics TTL changes; it ships later. Until then the query is refused by Firestore for lack of the index and the admin screen falls back to name, id and legacy public email search, and always shows the email read from each private profile.

## `token-server-web-auth.patch` (`apps/fluly/my-token-server`)

The web app calls `getToken` (GET) and `banUser` (POST) with an `Authorization: Bearer <Firebase ID token>` header. The source in `my-token-server` already handles this: both functions answer the `OPTIONS` preflight with status 200 and allow the `Authorization` header from any origin.
What is rejecting the header in browsers today is the **deployed** server (`linguaflowy.netlify.app`), which is older than this source. So no behaviour change is needed in the repository; deploying the current `my-token-server` is what fixes web.
The patch adds `test/cors_preflight.test.js` (and puts it in `npm test`) so the web contract cannot be lost by accident. It passes (2 tests) and `git apply --check` accepts it.

The new server is deployed, so the web no longer has the unauthenticated fallback.

Other notes for rooms:
- New password rooms keep only a hash in `rooms/{id}/private/secret` and the token server checks the code (throttled). Legacy rooms (created by old app versions) still have the code in the public room document and are checked in the browser only.
- The LiveKit URL (`wss://linguaflowy-rth2eg9w.livekit.cloud`) is Flutter's default and is public.

## Admin screen: what is ported and what waits

Ported: Reports, Bugs, Users (with the Premium toggle), Codes and Leaderboard (top 50 by XP with Manage XP). The Premium toggle calls the Supabase `premium` function with `{action:'admin_set', userId, grant}` and `Authorization: Bearer <Firebase ID token>`, exactly as `PremiumService.adminSetPremium` does; the server decides, the web never writes Premium fields. Codes create and delete `promo_codes/{code}` with the keys `promo_codes_tab.dart` writes; both are admin writes under the existing rules (`tests/integration/admin-codes.test.ts`).

The other five tabs (Learning, Analytics, Retention, CMS, Import/Publish) are ported too; see ARCHITECTURE.md, "Admin tabs". They read the same documents as Flutter
through one adapter file per tab, and invent no aggregation. The analytics dashboard (`analyticsDashboard/*`, written by the undeployed `analytics-functions`) does not
exist yet, so those tabs show "Analytics backend not deployed" and the released client-side tabs.

## `firestore-admin-notifications.patch` (Firestore rules, `apps/fluly/firestore.rules`, applied 2026-11-30, not deployed)

The admin "Learning" tab adds a notification `{type:'tip', ..., data:{source:'admin', learningOpportunity:true}}` to `users/{uid}/notifications`. The current rule lets any
signed-in person create any notification for anyone (needed for chat message notifications), so a non-admin can forge one of these too (asserted in
`tests/integration/admin-tabs.test.ts`). The patch adds `claimsAdmin()`: a create whose `data.source == 'admin'` or `data.learningOpportunity == true` needs `isAdmin()`;
every other create is unchanged (the test checks that a chat message notification still works). Checked with `git apply --check`.
`ADMIN_NOTIFICATIONS=1 npm run test:integration` applies it to the copied rules and runs the strict assertions. Risk: low; no client except the admin tab writes those keys.

Push: neither Flutter's admin tab nor the web calls `send-push`, so the web needs no push secret and no patch to `send-push` was written. The secret in
`packages/shared_ui/lib/config/environment.dart` (used by `PushDispatcher` for chat messages and podcast alerts on mobile) is still a client-held secret; moving that
check to a Firebase ID token verified on the server remains open (ARCHITECTURE.md 1.10).

## Practice voice notes: upload security (note and proposal)

The web uploads a voice note exactly as the Flutter app does: an anonymous `POST` to the Supabase Storage bucket `practice_audio` with the public key, file name `<uid>_<microseconds>.wav` and `x-upsert: true`. That has two consequences, the same for the Flutter app:

- **Anyone who holds the public key can upload anything** to the bucket (any file, any size within the bucket limit), because the bucket accepts anonymous inserts.
- **Anyone can overwrite another person's note** by guessing its name: with `x-upsert: true` the name is the only thing protecting a file, and `<uid>_<micros>.wav` is guessable (the uid is public in posts, the time is close to the post time).

Proposal, in `practice-audio-signed-upload.patch` (checked with `git apply --check`, NOT applied):

1. A new Supabase function `practice-upload`. It verifies the Firebase ID token (`X-Fluly-Firebase-Authorization`, as `web-tools` does) and returns a one-time signed upload URL for `<uid>/<micros>.<ext>` (extension limited to wav, m4a, webm, mp4; one URL per person per 2 seconds). The path always starts with the caller's uid and is never reused.
2. A migration that drops the anonymous insert and update policies on `practice_audio`, sets a 10 MB limit and an audio MIME allow-list on the bucket, and keeps public read.
3. Rollout order: deploy the function, ship the web and Flutter clients that ask for a signed URL, wait until old app versions (which upload anonymously) are gone, then run the migration. Running it earlier breaks voice notes in old apps.

The web change is small (call the function, `PUT` the WAV to `signedUrl`, use `publicUrl`) and is not made yet, because the function does not exist; the current behaviour is unchanged.

## `firestore-lesson-comments.patch` (Firestore rules, `apps/fluly/firestore.rules`)

**Status: applied to `apps/fluly/firestore.rules` in the monorepo on 2026-11-29 (with the user's approval) and DEPLOYED the same day (ruleset e8794c99).** The default `npm run test:integration` detects it and runs the strict half of the tests.

`lessons/{lessonId}/comments/{docId}` currently has `allow write: if isAuthenticated()`, so any signed-in person can create a comment in somebody else's name, edit any comment, or delete any comment. The patch:

- `create`: only when `authorId == request.auth.uid`, the keys are exactly the ones `LessonComment.toMap` writes (`authorId`, `text`, `createdAt` required; `authorName`, `authorPhoto` optional, nothing else), `text` is a string of 1 to 2000 characters, `createdAt` is a timestamp.
- `update`: never (a comment is not edited).
- `delete`: the author, the owner of the lesson (`lessons/{lessonId}.userId`) or an admin.

Not covered, as with the forum counters: `commentCount` can still be raised by +1 without a comment document (the counter rule is not tied to the comment). `tests/integration/community-lessons.test.ts` runs against the current rules; with `LESSON_COMMENTS_PATCHED=1` and `FLULY_RULES` pointing at the patched rules it also asserts that a forged author is refused. The web's own comment writes (the batch of comment plus `commentCount += 1`) pass under both.

Rollout risk: low. Flutter has no screen that writes lesson comments today (the service method exists but is not called), so no shipped app depends on the old behaviour.

## `firestore-rules-rooms.patch` (Firestore rules, `apps/fluly/firestore.rules`, live rooms)

**Status: applied to `apps/fluly/firestore.rules` in the monorepo on 2026-11-29 (with the user's approval) and DEPLOYED the same day (ruleset e8794c99).** The default `npm run test:integration` now runs with these rules (the runner detects the applied patch). Deploy order: deploy the rules, then check that live rooms, join requests, video requests and reports still work on a released mobile build.

Found while porting the room features (whiteboard, YouTube, lock, rename). The emulator tests in `tests/integration/rooms-features.test.ts` assert each hole with the current rules, and the fix with `npm run test:integration -- --rules=rooms-patch` (the runner applies this patch to its copy of the rules; the original file is not touched).

| Hole in the current rules | Effect | Fix |
| --- | --- | --- |
| `isJoiningOrLeaving` only checks that `members` changed by at most one entry. Any member can remove **another** member, or rewrite another entry (name, avatar, `isHost`) | Flutter treats "I am no longer in `members`" as a kick: the victim's app leaves the call and shows "You have been kicked." So any participant can kick anyone from mobile, and fake names (tiles and chat take names from `members`) | Exactly one entry is added or removed, the others are unchanged (`removeAll` both ways), and that entry's `uid` is the caller's. A joining entry may not say `isHost: true`, and the ban check stays |
| `isAskingToRejoin` only checks that `joinRequests` grew by one | A member can add a request in somebody else's name, or rewrite the other requests | The new request is the caller's own (`uid`), the others are unchanged |
| `isChangingYouTubeRequest` only checks the size | A member can add or remove anybody's video request | Only the caller's own request (`userId`) is added or removed |
| `reports` (all kinds) only requires a signed-in person on create | Anyone can file a report in somebody else's name (`reporterId`), so the admin sees a false reporter, and one person can look like many | `create` also requires `reporterId == request.auth.uid`. The field set is not checked (as now); read, update and delete stay admin only |
| `oldList(field)` is `get(field, [])`, which returns `null` when the field is stored as null | Rooms made by the app store `boardRequests: null` and `youtubeRequests: null`, so **every guest's first board or video request is refused** today (the app ignores the error, so the button seems to do nothing) | A missing or null field counts as an empty list |

Writers of `reports` checked for the `reporterId` rule (all store the signed-in uid, so none breaks): `RoomBloc._onReportRoom` (`reporterId` from `currentUser?.uid ?? "anon"`; "anon" only when signed out, which the rules already refuse), `UserService.reportUser` (throws when signed out), `SpeakService.reportTutor` (returns when signed out), `CommunityLessonsService.reportContent` (its `reporterId` parameter; nothing in Flutter calls it today), and the web's `reportRoom` and `reportContent` (always the session uid). There is no other writer in the apps, the Supabase functions or the token server; `bug_reports` is a separate collection and is not changed. The emulator tests create each kind in my own name (accepted) and in somebody else's or with no `reporterId` (refused).

Host-only actions are already enforced by the current rules and need no change: renaming (`title`, `description`), pausing ("lock", `isPrivate`), spotlight, starting or syncing a feature (`activeFeature*`), bans and the ban list, closing the room. A member may only stop their own whiteboard. Whiteboard objects (`rooms/{id}/whiteboards/{owner}/objects`) can only be written by their owner. All of this is asserted in the same test file.

Rollout risk: low to medium. The apps write the other entries of `members` back as they read them (`RoomMember.fromMap` then `toMap`), which gives identical maps for every entry the apps wrote. An entry written in another shape (for example a `joinedAt` Timestamp, or a fractional `xp`) would make Flutter's join and leave of that room fail until the room is recreated; no code writes such entries today. The web writes the other entries back untouched. The webhook (`livekit-webhook.js`) only sets `memberCount`, which the patch does not look at beyond the existing `memberCount == members.size()` check.
App versions: no released Flutter version and no web version writes a report without the signed-in uid as `reporterId`, so the report rule changes nothing for honest clients of any version; only forged or hand-made writes are refused. The `members` rule affects the versions described above in the same way for every version (they all write entries in the same shape).
Not covered: blocking a member's raw writes to their own board at any time (harmless: a board is only shown when the host grants it), and `memberCount` drift caused by the webhook.

Also in the web, not a backend change: leaving when the tab closes. A Firestore transaction cannot finish while a page unloads, so on `pagehide` the web sends one REST `commit` with `keepalive: true` (`removeAllFromArray` of my entry exactly as stored, `memberCount` increment -1, `lastUpdatedAt` request time). The current rules accept it (and the patched ones too, both tested). It is refused, and changes nothing, when the webhook has left `memberCount` different from the list length, because the decrement then gives the wrong count. LiveKit's own leave is sent by the SDK (`disconnectOnPageLeave`). Flutter does neither: its entry stays until the person joins another room.

## `firestore-game-leaderboards.patch` (Firestore rules, `apps/fluly/firestore.rules`)

**Status: applied to `apps/fluly/firestore.rules` in the monorepo on 2026-11-29 (with the user's approval) and DEPLOYED the same day (ruleset e8794c99).** The default `npm run test:integration` detects it and runs the strict half of the tests.

`games/{gameType}/leaderboards/{userId}` allows `write` to the owner with no limits, so a player can write any numbers into their own row (999999 XP, 500 wins) or delete it, and the new Game Hub leaderboard of the web shows those numbers to everybody. The patch keeps the row owner-written (the client still computes it, as `MatchmakingService.updateLeaderboard` does) but limits each write:

- first write: `userId` is the player, `gamesPlayed == 1`, exactly one of wins, losses or draws is 1, XP between 0 and 100, win streak 0 or 1;
- later writes: `gamesPlayed` +1, exactly one of wins, losses, draws +1 (none goes down), XP +0 to +100, win streak at most +1;
- no delete.

Both the Flutter and the web write are of that shape (`tests/integration/games.test.ts` runs a whole duel under both rule sets: `LEADERBOARD_PATCHED=1 FLULY_RULES=<patched rules>`). Not covered: a cheater can still play fake games one write at a time. Rollout check: rows written by old builds where `gamesPlayed` differs from wins+losses+draws would be refused on their next update; run a one-off query for such rows before deploying.

## Wallet function (`wallet`), `wallet-flutter-client.patch`, `firestore-wallet-lock.patch`

**The gap:** `users/{uid}.wallet` (and every other field that holds coins or money) can be written by its owner, so anyone can give themselves coins and the 50 coin price of a streak repair protects nothing. The streak sync transaction of both apps also credits earned coins from the client.

**Status:** the function is written in the monorepo (`apps/fluly/supabase/functions/wallet/`, `_shared/wallet_core.ts`, `_shared/firestore_tx.ts`, `_shared/wallet_handler.ts`, `_shared/google_auth.ts`, a copy of the streak engine in `_shared/streak_engine.ts`) and registered in `supabase/config.toml` (`verify_jwt = false`, like `premium`). It is deployed (2026-11-29; it answers OPTIONS 200 and refuses a request without a Firebase token with "Sign in again."). The web change is in this repo behind `PUBLIC_WALLET_FUNCTION`, on since 2026-11-29 (rollout step 2). The two patches are NOT applied; both pass `git apply --check` against the monorepo working tree (the rules patch on top of the already applied social, rooms, lesson comments and leaderboard patches).

### Where coins are read and written today

| Where | What it does today | After the change |
| --- | --- | --- |
| Flutter `StreakTracker._syncPending` (streak_tracker.dart) | In the streak sync transaction, adds the coins of the new events (5 per streak day, 2 per day of a milestone) to `wallet.coins`, computed on the device | No wallet write; extended and milestone events get `walletClaim: true`; after the sync the app calls `streak_claim` |
| Flutter `StreakTracker.repairWithCoins` | Client transaction: reads `wallet.coins` and `isPremium`, cost 50 (0 for Premium), writes the debit with the repair records; hands back `coins - 50` even for Premium | Calls `streak_repair`; the server does the whole transaction |
| Flutter account creation (`AuthService.signUp`, Google sign-in, profile recovery, `AuthBloc` Apple sign-in) | `UserModel.toMap()`: `wallet` all zeros, empty `transactionHistory`, `giftsReceived`, `giftsSent`, zero `earningsStats` and `totalGiftsValue` | Unchanged; the lock still accepts exactly this (also with Dart's `0.0` doubles) |
| Flutter `StreakOverviewCard`, `UserModel.fromMap` | Read and show the balance | Unchanged |
| Flutter `GiftCatalog` coin packages and gifts | Models only: no screen, purchase or writer exists | Unchanged (locked fields) |
| Supabase `referral` | Server: once per new account (14 days), not your own code, at most 50 per inviter; one atomic commit increments both `wallet.coins` by 50 and `referralCount` | Unchanged (service account, not affected by the lock). The wallet transactions read the balance, so a concurrent referral increment makes them retry, never lose it |
| Supabase `premium`, `premium-sweep`, `apple-notifications` | Do not touch the wallet. `isPremium` (server-owned) decides the free repair | Unchanged |
| Web `planStreakSync` (`src/lib/domain/streak-sync.ts`) | Same earning as Flutter | With the flag: `creditCoins: false`, events marked, `streak_claim` after each sync |
| Web `planRepair` + `runStreakAction` | Same repair transaction as Flutter | With the flag: `streak_repair` (`StreakTracker.repairOnServer`), retried once with the same request id when the answer was lost |
| Web `newUserDoc` (`src/lib/domain/user-profile.ts`) | Zero defaults at registration | Unchanged |
| Web `StreakCard.svelte` | Shows the balance, merges the new balance locally after a repair | Unchanged; claims update it through `onCoins` |
| Lessons, games, coin purchases, promo codes, admin top-ups | **Do not exist.** No code earns coins from a lesson or a game result, sells coins, or gives coins for a promo code (codes give Premium only). Admins could only write the field by hand through the rules | `admin_adjust` is the admin path |

### The function

`POST /functions/v1/wallet` with `Authorization: Bearer <Firebase ID token>` (verified with Google's keys, as `premium` does; admin = verified email in `ADMIN_EMAILS`). Writes go through the service account (`FIREBASE_SERVICE_ACCOUNT`, the existing secret) as Firestore read-write transactions over REST (`beginTransaction`, transactional `batchGet` and `runQuery`, `commit`; retried up to 5 times on contention). The client never sends an amount.

| Action | Input | What the server checks and writes |
| --- | --- | --- |
| `streak_repair` | `requestId` (8 to 64 of `A-Za-z0-9_-`), `timeZoneId` (label only) | Reads `streakState/current` and `users/{uid}`. Refuses (`{ok:false, code:'not_repairable'}`) without a stored state, when the stored deadline is later than the engine can produce for the missed day (end of that day in UTC-12 plus 48 hours, plus 2 hours of slack), when the window has closed by the **server's** clock, or when the engine rejects the repair. Cost: 0 if `isPremium == true`, else 50; `not_enough_coins` below that. In one transaction: `streakDays/{date}`, `streakState/current`, `streakRepairs/{date}`, both `streakEvents`, `users/{uid}` (`wallet.coins` only, streak legacy fields, deletes `streakRepairDeadline`) and `walletLedger/{uid}/entries/repair_{requestId}`. A repeated `requestId` returns the stored result and charges nothing; two different taps at once repair and charge once (tested against the emulator) |
| `streak_claim` | none | Reads `users/{uid}/streakEvents` with `localDate` from 2 days before to 1 day after the server's UTC date. Pays only events marked `walletClaim: true`, with ids `extended_{date}_{n}` (5 coins, once per local date) and `milestone_{date}_{n}` for a real milestone (n x 2 coins, once per account, as the engine's `claimedMilestones`). At most 2 streak days and 1 milestone per UTC day. Writes the balance, one ledger entry per payment and the day's counters in `walletLedger/{uid}`. Safe to call any number of times |
| `admin_adjust` | `userId`, `amount` (whole, 1 to 100000 or the negative), `reason` (up to 200 characters), `requestId` | Admins only (403 otherwise). Never below zero. Ledger entry with the admin's email; a repeated `requestId` changes nothing |

Answers: `{ok:true,...}`; a repair refusal is `{ok:false, code}` with status 200; bad input 422; no or invalid token 401; anything unexpected 503 (nothing written). The ledger (`walletLedger/...`) matches no rule, so clients can neither read nor write it (tested).

**Verified on the server:** the repair (stored streak state, server clock, deadline bound, server-owned `isPremium`, balance), referrals (existing function), admin changes (admin token).
**Only capped, not verified:** streak day coins and milestone coins. The streak events and the streak state are written by the app, so the server cannot know a day was really practiced. The caps bound a cheater to what a perfect learner earns: about 5 coins a day from streak days (one per date, the date window moves one day a day, at most 2 a day) and the eight milestones once each (1538 coins per account, at most one a day). There is no lesson or game coin earning to check against `lesson_progress` or game results; if one is added it should be a new action that reads those server-side facts.

### Rollout order

1. Deploy the function: `supabase functions deploy wallet` (the secret `FIREBASE_SERVICE_ACCOUNT` is already set for `premium`). Nothing calls it yet.
2. Turn on the web flag: `PUBLIC_WALLET_FUNCTION=true` (runtime env, `$env/dynamic/public`). The web then never writes the wallet.
3. Release mobile with `wallet-flutter-client.patch` (adds `lib/services/wallet/wallet_service.dart` and its test, changes `StreakTracker`). Checked: `git apply --check`, `dart analyze` (0 errors) and `flutter test` (the new test and `streak_engine_test.dart`, 25 passing) on a scratch copy of `packages/`.
4. Wait until old app versions are gone (a minimum supported version or forced update is the safe way to know).
5. Deploy the rules lock: `firestore-wallet-lock.patch`. `users/{uid}` update refuses any change to `wallet`, `transactionHistory`, `earningsStats`, `giftsReceived`, `giftsSent`, `totalGiftsValue`, `referralCount`, `referralCode`; create only accepts those fields with no coins and no money (exactly what both apps write). Admins keep full access.

### Tests

- Monorepo: `deno check` on the function and `deno test -A supabase/functions/_shared/` (wallet: 12 core, 7 handler, 3 REST client tests). `wallet_emulator_test.ts` runs real transactions, including two concurrent repairs, against the Firestore emulator (`firebase emulators:exec --only firestore --project demo-fluly "deno test -A .../wallet_emulator_test.ts"`).
- Web: `tests/unit/wallet.test.ts` (client, flag, `creditCoins: false`, tracker in function mode). `tests/integration/wallet.test.ts` drives the web client against the **real** function code (imported from the monorepo, `FLULY_FUNCTIONS` to override the path; only the HTTP shell and the signature check are replaced) on the emulator.
- `WALLET_LOCK=1 npm run test:integration` applies `firestore-wallet-lock.patch` to the copy of the current monorepo rules (sets `WALLET_LOCK_PATCHED=1`) and runs the **whole** suite: every other write the apps make to `users/{uid}` keeps working, every coin field write by the owner is refused, Flutter's exact `UserModel.toMap()` create still works, old-style repair and old-style sync are refused, admins can still write. The three client-side repair tests of `streak-repair.test.ts` are skipped in that mode (that path is what the lock forbids), and `progress.test.ts` syncs without the wallet field.

### Risks

- **Locking too early breaks old apps badly**: their streak sync writes the wallet whenever a new day is earned, so the whole transaction is refused and the streak never reaches Firestore (it stays queued on the device), and their repair fails ("The repair window ended or you need more coins."). Hence step 4.
- Between steps 3 and 5, someone using an old and a new app version on the same day can be paid twice for that day (the old app credits it itself). Bounded by the caps.
- A client `set()` of a whole profile with a stale balance is refused after the lock (as with the Premium fields today). Only account creation does that in the current code of both apps.
- Server repairs need `streakState/current`. Flutter could repair from its local cached state when that document did not exist yet; such a repair is now refused.
- The streak itself is still written by the apps (`streakState`, `streakDays`, `streakEvents`), so a person can still forge a long streak or a repair without paying. This closes the coin forgery, not streak forgery.
- One extra function call per streak sync (`streak_claim`).

## `web-tools-card-sources.patch` (Supabase function `web-tools`, new action `libretranslate`, applied 2026-11-30, not deployed)

The word card's LibreTranslate source. libretranslate.com refuses requests without an API key, and a key cannot live in the browser, so the card calls this action.
- **Input** (same headers as the other actions): `{ action: "libretranslate", text (<= 500 chars), source, target }` with language codes. **Output:** `{ translation: string | null, configured: boolean }`. Without `FLULY_WEB_LIBRETRANSLATE_API_KEY` it answers `{ translation: null, configured: false }` (the client then stops asking for the session). Optional `FLULY_WEB_LIBRETRANSLATE_URL` (default `https://libretranslate.com`).
- **Quota:** 300 a day per person, kind `libretranslate` in `web_tool_usage` (429 afterwards, counted only when a key is set).
- **Checked:** `git apply --check` against the monorepo working tree and `deno check` on the patched function pass. Not run against LibreTranslate. Not applied, not deployed. Without it the card works with the other sources.

## `referral-verify-jwt.patch` (`apps/fluly/supabase/config.toml`, applied 2026-11-30)
The `referral` function authenticates the Firebase ID token itself and both apps and the web call it with only `Authorization: Bearer <Firebase token>`. Without a `[functions.referral] verify_jwt = false` entry a plain `supabase functions deploy referral` enables Supabase's JWT check, which rejects that token (`docs/retention_rollout.md` passes `--no-verify-jwt` by hand). The patch adds the entry so the right setting is the default. No client change.

## Applied 2026-11-30 (monorepo working tree, not committed there)

`referral-verify-jwt`, `web-tools-card-sources` and `firestore-admin-notifications` were applied with `git apply` to the monorepo. Checks: `deno check web-tools/index.ts` passes; integration tests 125 passed with the patched rules (`integration rules: rooms-patch + admin notifications`). Deploy (from `apps/fluly`):
`firebase deploy --only firestore:rules --project lingua-flowy` and `supabase functions deploy web-tools --project-ref fygnebqftjanveljuirx`. `referral` needs no redeploy (it is already deployed without the JWT check; the config entry keeps it that way on the next deploy). `web-tools-daily-quiz.patch` is stacked on card-sources and still not applied.
