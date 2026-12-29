import { API_URL, type CatalogModel } from "@/lib/catalog";
import type { Sample } from "../code";

/**
 * Code for one call, ready to paste. The playground fills in what is on screen,
 * and the catalog uses the same function with its own examples, so there is one
 * place to keep right.
 */
const KEY = "AGENT_COMMONS_API_KEY";
const pretty = (value: unknown) => JSON.stringify(value, null, 2);
const indent = (text: string, by: string) => text.split("\n").map((line, i) => (i ? by + line : line)).join("\n");
/** Single quotes end a shell string, so close it, add one, and open it again. */
const shell = (value: unknown) => `'${pretty(value).replaceAll("'", "'\\''")}'`;

/** JSON, written the way a person would in each language. */
function js(value: unknown): string {
  return pretty(value).replace(/^(\s*)"([A-Za-z_$][\w$]*)":/gm, "$1$2:");
}
function py(value: unknown): string {
  return pretty(value).replace(/\btrue\b/g, (hit, at, all) => outside(all, at) ? "True" : hit)
    .replace(/\bfalse\b/g, (hit, at, all) => outside(all, at) ? "False" : hit)
    .replace(/\bnull\b/g, (hit, at, all) => outside(all, at) ? "None" : hit);
}
/** Whether a position in JSON text is outside every string. */
function outside(text: string, at: number) {
  let quoted = false;
  for (let i = text.lastIndexOf("\n", at) + 1; i < at; i += 1) {
    if (text[i] === "\\") i += 1;
    else if (text[i] === '"') quoted = !quoted;
  }
  return !quoted;
}
const args = (body: Record<string, unknown>, by = "    ") =>
  Object.entries(body).map(([name, value]) => `${by}${name}=${indent(py(value), by)},`).join("\n");

const curl = (path: string, body: unknown, more = "") =>
  `curl ${API_URL}${path} \\\n  -H "Authorization: Bearer $${KEY}" \\\n  -H "Content-Type: application/json" \\\n  -d ${shell(body)}${more}`;

export type ChatBody = { model: string; messages: unknown[]; stream?: boolean } & Record<string, unknown>;

export function chatSamples(body: ChatBody): Sample[] {
  const { stream, ...rest } = body;
  const jsBody = stream ? { ...rest, stream: true } : rest;
  return [
    {
      id: "js", label: "JavaScript", language: "typescript",
      code: `import OpenAI from "openai";\n\nconst client = new OpenAI({\n  baseURL: "${API_URL}/v1",\n  apiKey: process.env.${KEY},\n});\n\n` + (stream
        ? `const stream = await client.chat.completions.create(${js(jsBody)});\n\nfor await (const part of stream) {\n  process.stdout.write(part.choices[0]?.delta?.content ?? "");\n}`
        : `const answer = await client.chat.completions.create(${js(jsBody)});\n\nconsole.log(answer.choices[0].message.content);`),
    },
    {
      id: "python", label: "Python", language: "python",
      code: `import os\nfrom openai import OpenAI\n\nclient = OpenAI(\n    base_url="${API_URL}/v1",\n    api_key=os.environ["${KEY}"],\n)\n\n` + (stream
        ? `stream = client.chat.completions.create(\n${args(jsBody)}\n)\n\nfor part in stream:\n    if part.choices:\n        print(part.choices[0].delta.content or "", end="")`
        : `answer = client.chat.completions.create(\n${args(jsBody)}\n)\n\nprint(answer.choices[0].message.content)`),
    },
    { id: "curl", label: "cURL", language: "bash", code: curl("/v1/chat/completions", stream ? { ...rest, stream: true } : rest) },
  ];
}

const sdk = `import { CommonsClient } from "@agent-commons/sdk";\n\nconst commons = new CommonsClient({\n  apiKey: process.env.${KEY},\n});\n`;
const python = (path: string, body: unknown, after: string) =>
  `import os, requests\n\nresponse = requests.post(\n    "${API_URL}${path}",\n    headers={"Authorization": f"Bearer {os.environ['${KEY}']}"},\n    json=${indent(py(body), "    ")},\n)\nresponse.raise_for_status()\n${after}`;

export type MediaBody = { model: string; prompt: string } & Record<string, unknown>;

export function mediaSamples(body: MediaBody): Sample[] {
  return [
    {
      id: "js", label: "JavaScript", language: "typescript",
      code: `${sdk}\nlet { data: job } = await commons.runtime.createMedia(${js(body)});\n\nwhile (job.status === "working") {\n  await new Promise((done) => setTimeout(done, 3000));\n  ({ data: job } = await commons.runtime.mediaStatus(job.id));\n}\nif (job.status === "failed") throw new Error(job.error?.message);\n\n// The file is private to your project.\nconst file = await commons.storage.download(job.outputId);`,
    },
    {
      id: "python", label: "Python", language: "python",
      code: `import os, time, requests\n\napi = requests.Session()\napi.headers["Authorization"] = f"Bearer {os.environ['${KEY}']}"\nurl = "${API_URL}/v1"\n\njob = api.post(f"{url}/runtime/media", json=${indent(py(body), "")}).json()["data"]\n\nwhile job["status"] == "working":\n    time.sleep(3)\n    job = api.get(f"{url}/runtime/media/{job['id']}").json()["data"]\n\n# The file is private to your project.\nfile = api.get(f"{url}/storage/objects/{job['outputId']}")\nopen("output", "wb").write(file.content)`,
    },
    {
      id: "curl", label: "cURL", language: "bash",
      code: `${curl("/v1/runtime/media", body)}\n\n# Ask again with the id you get back until status is "ready"\ncurl ${API_URL}/v1/runtime/media/JOB_ID \\\n  -H "Authorization: Bearer $${KEY}"\n\n# Then fetch the file by its outputId\ncurl ${API_URL}/v1/storage/objects/OUTPUT_ID \\\n  -H "Authorization: Bearer $${KEY}" -o output`,
    },
  ];
}

export function speechSamples(body: { voice: string; text: string } & Record<string, unknown>): Sample[] {
  const file = body.voice.startsWith("fast-") ? `speech.${body.format ?? "mp3"}` : "speech.wav";
  return [
    { id: "js", label: "JavaScript", language: "typescript", code: `import { writeFile } from "node:fs/promises";\n${sdk}\nconst audio = await commons.runtime.speech(${js(body)});\n\nawait writeFile("${file}", audio);` },
    { id: "python", label: "Python", language: "python", code: python("/v1/runtime/speech", body, `open("${file}", "wb").write(response.content)`) },
    { id: "curl", label: "cURL", language: "bash", code: curl("/v1/runtime/speech", body, ` \\\n  -o ${file}`) },
  ];
}

export function transcriptionSamples(body: { model: string; language?: string }): Sample[] {
  const extra = Object.entries(body).filter(([, value]) => value);
  return [
    { id: "js", label: "JavaScript", language: "typescript", code: `import { openAsBlob } from "node:fs";\n${sdk}\nconst { data } = await commons.audio.transcribe(\n  { name: "recording.mp3", data: await openAsBlob("recording.mp3") },\n  ${indent(js(Object.fromEntries(extra)), "  ")},\n);\n\nconsole.log(data.text);` },
    { id: "python", label: "Python", language: "python", code: `import os, requests\n\nresponse = requests.post(\n    "${API_URL}/v1/audio/transcriptions",\n    headers={"Authorization": f"Bearer {os.environ['${KEY}']}"},\n    files={"file": open("recording.mp3", "rb")},\n    data=${indent(py(Object.fromEntries(extra)), "    ")},\n)\nprint(response.json()["data"]["text"])` },
    { id: "curl", label: "cURL", language: "bash", code: `curl ${API_URL}/v1/audio/transcriptions \\\n  -H "Authorization: Bearer $${KEY}" \\\n  -F file=@recording.mp3${extra.map(([name, value]) => ` \\\n  -F ${name}=${value}`).join("")}` },
  ];
}

export function checkSamples(body: { input: string; questions: { name: string; instructions: string }[] }): Sample[] {
  return [
    { id: "js", label: "JavaScript", language: "typescript", code: `${sdk}\nconst { data } = await commons.runtime.decide(${js(body)});\n\nconsole.log(data.probabilities);` },
    { id: "python", label: "Python", language: "python", code: python("/v1/runtime/decisions", body, `print(response.json()["data"]["probabilities"])`) },
    { id: "curl", label: "cURL", language: "bash", code: curl("/v1/runtime/decisions", body) },
  ];
}

export function liveSamples(body: Record<string, unknown>): Sample[] {
  return [
    {
      id: "server", label: "Your server", language: "typescript",
      code: `${sdk}\n// The browser sends its offer here. Your key never leaves the server.\nexport async function POST(request: Request) {\n  const { sdp, channel } = await request.json();\n  const { data } = await commons.realtime.start({\n    sdp,\n    channel,\n${indent(js(body).slice(2, -2), "  ").replace(/^/, "  ")},\n  });\n  return Response.json(data);\n}`,
    },
    {
      id: "browser", label: "Browser", language: "typescript",
      code: `import { Presence } from "@agent-commons/sdk/presence";\nimport { startLiveCall } from "@agent-commons/sdk/realtime";\n\nconst call = await startLiveCall({\n  connect: async (offer, signal) => {\n    const response = await fetch("/api/call", {\n      method: "POST",\n      headers: { "Content-Type": "application/json" },\n      body: JSON.stringify(offer),\n      signal,\n    });\n    return response.json();\n  },\n});\n\nconst presence = new Presence();\nconst stop = presence.follow(call);\npresence.subscribe(() => console.log(presence.get()));\ncall.on("ended", stop);\ncall.on("caption", ({ who, text }) => console.log(who, text));`,
    },
  ];
}

export function agentSamples(agentId: string, message: string): Sample[] {
  const body = { agentId, messages: [{ role: "user", content: message }] };
  return [
    { id: "js", label: "JavaScript", language: "typescript", code: `${sdk}\nfor await (const event of commons.agents.stream(${js(body)})) {\n  if (event.type === "token") process.stdout.write(event.content ?? "");\n}` },
    { id: "python", label: "Python", language: "python", code: python("/v1/agents/run", body, "print(response.json())") },
    { id: "curl", label: "cURL", language: "bash", code: curl("/v1/agents/run", body) },
  ];
}

export function storageSamples(): Sample[] {
  return [
    { id: "js", label: "JavaScript", language: "typescript", code: `import { randomUUID } from "node:crypto";\nimport { openAsBlob } from "node:fs";\n${sdk}\n// You choose the ID, so a retry never makes a second copy.\nconst id = randomUUID();\nawait commons.storage.upload(id, await openAsBlob("photo.png", { type: "image/png" }));\n\nconst { data } = await commons.storage.list();\nconst file = await commons.storage.download(id);\nawait commons.storage.remove(id);` },
    { id: "python", label: "Python", language: "python", code: `import os, uuid, requests\n\napi = requests.Session()\napi.headers["Authorization"] = f"Bearer {os.environ['${KEY}']}"\nurl = "${API_URL}/v1/storage/objects"\n\n# You choose the ID, so a retry never makes a second copy.\nfile_id = str(uuid.uuid4())\napi.post(f"{url}/{file_id}", files={"file": ("photo.png", open("photo.png", "rb"), "image/png")})\n\nprint(api.get(url).json()["data"]["items"])\nphoto = api.get(f"{url}/{file_id}").content\napi.delete(f"{url}/{file_id}")` },
    { id: "curl", label: "cURL", language: "bash", code: `ID=$(uuidgen | tr A-Z a-z)\n\ncurl ${API_URL}/v1/storage/objects/$ID \\\n  -H "Authorization: Bearer $${KEY}" \\\n  -F "file=@photo.png;type=image/png"\n\ncurl ${API_URL}/v1/storage/objects \\\n  -H "Authorization: Bearer $${KEY}"` },
  ];
}

export function computerSamples(agentId: string, command: string): Sample[] {
  return [
    { id: "js", label: "JavaScript", language: "typescript", code: `${sdk}\nconst agentId = ${JSON.stringify(agentId)};\n\nawait commons.agents.wakeComputer(agentId);\nconst result = await commons.agents.execComputer(agentId, { command: ${JSON.stringify(command)} });\nconsole.log(result);\n\n// You pay by the minute while it is awake.\nawait commons.agents.sleepComputer(agentId);` },
    { id: "curl", label: "cURL", language: "bash", code: `${curl(`/v1/agents/${agentId}/computer/exec`, { command })}` },
  ];
}

/** An example for a model's own page, with settings that suit its kind. */
export function modelSamples(model: CatalogModel): Sample[] {
  switch (model.kind) {
    case "image":
      return mediaSamples({ model: model.id, prompt: "A lighthouse at dawn, painted in soft watercolor", maxCostUsd: 1 });
    case "video":
      return mediaSamples({ model: model.id, prompt: "Waves roll past a lighthouse at dawn, slow aerial shot", maxCostUsd: 5 });
    case "music":
      return mediaSamples({ model: model.id, prompt: "Warm acoustic guitar with light percussion, unhurried", maxCostUsd: 1 });
    case "speech":
      return model.voices
        ? speechSamples({ voice: model.voices[0], text: "Welcome back. You have three new messages." })
        : mediaSamples({ model: model.id, prompt: "Welcome back. You have three new messages.", maxCostUsd: 1 });
    case "transcription":
      return transcriptionSamples({ model: model.id });
    case "live":
      return liveSamples({ model: model.id, instructions: "You are a friendly receptionist. Keep replies short." });
    case "decisions":
      return checkSamples({ input: "My card was charged twice, please fix this today.", questions: [{ name: "billing", instructions: "Is this about a payment?" }, { name: "urgent", instructions: "Does the person need help soon?" }] });
    default:
      return chatSamples({ model: model.id, messages: [{ role: "user", content: "Explain recursion to a ten year old in two sentences." }] });
  }
}
