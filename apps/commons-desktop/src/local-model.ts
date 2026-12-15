import { createHash } from "node:crypto";
import { accessSync, constants, createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, unlinkSync } from "node:fs";
import { basename, delimiter, join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import type { LocalModelStatus } from "@agent-commons/desktop-contract";
import { assertReviewedModelDigest } from "./reviewed-model-digests";
import { restoreLegacyModelCache } from "./local-model-storage";
import windowsCpuRuntime from "./ollama-windows-cpu-runtime.json";
import { installPinnedFilesFromRemoteZip } from "./ranged-runtime-zip";

const execFileAsync = promisify(execFile);
const OLLAMA_VERSION = "0.34.3";
export const OLLAMA_ORIGIN = "http://127.0.0.1:11434";

type InstalledModel = { name: string; digest?: string };
type OllamaExecutable = { path: string; runtimeRoot?: string };
type PullProgress = (status: string, progress?: number) => void;

export function findInstalledModel(models: InstalledModel[], model: string) {
  return models.find((entry) => entry.name === model || entry.name === `${model}:latest`);
}

type RuntimeAsset = {
  name: string;
  sha256: string;
  size: number;
};

const RUNTIME_ASSETS: Partial<Record<NodeJS.Platform, Partial<Record<string, RuntimeAsset>>>> = {
  darwin: {
    arm64: { name: "ollama-darwin.tgz", sha256: "2c45865f94bce0d4d1d2567603dd2fdacaf375585220a175aa4800105193d36e", size: 158_600_511 },
    x64: { name: "ollama-darwin.tgz", sha256: "2c45865f94bce0d4d1d2567603dd2fdacaf375585220a175aa4800105193d36e", size: 158_600_511 },
  },
  win32: {
    arm64: { name: "ollama-windows-arm64.zip", sha256: "8e4433f7cd9d183ddeaaac120d4162ddb8287aba31c4ecd0b690d40d50d81269", size: 208_117_571 },
    x64: { name: "ollama-windows-amd64.zip", sha256: "306ce9e81e3491d147f558e60d7a389499f244d10f71859c6e4e899241d1b4ae", size: 1_460_962_639 },
  },
  linux: {
    arm64: { name: "ollama-linux-arm64.tar.zst", sha256: "cb1d3c178d48b302dbe42b4fb0ce25ef6282e02eac25496cfc07f5333e2264dd", size: 1_550_067_813 },
    x64: { name: "ollama-linux-amd64.tar.zst", sha256: "e83a089fd0cd2f79ee2933cca2085846a2065f497adbc6467c402177c68423f9", size: 1_427_391_999 },
  },
};

function executableName() {
  return process.platform === "win32" ? "ollama.exe" : "ollama";
}

function canExecute(path: string) {
  try {
    accessSync(path, process.platform === "win32" ? constants.F_OK : constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function findFile(root: string, name: string, depth = 4): string | undefined {
  if (!existsSync(root) || depth < 0) return undefined;
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const path = join(root, entry.name);
    if (entry.isFile() && entry.name.toLowerCase() === name.toLowerCase()) return path;
    if (entry.isDirectory()) {
      const nested = findFile(path, name, depth - 1);
      if (nested) return nested;
    }
  }
  return undefined;
}

function systemCandidates() {
  const fromPath = (process.env.PATH ?? "")
    .split(delimiter)
    .filter(Boolean)
    .map((directory) => join(directory, executableName()));
  const values = [
    process.env.COMMONS_DESKTOP_OLLAMA_PATH,
    "/opt/homebrew/bin/ollama",
    "/usr/local/bin/ollama",
    "/usr/bin/ollama",
    "/Applications/Ollama.app/Contents/Resources/ollama",
    process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, "Programs", "Ollama", "ollama.exe") : undefined,
    ...fromPath,
  ];
  return values.filter((value): value is string => Boolean(value));
}

function releaseUrl(asset: string) {
  return `https://github.com/ollama/ollama/releases/download/v${OLLAMA_VERSION}/${asset}`;
}

/** NVIDIA drivers install nvidia-smi; without it the CUDA libraries cannot run. */
async function hasNvidiaGpu() {
  try {
    const { stdout } = await execFileAsync("nvidia-smi", ["-L"], { timeout: 5_000, windowsHide: true });
    return /GPU \d+:/.test(stdout);
  } catch {
    return false;
  }
}

export class LocalModelManager {
  private status: LocalModelStatus = { state: "checking", label: "Checking local AI" };
  private readonly lifecycle = new AbortController();
  private readonly downloads = new Map<string, { promise: Promise<void>; listeners: Set<PullProgress> }>();
  private preparation?: { model: string; promise: Promise<InstalledModel> };
  private startup?: Promise<void>;
  private server?: ChildProcess;

  constructor(
    private readonly directory: string,
    private readonly legacyDirectory: string,
    private readonly onStatus: (status: LocalModelStatus) => void,
  ) {}

  ownsServer(endpoint = OLLAMA_ORIGIN) {
    try {
      const url = new URL(endpoint);
      return Boolean(this.server && !this.server.killed && this.server.exitCode === null && !this.server.signalCode)
        && url.protocol === "http:" && ["127.0.0.1", "localhost"].includes(url.hostname)
        && url.port === "11434" && url.pathname === "/" && !url.search
        && !url.username && !url.password;
    } catch { return false; }
  }

  currentStatus() {
    return { ...this.status };
  }

  prepare(model: string): Promise<InstalledModel> {
    if (this.preparation) {
      const pending = this.preparation;
      return pending.model === model ? pending.promise : pending.promise.catch(() => undefined).then(() => this.prepare(model));
    }
    const promise = this.prepareOnce(model).catch((error) => {
      throw this.reportError(error);
    }).finally(() => { this.preparation = undefined; });
    this.preparation = { model, promise };
    return promise;
  }

  stop() {
    this.lifecycle.abort(new Error("The local account changed."));
    if (this.server && !this.server.killed) this.server.kill();
    this.server = undefined;
  }

  private update(status: LocalModelStatus) {
    if (this.lifecycle.signal.aborted) return;
    this.status = status;
    this.onStatus({ ...status });
  }

  private reportError(error: unknown) {
    const message = error instanceof Error ? error.message : "Local AI could not be prepared";
    const label = /no space left|not enough space|disk full/i.test(message)
      ? "Agent Commons needs about 5 GB of free space to prepare Local AI on this computer."
      : message;
    this.update({ state: "error", label });
    return new Error(label, { cause: error });
  }

  private async ensureServer() {
    this.lifecycle.signal.throwIfAborted();
    this.startup ??= this.ensureServerOnce().catch((error) => {
      throw this.reportError(error);
    }).finally(() => { this.startup = undefined; });
    return this.startup;
  }

  private async ensureServerOnce() {
    if (await this.serverReady()) return;
    this.lifecycle.signal.throwIfAborted();
    if (this.ownsServer()) return;
    const executable = this.findInstalledRuntime() ?? {
      path: await this.installRuntime(),
      runtimeRoot: join(this.directory, "runtime", OLLAMA_VERSION),
    };
    this.lifecycle.signal.throwIfAborted();
    restoreLegacyModelCache(this.legacyDirectory, this.directory);
    await this.startServer(executable);
    if (!this.preparation) this.update({ state: "ready", label: "Local model server ready", progress: 1 });
  }

  private async prepareOnce(model: string) {
    this.update({ state: "checking", label: "Checking local AI" });
    let selected = findInstalledModel(await this.listModels(), model);
    if (!selected) {
      this.update({ state: "downloading-model", label: "Downloading the private local model", progress: 0 });
      await this.pullModel(OLLAMA_ORIGIN, model, (status, progress) => {
        this.update({ state: "downloading-model", label: `Preparing local AI · ${status}`, progress });
      });
      selected = findInstalledModel(await this.listModels(), model);
      if (!selected) {
        throw new Error("The local model download did not complete. Try again from Local settings.");
      }
    }
    assertReviewedModelDigest(model, selected.digest);
    this.update({ state: "ready", label: "Local AI ready", progress: 1 });
    return selected;
  }

  private async serverReady() {
    try {
      const response = await fetch(`${OLLAMA_ORIGIN}/api/tags`, {
        redirect: "error",
        signal: AbortSignal.any([this.lifecycle.signal, AbortSignal.timeout(1_500)]),
      });
      await response.body?.cancel();
      return response.ok;
    } catch {
      return false;
    }
  }

  async listModels(endpoint = OLLAMA_ORIGIN): Promise<InstalledModel[]> {
    if (endpoint === OLLAMA_ORIGIN) await this.ensureServer();
    const response = await fetch(`${endpoint}/api/tags`, {
      redirect: "error",
      signal: AbortSignal.any([this.lifecycle.signal, AbortSignal.timeout(5_000)]),
    });
    if (!response.ok) throw new Error(`Local model server returned ${response.status}`);
    const payload = (await response.json()) as { models?: Array<{ name?: string; model?: string; digest?: string }> };
    return (payload.models ?? [])
      .map((item) => ({ name: item.name ?? item.model ?? "", digest: item.digest }))
      .filter((item) => Boolean(item.name));
  }

  private findInstalledRuntime(): OllamaExecutable | undefined {
    for (const directory of [this.directory, this.legacyDirectory]) {
      const runtimeRoot = join(directory, "runtime", OLLAMA_VERSION);
      const path = findFile(runtimeRoot, executableName());
      if (path && canExecute(path)) return { path, runtimeRoot };
    }
    const path = systemCandidates().find(canExecute);
    if (path) return { path };
  }

  private async installRuntime() {
    const asset = RUNTIME_ASSETS[process.platform]?.[process.arch];
    if (!asset) throw new Error(`Automatic local AI setup is not available for ${process.platform}/${process.arch}`);
    const downloads = join(this.directory, "downloads");
    const runtimeDirectory = join(this.directory, "runtime", OLLAMA_VERSION);
    // The Windows archive is 1.46 GB, and 1.42 GB of it is CUDA libraries that
    // only run on NVIDIA GPUs. Elsewhere, fetch just the CPU and Vulkan files
    // (36 MB) so Local AI is ready sooner.
    if (process.platform === "win32" && process.arch === "x64" &&
        windowsCpuRuntime.version === OLLAMA_VERSION && !(await hasNvidiaGpu())) {
      try {
        this.update({ state: "downloading-runtime", label: "Downloading local AI runtime", progress: 0 });
        await installPinnedFilesFromRemoteZip({
          url: releaseUrl(windowsCpuRuntime.asset),
          archiveSize: windowsCpuRuntime.archiveSize,
          files: windowsCpuRuntime.files,
          destination: runtimeDirectory,
          onProgress: (progress) => this.update({ state: "downloading-runtime", label: "Downloading local AI runtime", progress }),
        });
        const executable = findFile(runtimeDirectory, executableName());
        if (executable) return executable;
      } catch {
        // Some networks strip Range requests or interrupt them. The full
        // archive below is verified against its pinned hash instead.
      }
    }
    mkdirSync(downloads, { recursive: true });
    mkdirSync(runtimeDirectory, { recursive: true });
    const archive = join(downloads, asset.name);
    if (!existsSync(archive) || !(await this.matchesHash(archive, asset.sha256))) {
      await this.downloadAsset(asset, archive);
    }

    this.update({ state: "starting", label: "Installing local AI runtime" });
    if (process.platform === "linux") {
      await execFileAsync("tar", ["--zstd", "-xf", archive, "-C", runtimeDirectory], { timeout: 15 * 60_000 });
    } else {
      await execFileAsync("tar", ["-xf", archive, "-C", runtimeDirectory], { timeout: 15 * 60_000 });
    }
    const executable = findFile(runtimeDirectory, executableName());
    if (!executable) throw new Error("The verified local AI runtime did not contain an Ollama executable");
    if (process.platform !== "win32") await execFileAsync("chmod", ["755", executable]);
    try {
      unlinkSync(archive);
    } catch {
      // The runtime is ready; antivirus scanners can briefly hold the archive
      // open on Windows, so cleanup must not make setup fail.
    }
    return executable;
  }

  private async matchesHash(path: string, expected: string) {
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
    return hash.digest("hex") === expected;
  }

  private async downloadAsset(asset: RuntimeAsset, destination: string) {
    this.update({ state: "downloading-runtime", label: "Downloading local AI runtime", progress: 0 });
    const response = await fetch(
      releaseUrl(asset.name),
      { headers: { "User-Agent": "Agent-Commons-Desktop" }, signal: AbortSignal.any([this.lifecycle.signal, AbortSignal.timeout(30 * 60_000)]) },
    );
    if (!response.ok || !response.body) throw new Error(`Could not download local AI runtime (${response.status})`);
    const temporary = `${destination}.part`;
    const hash = createHash("sha256");
    let received = 0;
    let lastUpdate = 0;
    const meter = new Transform({
      transform: (chunk, _encoding, callback) => {
        const bytes = chunk as Buffer;
        received += bytes.length;
        hash.update(bytes);
        const timestamp = Date.now();
        if (timestamp - lastUpdate > 250) {
          lastUpdate = timestamp;
          this.update({
            state: "downloading-runtime",
            label: "Downloading local AI runtime",
            progress: Math.min(received / asset.size, 1),
          });
        }
        callback(null, bytes);
      },
    });
    await pipeline(Readable.fromWeb(response.body as never), meter, createWriteStream(temporary, { mode: 0o600 }));
    const actual = hash.digest("hex");
    if (actual !== asset.sha256) throw new Error(`Local AI runtime integrity check failed for ${basename(destination)}`);
    renameSync(temporary, destination);
  }

  private async startServer({ path, runtimeRoot }: OllamaExecutable) {
    this.update({ state: "starting", label: "Starting local AI" });
    const models = join(this.directory, "models");
    const server = spawn(path, ["serve"], {
      env: {
        ...process.env,
        ...(runtimeRoot ? {
          PATH: [join(runtimeRoot, "bin"), process.env.PATH].filter(Boolean).join(delimiter),
          LD_LIBRARY_PATH: [join(runtimeRoot, "lib", "ollama"), process.env.LD_LIBRARY_PATH].filter(Boolean).join(":"),
        } : {}),
        OLLAMA_HOST: "127.0.0.1:11434",
        ...(runtimeRoot || existsSync(models) ? { OLLAMA_MODELS: models } : {}),
        OLLAMA_NO_CLOUD: "1",
        // llama.cpp's multi-prompt cache otherwise defaults to up to 8 GiB.
        // Keep app-owned inference within a modest host-memory budget.
        LLAMA_ARG_CACHE_RAM: process.env.LLAMA_ARG_CACHE_RAM ?? "256",
        OLLAMA_MAX_LOADED_MODELS: process.env.OLLAMA_MAX_LOADED_MODELS ?? "1",
        OLLAMA_NUM_PARALLEL: process.env.OLLAMA_NUM_PARALLEL ?? "1",
      },
      stdio: "ignore",
      windowsHide: true,
    });
    this.server = server;
    let spawnError: Error | undefined;
    server.on("error", (error) => { spawnError = error; });
    try {
      for (let attempt = 0; attempt < 90; attempt += 1) {
        if (await this.serverReady()) return;
        if (spawnError) throw new Error(`Could not start the local model server: ${spawnError.message}`);
        if (server.exitCode !== null || server.signalCode !== null) break;
        await delay(1_000, undefined, { signal: this.lifecycle.signal });
      }
      throw new Error("The local model server did not start on port 11434.");
    } catch (error) {
      if (!server.killed) server.kill();
      if (this.server === server) this.server = undefined;
      throw error;
    }
  }

  pullModel(endpoint: string, model: string, onProgress: PullProgress) {
    const key = JSON.stringify([endpoint, model]);
    let download = this.downloads.get(key);
    if (!download) {
      const listeners = new Set<PullProgress>();
      const promise = this.pullModelOnce(endpoint, model, (status, progress) => {
        for (const listener of listeners) listener(status, progress);
      }).finally(() => { this.downloads.delete(key); });
      download = { promise, listeners };
      this.downloads.set(key, download);
    }
    download.listeners.add(onProgress);
    return download.promise;
  }

  private async pullModelOnce(endpoint: string, model: string, onProgress: PullProgress) {
    if (endpoint === OLLAMA_ORIGIN) await this.ensureServer();
    const response = await fetch(`${endpoint}/api/pull`, {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: model, stream: true }),
      signal: AbortSignal.any([this.lifecycle.signal, AbortSignal.timeout(60 * 60_000)]),
    });
    if (!response.ok) {
      const detail = await response.text();
      throw new Error(`Could not download the local model (${response.status}): ${detail.slice(0, 300)}`);
    }
    if (!response.body) throw new Error("The model server returned no download stream.");
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let completed = false;
    const consume = (line: string) => {
      if (!line.trim()) return;
      const event = JSON.parse(line) as { status?: string; completed?: number; total?: number; error?: string };
      if (event.error) throw new Error(event.error);
      if (event.status === "success") completed = true;
      onProgress(event.status || "Downloading", event.total && event.completed !== undefined ? Math.min(event.completed / event.total, 1) : undefined);
    };
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) consume(line);
      }
      consume(buffer + decoder.decode());
      if (!completed) throw new Error("The model download ended before Ollama confirmed it was ready.");
    } finally {
      await reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
  }
}
