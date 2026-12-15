import { constants, cpSync, existsSync, linkSync, mkdirSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export function restoreLegacyModelCache(legacyDirectory: string, directory: string) {
  const legacy = join(legacyDirectory, "models");
  const destination = join(directory, "models");
  const migrated = join(legacyDirectory, "models-migrated");
  if (!existsSync(legacy) || existsSync(migrated)) return;

  if (!existsSync(destination)) {
    renameSync(legacy, destination);
    return;
  }

  // A model blob is immutable and named for its content. Link missing blobs
  // so that retaining the old store does not double its disk usage.
  const legacyBlobs = join(legacy, "blobs");
  if (existsSync(legacyBlobs)) {
    const blobs = join(destination, "blobs");
    mkdirSync(blobs, { recursive: true, mode: 0o700 });
    for (const entry of readdirSync(legacyBlobs, { withFileTypes: true })) {
      if (!entry.isFile() || !/^sha256-[a-f0-9]{64}$/.test(entry.name)) continue;
      const source = join(legacyBlobs, entry.name);
      const target = join(blobs, entry.name);
      try {
        linkSync(source, target);
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code === "EEXIST") continue;
        if (!["EXDEV", "ENOSYS", "ENOTSUP", "EPERM"].includes(code ?? "")) throw error;
        cpSync(source, target, { force: false, mode: constants.COPYFILE_FICLONE });
      }
    }
  }

  const legacyManifests = join(legacy, "manifests");
  if (existsSync(legacyManifests)) {
    cpSync(legacyManifests, join(destination, "manifests"), { recursive: true, force: false });
  }
  writeFileSync(migrated, "", { mode: 0o600 });
}
