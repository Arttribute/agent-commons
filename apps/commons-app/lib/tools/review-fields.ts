const labels = new Map(Object.entries({
  prompt: "Prompt", requestId: "Request ID", aspectRatio: "Aspect ratio",
  meetingId: "Meeting ID", offset: "Start at character",
  q: "Query", query: "Query", pageSize: "Page size", maxResults: "Max results",
  to: "To", cc: "Cc", bcc: "Bcc", subject: "Subject", body: "Body",
  timeMin: "From", timeMax: "Until", startDateTime: "Start", endDateTime: "End",
  timeZone: "Time zone", summary: "Summary", description: "Description",
  messageId: "Message ID", spreadsheetId: "Spreadsheet ID", range: "Range",
  owner: "Owner", repo: "Repository", title: "Title", channel: "Channel", text: "Message", threadId: "Thread ID", preset: "Design type",
}));

const recipients = ["to", "cc", "bcc"];

// Keep the exact keys for unfamiliar tools and for fields with conflicting
// labels. Show every recipient before a potentially long message body.
export function reviewFields(args: Record<string, unknown>) {
  const label = (key: string) => labels.get(key) ?? key;
  const counts = new Map<string, number>();
  const entries = Object.entries(args);
  for (const [key] of entries) counts.set(label(key), (counts.get(label(key)) ?? 0) + 1);
  const order = (key: string) => recipients.includes(key) ? recipients.indexOf(key) : recipients.length;
  return entries.sort(([a], [b]) => order(a) - order(b)).map(([key, value]) => ({
    key,
    label: counts.get(label(key)) === 1 ? label(key) : key,
    value: typeof value === "string" && value.trim() ? value : JSON.stringify(value, null, 2),
  }));
}
