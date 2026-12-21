import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");

const EXACT_SEMVER = /^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/u;

const NPM_ALIAS = /^npm:.+@([0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?)$/u;

const isAllowedSpec = (spec: string, inCatalog: boolean): boolean => {
  if (spec === "catalog:") return !inCatalog;

  if (spec === "workspace:*") return !inCatalog;

  if (EXACT_SEMVER.test(spec)) return true;

  const alias = NPM_ALIAS.exec(spec);

  return alias !== null;
};

const stripQuotes = (raw: string): string => {
  const trimmed = raw.trim();

  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }

  return trimmed;
};

const parseCatalogEntries = (yaml: string): Array<{ name: string; spec: string; line: number }> => {
  const entries: Array<{ name: string; spec: string; line: number }> = [];
  const lines = yaml.split(/\r?\n/u);
  let inCatalog = false;

  for (const [index, rawLine] of lines.entries()) {
    const trimmed = rawLine.trim();

    if (trimmed === "" || trimmed.startsWith("#")) continue;

    if (!rawLine.startsWith(" ") && !rawLine.startsWith("\t")) {
      inCatalog = trimmed === "catalog:";
      continue;
    }

    if (!inCatalog) continue;

    const match = /^\s+("[^"]+"|'[^']+'|[^:\s]+)\s*:\s*(.+?)\s*$/u.exec(rawLine);

    if (!match) continue;

    const name = stripQuotes(match[1] ?? "");
    const rawSpec = (match[2] ?? "").replace(/\s+#.*$/u, "");
    entries.push({ name, spec: stripQuotes(rawSpec), line: index + 1 });
  }

  return entries;
};

const findWorkspacePackages = (): Array<string> => {
  const files = [join(root, "package.json")];

  for (const group of ["apps", "packages"]) {
    const dir = join(root, group);

    if (!existsSync(dir)) continue;

    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;

      const pkgPath = join(dir, entry.name, "package.json");

      if (existsSync(pkgPath)) files.push(pkgPath);
    }
  }

  const infraPkg = join(root, "infra", "package.json");

  if (existsSync(infraPkg)) files.push(infraPkg);

  return files;
};

const extractDependencyMap = (
  raw: string,
): Array<{ field: string; name: string; spec: string }> => {
  const out: Array<{ field: string; name: string; spec: string }> = [];

  const blockPattern = /"(dependencies|devDependencies|optionalDependencies)"\s*:\s*\{([^}]*)\}/gu;

  const entryPattern = /"([^"]+)"\s*:\s*"([^"]+)"/gu;

  for (const block of raw.matchAll(blockPattern)) {
    const field = block[1] ?? "";
    const body = block[2] ?? "";

    for (const entry of body.matchAll(entryPattern)) {
      out.push({ field, name: entry[1] ?? "", spec: entry[2] ?? "" });
    }
  }

  return out;
};

const violations: Array<string> = [];

const workspaceYamlPath = join(root, "pnpm-workspace.yaml");

const workspaceYaml = readFileSync(workspaceYamlPath, "utf8");

for (const entry of parseCatalogEntries(workspaceYaml)) {
  if (!isAllowedSpec(entry.spec, true)) {
    violations.push(
      `pnpm-workspace.yaml:${entry.line} catalog "${entry.name}" uses non-exact version "${entry.spec}"`,
    );
  }
}

for (const pkgPath of findWorkspacePackages()) {
  const rel = relative(root, pkgPath);
  const raw = readFileSync(pkgPath, "utf8");

  for (const dep of extractDependencyMap(raw)) {
    if (!isAllowedSpec(dep.spec, false)) {
      violations.push(`${rel} ${dep.field}."${dep.name}" uses non-exact version "${dep.spec}"`);
    }
  }
}

if (violations.length > 0) {
  console.error("Non-exact dependency versions found:");

  for (const violation of violations) {
    console.error(`  - ${violation}`);
  }

  process.exit(1);
}

console.log("All catalog and workspace dependency versions are exact.");
