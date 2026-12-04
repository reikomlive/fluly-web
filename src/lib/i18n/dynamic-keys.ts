// Strings that reach t() through a variable (a label table, a quest, a status), so the key scanner cannot see them at the call site.
// Keep every such string listed here: tests/unit/i18n-keys.test.ts requires a translation for each.
const t = (s: string): string => s;

export const DYNAMIC_KEYS: readonly string[] = [
	// SpeakingPractice (task and feedback texts come from $lib/domain/speaking)
	t('Retell what happened'), t('Give your opinion'), t('Role-play the situation'), t('Repeat a key line'), t('Shadow the speaker'),
	t('Explain the main events or ideas in your own words.'), t('Explain the main events or ideas. Try to use: {words}.'),
	t('What did you find interesting, surprising, useful, or questionable about “{title}”? Explain why.'),
	t('Imagine a friend asks you about “{title}”. Respond naturally, explain the situation, and ask them one related question.'),
	t('Listen, then repeat the line clearly at your own pace.'), t('Listen again, then match the speaker’s rhythm, linking, and emphasis.'),
	t('Gentle'), t('Moderate'), t('Strict'), t('Every mistake'),
	t('Transcript estimate'), t('AI transcript estimate'), t('Transcript match'),
	t('No speech was recognized. Try once more in a quieter place.'),
	t('Good start. Try again and include one highlighted lesson phrase.'), t('Good speaking practice. You connected your answer to the lesson vocabulary.'),
	t('The speech recognizer matched the model phrase closely.'), t('Most of the model phrase appeared in the transcript.'), t('Some words matched. Try the phrase once more.'),
	t('The transcript differs from the model phrase. Try a shorter group.'), t('The speech recognizer did not catch much of the model phrase. Try again or check your microphone.'),
	t('Listen once more and copy one short sound group at a time.'), t('Compare your recognized words with the model line and repeat the missing or changed groups.'),
	// PodcastPractice (the button and dialog title come from practiceLabel)
	t('Listen and understand'), t('Vocabulary'),
	// SettingsView
	t('Light'), t('Dark'), t('Branded Light'), t('Branded Dark'), t('Sepia'), t('Sans-Serif (Modern)'), t('Serif (Classic)'), t('OpenDyslexic'),
	t('Compact'), t('Standard'), t('Large'), t('Extra large'),
	// Smart Lesson Finder mood chips (domain/smart-recommender.ts MOODS), also read by the scoring in English
	t('Challenge me'), t('Something fun'), t('Short & quick'), t('I feel motivated'), t('Easy mode today'), t('Real-world topic'),
	t('Video'), t('Reading'),
	// Tutor profile: the days and specialties come from tables in domain/tutors.ts
	t('Monday'), t('Tuesday'), t('Wednesday'), t('Thursday'), t('Friday'), t('Saturday'), t('Sunday'),
	t('IELTS'), t('Business'), t('Conversation'), t('Grammar'), t('Kids'), t('Exam Prep'),
	// Library, Home and Playlist section titles
	t('Guided courses'), t('Podcasts and audio'), t('Stories'), t('Native videos'), t('More lessons'), t('Community lessons'),
	// The Home's Immersion row and the course rows (domain/facets.ts), whose titles come from a table
	t('Immersion'), t('News'), t('Bites'), t('Grammar Tips'),
	// Home filters (HomeView) and the community preview
	t('Picked for your level & interests'), t('Content type'), t('Level'), t('Difficulty'), t('Genre'), t('Sort'), t('All'), t('Videos'), t('Audio'), t('Text'), t('Newest'), t('Oldest'),
	t('Beginner'), t('Intermediate'), t('Advanced'), t('Science & Knowledge'), t('History'), t('Tech & Innovation'), t('News & Info'), t('Daily Life Vlogs'), t('Travel & Escape'),
	t('True Crime'), t('Cinema & Movies'), t('Arts & Culture'), t('Environment'), t('Learn & Revise'), t('Documentaries'), t('Biographies'), t('Philosophy & Ideas'),
	t('Health & Wellness'), t('Humor'), t('Society'), t('Books & Literature'), t('Music'), t('Fiction & Stories'),
	// The Learn tab row (app layout)
	t('Home'), t('Library'), t('Review'), t('Speak'), t('Practice'), t('Inbox'), t('Community'), t('People'), t('Main'), t('Fluly home'),
	// Progress: streak status and milestone labels
	t('Start a streak'), t('Done for today'), t('Practice today to keep your streak'), t('Protected by a freeze'),
	t('Your streak ended: it can still be restored in the app'), t('Your streak ended'),
	t('Building vocabulary'), t('500-word milestone'), t('1,000-word milestone'), t('2,000-word milestone'), t('4,000-word milestone'), t('8,000-word milestone'),
	// Placement test domains
	t('Vocabulary'), t('Grammar'), t('Reading'), t('Listening'),
	// Journey quests
	t('Learn 60 words this week'), t('7 Day Streak'), t('Earn 100 XP Milestone'),
	t('Tap on new words in lessons and mark them as "Learning" to build your vocabulary bank.'),
	t('Maintain your learning momentum! Complete any activity daily to keep the fire burning.'),
	t('Do any activity like listening, reading, or talking to earn XP and reach this milestone.'),
	// Onboarding level options (LEVEL_OPTIONS)
	t('Newcomer'), t('I know almost nothing – just starting'), t('Elementary'), t('I can handle basic phrases and greetings'), t('Intermediate'), t('I can discuss familiar topics with help'),
	t('Upper Intermediate'), t('I can chat confidently on most topics'), t('Advanced'), t('I can express myself fluently and precisely'), t('Mastery'), t('I understand virtually everything'),
	// Web login panel
	t('Import Your Content'), t('Learn from Netflix, YouTube, or your favorite books.'), t('Instant Definitions'), t('Tap any word for meaning without breaking your flow.'),
	t('80+ African Languages'), t('Plus 27 major global languages. Representation matters.'), t('Smart Flashcards'), t('Intelligent review system that adapts to your memory.'),
	// Games (lobby and duel error texts, level names)
	t('Challenge was declined'), t('Challenge expired'), t('Failed to send challenge.'), t('Failed to accept challenge.'), t('Matchmaking failed.'),
	t('Beginner'), t('This game is not available.'), t('Add some words to your vocabulary first.'),
	// Mastery dashboard (can-do statements, ability names, levels)
	t('You can recognize common words and everyday expressions.'), t('You can recall familiar words without seeing the translation.'), t('You can understand the main idea of a short, familiar text.'),
	t('You can follow connected text about familiar topics.'), t('You can understand short spoken passages at normal speed.'), t('You can understand introductions at normal speed.'),
	t('You can pronounce familiar words and phrases clearly enough to be understood.'), t('You can take part in a short conversation on familiar topics.'),
	t('You can build basic sentences with familiar grammar patterns.'), t('You can complete familiar A1 communication tasks independently.'),
	t('Listening comprehension'), t('Reading comprehension'), t('Recognition vocabulary'), t('Recall vocabulary'), t('Pronunciation'), t('Spoken production'), t('Grammar patterns'), t('Communicative tasks'),
	t('Listening'), t('Reading'), t('Recognition'), t('Recall'), t('Speaking'), t('Grammar'), t('Can-do tasks'),
	// Offline downloads (domain/downloads.ts: menu labels, dialog titles, states and the failure texts Flutter stores in its manifest)
	t('Download'), t('Remove download'), t('Resume download'), t('Manage download'), t('Bulk download'),
	t('Waiting for Wi-Fi'), t('Download paused'), t('Download failed'), t('Download queued'), t('Downloading podcast'), t('Downloading audio'),
	t('Queued'), t('Downloading'), t('Paused'), t('Available offline'), t('Failed'), t('Canceled'),
	t('The publisher audio is unavailable.'), t('This file is larger than the configured storage limit.'), t('The downloaded audio file is empty.'),
	t('The publisher removed this audio.'), t('The publisher blocked this download.'), t('The network transfer failed. You can retry it.'),
	t('Removed automatically to stay within the storage limit.'), t('The completed file is missing. Download it again.'),
	t('There is not enough free space in this browser.')
];
