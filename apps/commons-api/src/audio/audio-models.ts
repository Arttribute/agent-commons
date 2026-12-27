export const DEFAULT_TRANSCRIPTION_MODEL = 'gpt-transcribe';
/** What OpenAI charges for a minute of audio. */
export const TRANSCRIPTION_USD_PER_MINUTE = 0.0045;

/** OpenAI switches the earlier models off on 26 February 2027. */
const replaced = ['gpt-4o-mini-transcribe', 'gpt-4o-transcribe', 'whisper-1'];
export const TRANSCRIPTION_MODELS = [DEFAULT_TRANSCRIPTION_MODEL, ...replaced];

/** Apps and agents that name an earlier model keep working. */
export const transcriptionModel = (name?: string | null) =>
  !name || replaced.includes(name) ? DEFAULT_TRANSCRIPTION_MODEL : name;
