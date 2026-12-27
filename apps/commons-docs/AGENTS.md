# Writing these docs

- Write for a developer who wants working code, and for the assistant helping them.
- Lead with a complete example that runs with a project key alone. Name the key `AGENT_COMMONS_API_KEY`.
- Use plain words, short sentences and sentence case. No em dashes.
- Take names, limits and prices from the code. Use `<ModelTable>` instead of typing a model list.
- Show prices as people pay them. Do not explain how they are set.
- Give every new page a line in `content/docs/meta.json` and a `description`, which `llms.txt` shows.
- Put a component in `lib/markdown.ts` when you add one, so the Markdown version still reads well.
