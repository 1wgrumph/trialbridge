import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { skillPolicy, type LoadedSkill, type SkillId, type SkillManifest } from "./contract.ts";

type ErrorCode =
  | "DIGEST_MISMATCH" | "TOOL_NOT_ALLOWED" | "ID_MISMATCH" | "VERSION_INVALID"
  | "VERSION_UNAPPROVED" | "MISSING" | "CONFLICT" | "UNLISTED" | "UNKNOWN_SKILL";

export class SkillLoadError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, id: string) {
    super(`${code}: ${id}`);
    this.name = "SkillLoadError";
    this.code = code;
  }
}

const semver = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[a-zA-Z-][a-zA-Z0-9-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][a-zA-Z0-9-]*))*)?(?:\+[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*)?$/;

function requirePath(path: string, id: string, kind: "directory" | "file"): void {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (kind === "directory" ? !stat?.isDirectory() : !stat?.isFile()) {
    throw new SkillLoadError("MISSING", id);
  }
}

function frontmatterField(header: string, field: string): string {
  const lines = [...header.matchAll(new RegExp(`^${field}:[ \\t]*(.*)$`, "gm"))];
  return lines.length === 1 ? lines[0][1].trim() : "";
}

export function loadSkills({ root, manifest }: { root: string; manifest: SkillManifest }) {
  const locked = new Map(manifest.skills.map((entry) => [entry.id, entry]));
  if (locked.size !== manifest.skills.length) throw new SkillLoadError("CONFLICT", "manifest");
  for (const { id, version } of locked.values()) {
    if (!Object.hasOwn(skillPolicy, id)) throw new SkillLoadError("UNKNOWN_SKILL", id);
    if (!semver.test(version)) throw new SkillLoadError("VERSION_INVALID", id);
  }

  const loaded = new Map<string, LoadedSkill>();
  // The fixture candidate has no package root until the first producer contributes a skill.
  if (locked.size || lstatSync(root, { throwIfNoEntry: false })) {
    requirePath(root, "skills", "directory");
    const ids = new Set<string>();
    const packages = readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() || entry.isSymbolicLink())
      .map((entry) => {
        const folder = join(root, entry.name);
        requirePath(folder, entry.name, "directory");
        const file = join(folder, "SKILL.md");
        requirePath(file, entry.name, "file");
        const bytes = readFileSync(file);
        const instructions = bytes.toString("utf8");
        const header = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(instructions)?.[1] ?? "";
        const id = frontmatterField(header, "id");
        if (id && ids.has(id)) throw new SkillLoadError("CONFLICT", id);
        ids.add(id);
        return { name: entry.name, folder, bytes, instructions, id, header };
      });

    for (const { name, folder, bytes, instructions, id, header } of packages) {
      const entry = locked.get(name as SkillId);
      if (!entry) throw new SkillLoadError("UNLISTED", name);
      if (id !== entry.id) throw new SkillLoadError("ID_MISMATCH", entry.id);
      const version = frontmatterField(header, "version");
      if (!semver.test(version)) throw new SkillLoadError("VERSION_INVALID", id);
      if (version !== entry.version) throw new SkillLoadError("VERSION_UNAPPROVED", id);

      const toolList = /^\[(.*)\]$/.exec(frontmatterField(header, "tools"));
      const tools = toolList?.[1].split(",").map((tool) => tool.trim()) ?? [];
      const approved = new Set<string>(entry.tools);
      const allowed = new Set<string>(skillPolicy[entry.id].tools);
      if (tools.length !== approved.size || new Set(tools).size !== tools.length ||
          tools.some((tool) => !allowed.has(tool) || !approved.has(tool))) {
        throw new SkillLoadError("TOOL_NOT_ALLOWED", id);
      }
      const sha256 = createHash("sha256").update(bytes).digest("hex");
      if (sha256 !== entry.sha256) throw new SkillLoadError("DIGEST_MISMATCH", id);
      requirePath(join(folder, "schema.ts"), id, "file");
      requirePath(join(folder, "examples.json"), id, "file");
      loaded.set(id, Object.freeze({ ...entry, tools: Object.freeze([...entry.tools]), instructions }));
    }
  }

  for (const id of locked.keys()) {
    if (!loaded.has(id)) throw new SkillLoadError("MISSING", id);
  }

  return {
    require(id: string, version: string): LoadedSkill {
      const skill = loaded.get(id);
      if (!skill) throw new SkillLoadError("UNKNOWN_SKILL", id);
      if (skill.version !== version) throw new SkillLoadError("VERSION_UNAPPROVED", id);
      return skill;
    },
  };
}
