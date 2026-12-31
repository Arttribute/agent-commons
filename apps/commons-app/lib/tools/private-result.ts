type Row = Record<string, unknown>;

function rows(value: unknown): Row[] {
  return Array.isArray(value) ? value.filter((item): item is Row =>
    !!item && typeof item === "object" && !Array.isArray(item),
  ) : [];
}

function text(value: unknown) {
  return typeof value === "string" ? value : "";
}

function eventTime(value: unknown) {
  const time = value as Row | undefined;
  return text(time?.dateTime) || text(time?.date);
}

/** Plain text only. Keep provider identifiers, addresses and links in the
 * optional details instead of expanding them with the first preview. */
export function privateResultSummary(title: string, data: unknown): string | undefined {
  if (!data || typeof data !== "object" || Array.isArray(data)) return;
  const result = data as Row;
  switch (title.toLowerCase()) {
    case "generate image":
    case "generate video":
      return text(result.requestId) ? `Request ID\n${text(result.requestId)}\n\nUse Check generation to retrieve the result.` : undefined;
    case "check generation":
      return [text(result.status), text(result.outputUrl)].filter(Boolean).join("\n\n") || undefined;
    case "recent meetings":
      return rows(result.meetings).map(item =>
        [text(item.title), text(item.date), text(item.status), text(item.mode), text(item.id)].filter(Boolean).join("\n")
      ).join("\n\n") || "No meetings found for this connection.";
    case "join and transcribe":
    case "message everyone":
    case "cancel scheduled invite":
    case "leave meeting":
      return [text(result.message), text(result.joinAt), text(result.botId)].filter(Boolean).join("\n");
    case "read transcript":
      return [text(result.transcript) || text(result.message),
        typeof result.nextOffset === "number" ? `Continue at character ${result.nextOffset}.` : ""].filter(Boolean).join("\n\n");
    case "gmail: search messages": {
      const count = rows(result.messages).length;
      if (!count && result.resultSizeEstimate !== 0) return;
      return `${count} ${count === 1 ? "message" : "messages"} returned.`;
    }
    case "gmail: get message": {
      const subject = rows(result.headers).find((h) => text(h.name).toLowerCase() === "subject");
      return [text(subject?.value), text(result.text)].filter(Boolean).join("\n\n") || undefined;
    }
    case "google drive: search files": {
      if (!Array.isArray(result.files)) return;
      if (!result.files.length) return "No matching files.";
      return rows(result.files).map((file) => text(file.name)).filter(Boolean).join("\n") || undefined;
    }
    case "google sheets: get values": {
      if (!Array.isArray(result.values)) return;
      const values = result.values.filter(Array.isArray).map((row) =>
        row.map((cell) => ["number", "boolean", "string"].includes(typeof cell) ? String(cell) : "").join("  ·  "),
      );
      return [text(result.range), ...values].filter(Boolean).join("\n") || undefined;
    }
    case "google calendar: list events":
    case "google calendar: list calendars": {
      if (!Array.isArray(result.items)) return;
      if (!result.items.length) return "No matching entries.";
      return rows(result.items).map((entry) => {
        const interval = [eventTime(entry.start), eventTime(entry.end)].filter(Boolean).join(" – ");
        return [text(entry.summary), interval].filter(Boolean).join("\n");
      }).filter(Boolean).join("\n\n") || undefined;
    }
  }
}

export function privateResult(title: string, data: unknown) {
  const clip = (value: string) => value.length > 12000 ? value.slice(0, 12000) + "\n… (truncated)" : value;
  const summary = privateResultSummary(title, data);
  return { summary: summary && clip(summary), details: clip(JSON.stringify(data, null, 2) ?? "") };
}
