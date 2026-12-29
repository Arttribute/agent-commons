/**
 * Every place the website sends someone to the documentation. The docs tests
 * check that each page and heading exists, so a renamed heading fails there
 * and not in front of a developer.
 */
export const DOCS_URL = "https://docs.agentcommons.io/docs";

export const docs = {
  quickstart: "/quickstart",
  assistants: "/ai-agents",
  api: "/api",
  sdk: "/sdk",
  cli: "/cli",

  models: "/models",
  ownKey: "/models#models-that-need-your-own-key",
  chat: "/models/chat",
  chatSettings: "/models/chat#settings",
  chatFunctions: "/models/chat#call-your-own-functions",
  chatFormat: "/models/chat#get-structured-data",
  images: "/models/media#image-models",
  video: "/models/media#video-models",
  music: "/models/media#music-models",
  mediaRequest: "/models/media#the-request",
  speech: "/models/voice#read-text-aloud",
  transcription: "/models/voice#transcribe-a-recording",
  voice: "/models/voice",
  live: "/guides/realtime",
  presence: "/guides/presence",
  liveOptions: "/guides/realtime#options",
  liveInterrupt: "/guides/realtime#interruptions",
  checks: "/models/checks",
  checkQuestions: "/models/checks#write-questions-that-work",

  agents: "/guides/agents",
  agentInstructions: "/guides/agents#instructions",
  agentModels: "/guides/agents#models",
  agentKey: "/guides/agents#bring-your-own-key",
  agentTools: "/guides/agents#tools",
  heartbeat: "/guides/agents#heartbeat",
  runtimes: "/guides/agents#runtimes",
  agentActivity: "/guides/observability#what-an-agent-did",
  skills: "/guides/skills",
  memory: "/guides/memory",
  discovery: "/guides/a2a#make-an-agent-discoverable",
  computers: "/guides/computers",
  computerSize: "/guides/computers#sizing",
  knowledge: "/guides/knowledge",
  agentAccess: "/guides/knowledge#agent-access",
  agentVoice: "/guides/agents#voice",
  tasks: "/guides/tasks",
  storage: "/guides/storage",
  storagePrice: "/guides/storage#space-and-price",

  keys: "/authentication",
  keyAccess: "/authentication#what-a-key-may-do",
  keySafety: "/authentication#keep-keys-safe",

  logs: "/guides/observability",
  trends: "/guides/observability#watch-the-trend",
  errors: "/errors#codes",
  retries: "/errors#retries",
  people: "/guides/scaling#tell-people-apart",
  limits: "/guides/scaling#limits",
  limitMeaning: "/guides/scaling#what-each-limit-means",
  limitSize: "/guides/scaling#how-many-people-is-that",
  growth: "/guides/scaling#limits-that-grow",
  refused: "/guides/scaling#when-a-call-is-turned-away",
  budget: "/guides/scaling#stay-in-control",

  projects: "/guides/workspaces#projects",
  workspaces: "/guides/workspaces",
  roles: "/guides/workspaces#roles",
  invite: "/guides/workspaces#invite-people",
  whoPays: "/guides/workspaces#who-pays",
  move: "/guides/workspaces#move-a-project",
  handover: "/guides/handover",
  handOver: "/guides/handover#3-hand-it-over",
  appCredits: "/guides/app-credits",
  appCreditsSetup: "/guides/app-credits#set-them-up",
  appCreditsUse: "/guides/app-credits#say-who-a-call-is-for",
  appCreditsOut: "/guides/app-credits#when-someone-runs-out",
  billing: "/guides/scaling#pay-as-you-go",
  topup: "/guides/scaling#automatic-top-up",
} as const;

export type DocsTopic = keyof typeof docs;
export const docsUrl = (topic: DocsTopic) => DOCS_URL + docs[topic];
