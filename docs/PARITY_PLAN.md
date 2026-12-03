# Flutter parity plan (2026-11-30)

The owner asked, before launch, for the web to look as good as the Flutter app and to do what it does. Four read-only audits
compared every screen; this file is the work list. Flutter is the source of truth (`/Users/mac/projects/fluly_codebase`).
Rounds run one at a time in this worktree (shared build, test server and locale files).

## Round 1: Home (done)
Header (language circle, level button, words-to-milestone counter, search, menu), change language (the current link is broken:
`/onboarding` redirects back to `/home`), change level sheet, account menu (Leaderboard, Premium, Profile, Settings, Progress,
Journey), "Your week" row, Today plan card (TodayPlanEngine port, `today_plan_lesson_v3` day pin), Today and Week side by side,
filters "Clear" empty state.

## Round 2: Navigation, safety, notifications (done)
- Journey reachable as a tab (LearnNav), own-profile "Journey" row goes to `/journey` (now `/progress`).
- Public profile: Follow/Following, Message (`/inbox?with=uid`), safety menu Block/Unblock + Report
  (`users/{me}.blockedUsers` arrayUnion, `following`/`friends` arrayRemove; `reports` add `{targetId, type:'user', reporterId, reason, timestamp, status:'pending'}`, Flutter `user_service.dart:128-175`).
- Chat: same safety menu in the header, "You blocked this person" replaces the composer; message list opens at and follows the newest message.
- Hide rooms whose host is blocked (`domain/rooms.ts` visibleRooms).
- Notifications: Activity and System tiles in Inbox, Activity screen (50, marks read), System screen, tap routing by type
  (Flutter `screens/nofication/*`). Reads `users/{uid}/notifications`.
- Remove the stale "available in the Fluly app" texts (profile, progress footer).

## Round 3: Library and reader core (done)
- Word colours: unseen words blue, 1..4 yellow to orange, Known no tint (`highlights.ts`, `reader.css`, `tokens.css`).
- Word card: New/1..4/Known rank row with colours and loading state, speaker (TTS), closes after a save, error feedback, pause media while open and resume after.
- Sentence tap seeks / plays; media seek slider and +-10 s.
- Subtitle file loading (`subtitleUrl` SRT/VTT) when there is no transcript.
- My Library: own lessons (`users/{uid}/lessons`): Imported, Saved Stories (AI stories made on the web cannot be found today), Favorite Videos; playlists rename/delete.
- Lesson import dialog (YouTube link, article URL via web-tools `article`, pasted text, media + subtitles) from Library and Home.
  Done without local media upload: on the web Flutter keeps the file as a browser blob (`isLocal`) that is gone after a reload,
  so the web offers YouTube, article and text only.
- Lesson options menu on cards: Favorite, Add to playlist, Share, Publish/Unpublish, Delete (owner).
- Lesson cards: % known bar. Uses the reader's tokenizer and the first 300 distinct words of each catalog lesson
  (`static/catalog/cards/<lang>/words/<id>.json`, fetched per card when on screen, signed-in only).
- Vocabulary: auto-start review when cards are due, "From your lesson" context with audio clip, mastery evidence per answer,
  richer word rows, "Practise again", guest CTA, stat tiles. Not ported: the YouTube "Play context" video dialog in word rows
  (rows play the lesson audio clip or speak the sentence).

## Round 4: Premium and settings
- Premium paywall: plan cards (1 month $9.99, 6 months $19.99, 1 year $44.99), Gumroad checkout links (`getGumroadLink`), benefits
  list, Pro member state, support sheet; fix `/pricing` dead buttons.
- Settings: Learning Experience (native, learning language, correction style), Support & Data (blocked people, report a bug
  -> `bug_reports`, export data), push/reminder hour, analytics toggle (product decision: owner removed the Home checkbox, ask),
  retake onboarding, clear cache.
- Edit profile: photo upload, full searchable language pickers, level format check ("A1 - Newcomer" vs "A1").

## Round 5: Speak
- Persistent call: RoomSession in an app-level store + floating mini player in the (app) layout.
- Rich RoomCard (flag, level, member avatar grid, seat counter, join states), card menu (share to chats, end room, report).
- Tutors tab, TutorCard, create tutor profile, tutor sessions.
- Create room: language list with flags, Unlimited, password only for premium with a 4-digit code (keep hashing).
- Leave confirmation, chat panel beside video on desktop with unread badge, invite to recent chats.

## Round 6: Reader extras and visual polish
Reader tools sheet (auto-mark, captions, appearance in the lesson), sentence view with translation, listening mode, cloze, desktop
media workspace with series sidebar, fullscreen subtitles, completion block, vocab progress banner. Journey quests (icons, chest,
detail dialog, at-risk streak), leaderboard league card and trophies, public profile hero, community and forum cards (avatars,
follow, share), practice share, games visuals (duel timer bar, challenge countdown sheet), quiz visuals, login split layout and
show-password, placement "perfect first lesson", loading skeletons.
