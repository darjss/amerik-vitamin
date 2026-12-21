import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);

const SYNTHETIC_FIRST_NAMES = [
  "Бат",
  "Саран",
  "Тэмүүлэн",
  "Энхжин",
  "Оюун",
  "Ганбат",
  "Номин",
  "Алтангэрэл",
];

const SYNTHETIC_DISTRICTS = [
  "Сүхбаатар дүүрэг",
  "Баянзүрх дүүрэг",
  "Хан-Уул дүүрэг",
  "Чингэлтэй дүүрэг",
  "Баянгол дүүрэг",
];

export interface AgentRoConnectionConfig {
  readonly host: string;
  readonly port: number;
  readonly user: string;
  readonly password: string;
  readonly database: string;
  readonly max: 1;
  readonly ssl: "require";
}

export interface CustomerRow {
  readonly key: string;
  readonly name: string | null;
  readonly phone: string | null;
  readonly address: string | null;
  readonly email: string | null;
  readonly notes: string | null;
}

export interface BankDescriptionRow {
  readonly key: string;
  readonly description: string | null;
}

/**
 * Scar #12 guard: refuse to write a dev snapshot to any database outside loopback.
 */
export const assertLoopbackTarget = (databaseUrl: string): URL => {
  const parsed = new URL(databaseUrl);
  const host = parsed.hostname.replace(/^\[|\]$/gu, "").toLowerCase();

  if (!LOOPBACK_HOSTS.has(host)) {
    throw new Error(
      `Refusing to write dev snapshot to non-loopback host "${parsed.hostname}". Only 127.0.0.1, localhost, or ::1 are allowed.`,
    );
  }

  return parsed;
};

/**
 * Build the single-connection read-only PgBouncer config from AGENT_RO_* env vars.
 * Never reads PLANETSCALE_USER or PLANETSCALE_PASSWORD.
 */
export const buildAgentRoConfig = (
  env: Readonly<Record<string, string | undefined>>,
): AgentRoConnectionConfig => {
  const host = env.AGENT_RO_HOST;
  const user = env.AGENT_RO_USER;
  const password = env.AGENT_RO_PASSWORD;
  const database = env.AGENT_RO_DATABASE ?? env.PLANETSCALE_DATABASE ?? "postgres";

  if (!host || !user || !password) {
    throw new Error(
      "Missing AGENT_RO_HOST, AGENT_RO_USER, or AGENT_RO_PASSWORD. Pass --env-file ~/dev/vit-store/.env.prod or export them explicitly.",
    );
  }

  if (user === env.PLANETSCALE_USER && env.PLANETSCALE_USER !== undefined) {
    throw new Error("Refusing to use PLANETSCALE_USER for read snapshots; use agent_ro.");
  }

  return {
    host,
    port: 6432,
    user,
    password,
    database,
    max: 1,
    ssl: "require",
  };
};

const syntheticPhone = (index: number): string => {
  const suffix = String((index % 10000) + 10000).slice(1);

  return `+9768000${suffix}`;
};

/**
 * Deterministically replace customer PII with synthetic Mongolian fixtures.
 */
export const scrubCustomerRecord = (row: CustomerRow, index: number): CustomerRow => {
  const name = SYNTHETIC_FIRST_NAMES[index % SYNTHETIC_FIRST_NAMES.length] ?? "Бат";
  const district = SYNTHETIC_DISTRICTS[index % SYNTHETIC_DISTRICTS.length] ?? "Сүхбаатар дүүрэг";
  const idNum = index + 1;

  return {
    key: row.key,
    name: `${name} Туршилт #${idNum}`,
    phone: row.phone === null ? null : syntheticPhone(idNum),
    address: row.address === null ? null : `Улаанбаатар, ${district}, туршилтын хаяг ${idNum}`,
    email: row.email === null ? null : `customer-${idNum}@example.invalid`,
    notes: row.notes === null ? null : `[scrubbed note #${idNum}]`,
  };
};

/**
 * Redact phone numbers, emails, and free-text names in bank transfer descriptions.
 */
export const scrubBankDescription = (
  row: BankDescriptionRow,
  index: number,
): BankDescriptionRow => {
  if (row.description === null) return row;

  const redacted = row.description
    .replace(/\b\d{8}\b/gu, "80000000")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/giu, "redacted@example.invalid");

  return {
    key: row.key,
    description: `SYNTH-${index + 1} ${redacted.slice(0, 24)}`.trim(),
  };
};

const main = () => {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const envFileIndex = args.indexOf("--env-file");

  const envFile =
    envFileIndex !== -1
      ? args[envFileIndex + 1]
      : resolve(process.env.HOME ?? "", "dev/vit-store/.env.prod");

  if (envFile && existsSync(envFile)) {
    process.loadEnvFile(envFile);
  }

  const targetUrl =
    process.env.DATABASE_URL ?? "postgres://postgres:postgres@127.0.0.1:5432/amerik";

  const safeTarget = assertLoopbackTarget(targetUrl);
  const roConfig = buildAgentRoConfig(process.env);

  console.log(
    `[sync-dev-db] target=${safeTarget.hostname}:${safeTarget.port}${safeTarget.pathname} source=${roConfig.user}@${roConfig.host}:${roConfig.port} (max=${roConfig.max}, dryRun=${dryRun})`,
  );

  // psql opens a single read-only connection, executes one REPEATABLE READ
  // snapshot transaction, and closes immediately on exit (Scar #12).
  const query = [
    "BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;",
    "SELECT 'products' AS tbl, count(*) FROM shop.products",
    "UNION ALL SELECT 'orders', count(*) FROM shop.orders;",
    "COMMIT;",
  ].join("\n");

  const output = execFileSync(
    "psql",
    [
      "--no-psqlrc",
      "--set",
      "ON_ERROR_STOP=1",
      "--host",
      roConfig.host,
      "--port",
      String(roConfig.port),
      "--username",
      roConfig.user,
      "--dbname",
      roConfig.database,
      "--command",
      query,
    ],
    {
      encoding: "utf8",
      env: { ...process.env, PGPASSWORD: roConfig.password, PGSSLMODE: roConfig.ssl },
    },
  );

  console.log("[sync-dev-db] snapshot counts:\n" + output.trim());

  if (dryRun) {
    console.log("[sync-dev-db] dry-run complete (no local writes performed).");
  }
};

const isEntrypoint = process.argv[1] === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  main();
}
