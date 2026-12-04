import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const root = fileURLToPath(new URL("../../", import.meta.url));
const backup = join(root, "deploy/backup/backup-uploads.sh");
const mock = `#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const name = path.basename(process.argv[1]);
const args = process.argv.slice(2);
fs.appendFileSync(process.env.QA_TRACE, JSON.stringify({name, args}) + "\\n");
if (name === "docker") {
  if (process.env.QA_DB_DOWN) {
    console.error("synthetic private diagnostic");
    process.exit(1);
  }
  process.stdout.write(fs.readFileSync(process.env.QA_DB_ROWS));
}
if (name === "crontab" && args[0] !== "-l") {
  fs.copyFileSync(args[0], process.env.QA_CRON);
}
`;

function fixture(t, rows, files = []) {
  const dir = mkdtempSync(join(tmpdir(), "fleetum-backup-coverage-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bin = join(dir, "bin");
  const uploads = join(dir, "uploads");
  const backups = join(dir, "backups");
  const trace = join(dir, "trace.jsonl");
  const dbRows = join(dir, "rows.jsonl");
  const config = join(dir, "backup.env");
  const cron = join(dir, "cron");
  for (const path of [bin, uploads, backups]) mkdirSync(path);
  for (const name of ["curl", "docker", "rclone", "crontab"]) {
    writeFileSync(join(bin, name), mock, { mode: 0o755 });
  }
  for (const file of files) {
    const path = join(uploads, file);
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, "synthetic Fleetum QA file");
  }
  writeFileSync(dbRows, rows.map(row => JSON.stringify(row) + "\n").join(""));
  writeFileSync(trace, "");
  writeFileSync(config, "");
  const env = {
    PATH: bin + ":" + process.env.PATH,
    BACKUP_ENV_FILE: config,
    BACKUP_DIR: backups,
    UPLOADS_DIR: uploads,
    MIN_UPLOADS_BACKUP_BYTES: "1",
    RCLONE_BIN: join(bin, "rclone"),
    OFFSITE_RCLONE_TARGET: "qa-fixture:backups",
    BACKUP_ALERT_WEBHOOK_URL: "https://backup-alerts.example.invalid/fixture",
    QA_TRACE: trace,
    QA_DB_ROWS: dbRows,
    QA_CRON: cron,
    APP_DIR: root,
    LOG_DIR: join(dir, "logs"),
  };
  return {
    run: (args = ["--check-references"], extraEnv = {}) =>
      spawnSync("bash", [backup, ...args], { env: { ...env, ...extraEnv }, encoding: "utf8", timeout: 10000 }),
    installCron: (extraEnv = {}) => spawnSync("bash", [join(root, "deploy/backup/install-cron.sh")], { env: { ...env, ...extraEnv }, encoding: "utf8", timeout: 10000 }),
    calls: () => readFileSync(trace, "utf8").split("\n").filter(Boolean).map(line => JSON.parse(line)),
    scheduled: () => readFileSync(cron, "utf8"),
    artifacts: () => readdirSync(backups),
  };
}

test("scheduled backup reports a missing reference, keeps the copy and skips pruning", (t) => {
  const f = fixture(t, ["tenants/fictitious/missing.pdf"]);
  const result = f.run();
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stderr, /missing=1/);
  const calls = f.calls();
  assert.deepEqual(calls.map(c => c.name), ["docker", "rclone", "curl"]);
  assert.match(calls[0].args.join(" "), /default_transaction_read_only=on/);
  assert.match(calls[0].args.at(-1), /"deletedAt" IS NULL/);
  assert.equal(calls[1].args[0], "copyto");
  assert.doesNotMatch(JSON.stringify(calls[2]), /missing\.pdf|fictitious/);
  assert.equal(f.artifacts().length, 1);
});

test("registered files with canonical and legacy keys pass and retention runs", (t) => {
  const f = fixture(t, ["tenants/first/actual.pdf", "uploads/second/old document.pdf"], ["tenants/first/actual.pdf", "second/old document.pdf"]);
  const result = f.run();
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /registered=2 missing=0 invalid=0 ambiguous=0/);
  assert.deepEqual(f.calls().map(c => [c.name, c.args[0]]), [["docker", "exec"], ["rclone", "copyto"], ["rclone", "delete"], ["rclone", "rmdirs"]]);
});

test("an empty archive passes when there are no registered files", (t) => {
  const f = fixture(t, []);
  const result = f.run();
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /registered=0 missing=0/);
  assert.equal(f.calls().some(c => c.name === "curl"), false);
});

test("missing database verification produces an alert and preserves the archive", (t) => {
  const f = fixture(t, []);
  const result = f.run([], { QA_DB_DOWN: "1" });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.deepEqual(f.calls().map(c => c.name), ["rclone", "rclone", "rclone"]);
  const checked = f.run(["--check-references"], { QA_DB_DOWN: "1" });
  assert.equal(checked.status, 1, checked.stdout + checked.stderr);
  assert.match(checked.stderr, /could not read active local references/);
  assert.doesNotMatch(checked.stderr, /private diagnostic/);
  assert.deepEqual(f.calls().slice(3).map(c => c.name), ["docker", "rclone", "curl"]);
});

test("unsafe and ambiguous registry entries produce counts without exposing keys", (t) => {
  const f = fixture(t, ["../synthetic-private.pdf", "uploads/second/old.pdf"], ["second/old.pdf", "uploads/second/old.pdf"]);
  const result = f.run();
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stderr, /invalid=1 ambiguous=1/);
  assert.doesNotMatch(result.stderr + JSON.stringify(f.calls().at(-1)), /synthetic-private\.pdf|second\/old\.pdf/);
});

test("cron opts in without adding the coverage check to manual backups", (t) => {
  const f = fixture(t, []);
  const result = f.installCron();
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(f.scheduled(), /\/backup-uploads\.sh --check-references >> /);
});

test("managed PostgreSQL uses the configured direct connection and the same coverage check", (t) => {
  const f = fixture(t, ["tenants/first/actual.pdf"], ["tenants/first/actual.pdf"]);
  const url = "postgresql://qa:fixture@database.example.invalid/fleetum_qa";
  const result = f.run(["--check-references"], { PG_DUMP_DATABASE_URL: url });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const [query] = f.calls();
  assert.equal(query.name, "docker");
  assert.equal(query.args[0], "run");
  assert.equal(query.args.at(-1), url);
  assert.match(query.args.join(" "), /default_transaction_read_only=on/);
  assert.doesNotMatch(result.stdout + result.stderr, /postgresql:/);
});

test("protected deploy package includes the backup reference checker with its original bytes", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "fleetum-backup-package-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const workflow = readFileSync(join(root, ".github/workflows/deploy-production.yml"), "utf8");
  const manifestsStep = workflow.split("- name: Upload deployment manifests")[1]
    .split("- name: Pull images, backup, migrate and restart production containers")[0];
  const filters = [...manifestsStep.matchAll(/--(include|exclude) '([^']+)'/g)]
    .flatMap(([, operation, pattern]) => ["--" + operation, pattern]);
  assert.ok(filters.length > 0);
  const shipped = spawnSync("rsync", ["-r", ...filters, root, dir], { encoding: "utf8", timeout: 10000 });
  assert.equal(shipped.status, 0, shipped.stderr || String(shipped.error));
  const relative = "deploy/backup/check-uploads-references.py";
  assert.deepEqual(readFileSync(join(dir, relative)), readFileSync(join(root, relative)));
});

test("cron refuses to activate the scheduled check when the checker is absent", (t) => {
  const f = fixture(t, []);
  const app = mkdtempSync(join(tmpdir(), "fleetum-backup-missing-checker-"));
  t.after(() => rmSync(app, { recursive: true, force: true }));
  for (const relative of ["deploy/backup/backup-postgres.sh", "deploy/backup/backup-uploads.sh", "deploy/scripts/disk-capacity-alert.sh"]) {
    const path = join(app, relative);
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, "#!/usr/bin/env bash\nexit 0\n", { mode: 0o755 });
  }
  const result = f.installCron({ APP_DIR: app });
  assert.equal(result.status, 2, result.stdout + result.stderr);
  assert.match(result.stderr, /check-uploads-references[.]py/);
  assert.deepEqual(f.calls(), []);
});
