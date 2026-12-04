// The storage names Flutter Web uses for offline audio (services/audio/offline_audio_service_web.dart). Both apps run on one origin, so the web
// app reads and writes the same IndexedDB database and the same SharedPreferences keys. Kept in a file of its own: the lesson page imports it.
export const SETTINGS_KEY = 'offline_audio_settings_v2';
export const MANIFEST_KEY = 'offline_audio_web_manifest_v1';
export const DB_NAME = 'fluly_offline_audio_v1';
export const STORE_NAME = 'audio';
