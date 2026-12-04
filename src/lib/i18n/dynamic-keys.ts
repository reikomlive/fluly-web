// Strings that reach t() through a variable (a label table, a quest, a status), so the key scanner cannot see them at the call site.
// Keep every such string listed here: tests/unit/i18n-keys.test.ts requires a translation for each.
const t = (s: string): string => s;

export const DYNAMIC_KEYS: readonly string[] = [
	// PodcastPractice (the button and dialog title come from practiceLabel)
	t('Listen and understand'), t('Vocabulary'),
	// SettingsView
	t('Light'), t('Dark'), t('Branded Light'), t('Branded Dark'), t('Sepia'), t('Sans-Serif (Modern)'), t('Serif (Classic)'), t('OpenDyslexic'),
	t('Compact'), t('Standard'), t('Large'), t('Extra large'),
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
	t('Listening'), t('Reading'), t('Recognition'), t('Recall'), t('Speaking'), t('Grammar'), t('Can-do tasks')
];
