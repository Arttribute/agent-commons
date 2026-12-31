const GOOGLE_SCOPES: Record<string, string> = {
  "gmail.readonly": "Read your email",
  "gmail.send": "Send email as you",
  "gmail.compose": "Draft and send email as you",
  "gmail.modify": "Read, organize, and send your email",
  "gmail.labels": "Manage your email labels",
  "meetings.space.settings": "See and edit settings for your Google Meet calls",
  "meetings.space.created": "Create and manage Google Meet rooms created here",
  "meetings.space.readonly": "Read meeting records, transcripts and links to smart notes",
  "calendar": "See and edit your calendar",
  "calendar.readonly": "See your calendar",
  "calendar.events.owned": "See, create, change and delete events on calendars you own",
  "calendar.events.owned.readonly": "See events on calendars you own",
  "calendar.events": "See and edit your calendar events",
  "calendar.events.readonly": "See your calendar events",
  "drive": "See and edit all your Drive files",
  "drive.file": "See and edit files you open with Agent Commons",
  "drive.metadata.readonly": "See file names and metadata across your Drive",
  "calendar.calendarlist.readonly": "List your calendars",
  "drive.readonly": "See your Drive files",
  "documents": "See and edit your Google Docs",
  "documents.readonly": "See your Google Docs",
  "spreadsheets": "See and edit your Google Sheets",
  "spreadsheets.readonly": "See your Google Sheets",
  "presentations": "See and edit your Google Slides",
  "userinfo.email": "See your email address",
  "userinfo.profile": "See your basic profile",
};

/** Plain-language text for an OAuth scope, with a readable fallback. */
export function describeOAuthScope(scope: string) {
  if (scope === "user:read:user") return "Identify your Zoom account";
  if (scope === "meeting:write:meeting") return "Schedule Zoom meetings as host";
  if (scope === "meeting:read:meeting") return "Read your Zoom meeting details";
  if (scope === "cloud_recording:read:meeting_transcript") return "Read available Zoom meeting transcripts";
  if (scope === "User.Read") return "Identify your Microsoft account";
  if (scope === "offline_access") return "Refresh access while you are away";
  if (scope === "Calendars.ReadWrite") return "Read and edit your Microsoft calendars";
  if (scope === "OnlineMeetings.Read") return "Read details of your Teams meetings";
  if (scope === "OnlineMeetingTranscript.Read.All") return "Read Teams transcripts you can access";
  if (scope === "channels:read") return "View public Slack channel names and IDs";
  if (scope === "chat:write") return "Post messages as the Slack bot in channels it has joined";
  if (scope === "profile:read") return "Read your Canva profile";
  if (scope === "design:meta:read") return "Find Canva designs and read their details";
  if (scope === "design:content:write") return "Create and edit Canva designs";
  if (scope === "tweet.read") return "Read posts visible to your X account";
  if (scope === "tweet.write") return "Publish posts on X";
  if (scope === "users.read") return "Read X profile information";
  if (scope === "offline.access") return "Refresh access while you are away";
  if (scope === "read:user") return "Read your GitHub profile";
  if (scope === "repo") return "Read and write public and private GitHub repositories, issues and pull requests";
  if (scope === "user:email") return "View your GitHub email addresses";
  if (scope === "oauth") return "Connect your HubSpot account";
  if (scope === "crm.objects.contacts.read") return "Read CRM contacts and notes";
  if (scope === "crm.objects.contacts.write") return "Create and update CRM contacts and notes";
  if (scope === "openid") return "Confirm who you are";
  if (scope === "email") return "See your email address";
  if (scope === "profile") return "See your basic profile";
  const google = /^https:\/\/www\.googleapis\.com\/auth\/(.+)$/.exec(scope)?.[1];
  if (google) return GOOGLE_SCOPES[google] ?? `Use ${google.replace(/[._]/g, " ")}`;
  const tail = scope.split(/[/:]/).filter(Boolean).at(-1) ?? scope;
  const readable = tail.replace(/[._-]+/g, " ").trim();
  return readable.charAt(0).toUpperCase() + readable.slice(1);
}
