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
- Premium paywall (done, 9088c2c): plan cards (1 month $9.99, 6 months $19.99, 1 year $44.99), Gumroad checkout links (`getGumroadLink`), benefits
  list, Pro member state, support sheet; fix `/pricing` dead buttons.
- Settings (done, b29427f f0209cb; analytics toggle done, ccbef53; clear cache (done, 7abc9b5)): Learning Experience (native, learning language, correction style), Support & Data (blocked people, report a bug
  -> `bug_reports`, export data), push/reminder hour, analytics toggle (product decision: owner removed the Home checkbox, ask),
  retake onboarding, clear cache.
- Edit profile (done, 5838191 web, 98b7d8e server; `practice-upload` kind `profile` deploy pending): photo upload, full searchable language pickers, level format check ("A1 - Newcomer" vs "A1"). The profile suggestion card now offers the photo too.

## Round 5: Speak
- Persistent call (done, 31715bf): RoomSession in an app-level store + floating mini player in the (app) layout.
- Rich RoomCard (flag, level, member avatar grid, seat counter, join states), card menu (share to chats, end room, report) (done, 3a5bd2b).
- Tutors tab, TutorCard, create tutor profile, tutor sessions (done, d7068a8 e9b2ae9).
- Create room: language list with flags, Unlimited, password only for premium with a 4-digit code (keep hashing) (done, bc61a3e).
- Leave confirmation (done, 6ab7c78), chat panel beside video on desktop with unread badge (done, 47e50af), invite to recent chats (done, 2ceae2a).

## Round 6: Reader extras and visual polish
Reader: tools sheet with auto-mark, captions and appearance in the lesson (done, 45ff4de appearance and sheet, e629ccf auto-mark, f7f8a1d captions; the
voice choice of Flutter's settings sheet is skipped: the web has no voice selection), sentence view with translation (already at parity, aa7ce66; Restart
Sentence added in f0b2414), listening mode (done, 711f299), cloze (done, 02bd929; the practice nudge links to /practice instead of Flutter's
dialog), desktop media workspace with series sidebar (done, 96ac9f0; video lessons only, audio keeps the normal layout), fullscreen subtitles (done,
f7f8a1d), completion block (done, 05ae526), vocab progress banner (done, b0ca561). Visual polish: Journey quests (icons, chest,
detail dialog, at-risk streak) (done, f529ed7), leaderboard league card and trophies (done, 95260a2), public profile hero (done, b42c03d); community and forum cards (avatars, follow, lesson share) (done, 91dd71a; Flutter's forum share icon is inert, so forum posts have Follow only),
practice share (done, 88b9c59), games visuals (duel timer bar, challenge sheet with avatar, pulse and error-colored Decline, now also on the Game Hub) (done, c5bc40a),
quiz visuals (done, 122aa20); login split layout and show-password (done, 4f86203), placement "perfect first lesson" (done, d0f0443), loading skeletons (done, 6a679e4; Speak was the only list still showing Loading text where Flutter has shimmers).

## Round 7: gaps found by the second audit (2026-12-04)
Three read-only audits compared Flutter with the web again and listed what Rounds 1 to 6 do not. Ordered by value to a learner.
Flutter paths are under `packages/shared_ui/lib` unless written in full.

### A. High value
1. Lesson speaking practice (done, 14ca9b3 web, 6cce9a5 server; server action written, deploy pending) (L). `screens/speaking/content_speaking_practice_screen.dart`, tasks from
   `packages/learning_core/lib/src/speaking/content_speaking_builder.dart` (retell, opinion, roleplay, repeat, shadow); TTS model sentence,
   speech to text, feedback JSON from `services/speaking/speaking_feedback_service.dart` (needs a server endpoint: web-tools
   `speaking-feedback`, keep the local fallback). Writes `users/{uid}/contentSpeakingAttempts`, `todaySpeakingPracticesCompleted` and
   `lastSpeakingPracticeDate`, mastery `spokenProduction`, streak `pronunciationPractice`. Entry points: reader tools "AI practice",
   completion "Speak about this lesson", Today plan speaking step (today it goes to `/speak`, so the step can never complete on the web).
2. Podcast practice (done, 87fe940). `screens/podcast/podcast_practice_button.dart` + `packages/learning_core/lib/src/podcast/podcast_study_builder.dart`:
   approved comprehension checks, else practice checks, else 3 transcript cloze checks; clip playback gates the answers; mastery
   `firstAttemptOnly`. Button in the reader header for podcasts.
3. Push alerts and daily reminder (in progress): Settings switches, "Stay on track" prompt on Home, SW push, remove-push on sign out.
4. Games entry and fallback words (done, f8a563d). Speak feed "Must-Play Games" row + incoming challenge sheet
   (`games_lib/game_hub/widgets/challlenge_overlay.dart`); Word Duel and Lingua Squash fall back to recent lesson words, then a built-in
   list, instead of "Add some words to your vocabulary first."
5. Lesson search (done, b95de94). Library page search; below 5 local hits query `lessons` by `title_lower` prefix for system authors
   (`screens/discover/library_search_delegate.dart:110-170`).
6. Inbox recommended partners (done, bcc0801). `screens/inbox/widgets/inbox_recommended_partners_section.dart`: top 5 by recommendation score,
   "Complete your profile" card, links to `/people`; header group_add icon.
7. Public profile content (done, 5459026). `screens/people/profile_details_screen.dart`: location, About Me, Languages (native + learns with
   level), References, Online/New badges, Lessons stat.
8. Activity heartbeat (done, b0dbcf4). `services/logger/activity_heartbeat.dart`: `users/{uid}` lastActiveAt/tzOffsetMinutes/appLocale and
   `users/{uid}/activeDays/{date}` opens; feeds retention and reminder timing.
9. Email login (done, da0a4a0). Terms & Privacy agreement line, Reset Password dialog with its own email field, "SIGN UP" offer when no account.

### B. Medium value
10. (done, 1498d9d edee26b 62ef49d 6312817) Offline audio downloads (L). Flutter Web has IndexedDB downloads (`services/audio/offline_audio_service_web.dart`): lesson menu
    download/remove with progress, bulk podcast download, download manager sheet (storage limit, auto cleanup), Downloads playlist,
    reader plays the stored blob.
11. (done: e83574a ed73a2d d9ce264; Deep Analysis and the AI fallback b2b8192, server action `lesson-analysis` written bb68171 18a9268 in the monorepo, deploy pending) Smart Lesson Finder FAB on Home (M-L). `screens/home/widgets/overlays/smart_fab/*`: moods/topics, local scoring, AI only when
    scores are thin (server side), tips. Pronunciation nudge snackbar.
12. (done, d700156 b62755a 6f25803 166c323 79b00e2) Recommended "See all" screen (M), series episodes sheet from Home cards (M), genre rows and Guided level tabs on Home (M/S).
13. (done, b3c2112) Share a lesson to recent chats (S): reuse the Send to sheet from `features/inbox/SharedLessonCard.svelte`.
14. (done, c0cc57f) Speak feed sections (M): practice preview and people preview between rooms; "{Language} suggestions" header.
15. (done, c91ca70) Profile suggestion card (M). `widgets/contextual_profile_prompt.dart` + `services/profile/profile_prompt_policy.dart` limits.
16. (done, b2b8192; server action `rewrite` written bb68171 18a9268, deploy pending) AI Rewrite of a lesson to a level (M), server-side; 2 per day free (`rewriteUsageCount`, `lastRewriteDate`).

### C. Small
17. (done, 95369e9) "My Practice" on the own profile lists only my voice notes, empty state "Record a voice note".
18. (done, 631641b) Practice partner preference sheet in People (writes `practicePartnerGenderPreference`).
19. (done, 0c4b322) "Go live" in the chat composer and live stories bar opens Create room directly (`/speak?create=1`).
20. (done, 03e9eeb) Live-call limit: "Support Live Chat" dialog with "Upgrade to Pro" instead of "Unable to join room."
21. (done, 0a9d440) Progress "Sessions this week" x/4 days chip with weekday dots.
22. (done, 2e43b55) Online/offline banner in the app layout.
23. (done, 70248fa) Admin link in LearnNav for admins.
24. (done, 3950f7f) "Download the app" button on Home for mobile browsers; `?tab=practice` deep link maps to `/speak`.
25. (done, b2b8192; server action `explain-word` written bb68171 18a9268, deploy pending) AI word explanation in the word card (low; on Flutter Web only reachable from the fullscreen card).

Not gaps: mobile-only reader overlays, Tatoeba playlists, review prompt, update prompts, app badge, Snapstack export.
