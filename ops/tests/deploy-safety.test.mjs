import assert from "node:assert/strict";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const safeDeploySource = resolve(repositoryRoot, "deploy/scripts/safe-production-deploy.sh");
const rollbackSource = resolve(repositoryRoot, "deploy/scripts/rollback-production.sh");
const healthCheckSource = resolve(repositoryRoot, "deploy/scripts/check-production-health.sh");
const releaseSha = "b".repeat(40);
const previousSha = "a".repeat(40);
const previousBackendDigest = "a".repeat(64);
const previousFrontendDigest = "e".repeat(64);
const previousBackendImageId = `sha256:${"1".repeat(64)}`;
const previousFrontendImageId = `sha256:${"2".repeat(64)}`;

test("manual rollback defaults to the public production readiness endpoint", () => {
  const rollback = readFileSync(rollbackSource, "utf8");
  assert.match(rollback, /HEALTH_URL="\$\{HEALTH_URL:-https:\/\/api\.fleetum\.it\/api\/ready\}"/);
  assert.doesNotMatch(rollback, /HEALTH_URL="\$\{HEALTH_URL:-http:\/\/127\.0\.0\.1:4000/);
});

const writeExecutable = (path, contents) => {
  writeFileSync(path, contents, { mode: 0o755 });
  chmodSync(path, 0o755);
};

const createFixture = () => {
  const root = mkdtempSync(join(tmpdir(), "fleetum-deploy-safety-"));
  const appDir = join(root, "app");
  const scriptsDir = join(appDir, "deploy/scripts");
  const backupDir = join(appDir, "deploy/backup");
  const binDir = join(root, "bin");

  mkdirSync(scriptsDir, { recursive: true });
  mkdirSync(backupDir, { recursive: true });
  mkdirSync(binDir, { recursive: true });
  copyFileSync(safeDeploySource, join(scriptsDir, "safe-production-deploy.sh"));
  copyFileSync(rollbackSource, join(scriptsDir, "rollback-production.sh"));
  copyFileSync(healthCheckSource, join(scriptsDir, "check-production-health.sh"));
  chmodSync(join(scriptsDir, "safe-production-deploy.sh"), 0o755);
  chmodSync(join(scriptsDir, "rollback-production.sh"), 0o755);
  chmodSync(join(scriptsDir, "check-production-health.sh"), 0o755);
  writeExecutable(join(backupDir, "backup-postgres.sh"), "#!/usr/bin/env bash\nexit 0\n");
  writeExecutable(join(backupDir, "backup-uploads.sh"), "#!/usr/bin/env bash\nexit 0\n");
  writeFileSync(join(appDir, "docker-compose.prod.yml"), "services: {}\n");
  writeFileSync(join(root, "compose.env"), "TEST_ONLY=true\n");

  writeExecutable(
    join(binDir, "docker"),
    `#!/usr/bin/env bash
set -u
printf '%s|backend=%s|frontend=%s\\n' "$*" "\${FLEETUM_BACKEND_IMAGE:-}" "\${FLEETUM_FRONTEND_IMAGE:-}" >> "$COMMAND_LOG"
if [ "\${1:-}" = ps ]; then
  [ "\${ACTIVE_SHARED_INGRESS:-false}" != true ] || printf 'synthetic-gateway\\n'
  exit 0
fi
if [ "\${1:-}" = network ]; then
  printf '%s\\n' "$SYNTHETIC_NETWORK"
  exit 0
fi
if [ "\${1:-}" = "inspect" ]; then
  container="\${!#}"
  if [[ "$3" == *NetworkSettings* ]]; then
    [ "\${ACTIVE_SHARED_INGRESS:-false}" != true ] || printf 'shared\\n'
    exit 0
  fi
  if [ "$3" = '{{.Image}}' ]; then
    if [ "$container" = fleetum_backend ]; then
      printf '${previousBackendImageId}\\n'
    else
      printf '${previousFrontendImageId}\\n'
    fi
  elif [ "\${PREVIOUS_TAG_LATEST:-false}" = true ]; then
    if [ "$container" = fleetum_backend ]; then
      printf 'ghcr.io/silviomasuccio6/fleetum-backend:latest\\n'
    else
      printf 'ghcr.io/silviomasuccio6/fleetum-frontend:latest\\n'
    fi
  elif [ "$container" = fleetum_backend ]; then
    printf 'ghcr.io/silviomasuccio6/fleetum-backend:${previousSha}\\n'
  else
    printf 'ghcr.io/silviomasuccio6/fleetum-frontend:${previousSha}\\n'
  fi
  exit 0
fi
if [ "\${1:-}" = image ] && [ "\${2:-}" = inspect ]; then
  image_ref="\${!#}"
  if [ "$image_ref" = '${previousBackendImageId}' ] || [ "$image_ref" = '${previousFrontendImageId}' ]; then
    repository=ghcr.io/silviomasuccio6/fleetum-backend
    digest='${previousBackendDigest}'
    if [ "$image_ref" = '${previousFrontendImageId}' ]; then
      repository=ghcr.io/silviomasuccio6/fleetum-frontend
      digest='${previousFrontendDigest}'
    fi
    digest_mode="\${PREVIOUS_DIGEST_MODE:-valid}"
    if [ "\${PREVIOUS_DIGEST_ROLE:-backend}" = frontend ] && [ "$image_ref" = '${previousBackendImageId}' ]; then
      digest_mode=valid
    fi
    case "$digest_mode" in
      missing) exit 0 ;;
      foreign) printf 'ghcr.io/unrelated/image@sha256:%s\\n' "$digest" ;;
      invalid) printf '%s@sha256:invalid\\n' "$repository" ;;
      malformed) printf '%s@sha256:invalid@sha256:%s\\n' "$repository" "$digest" ;;
      ambiguous) printf '%s@sha256:%s\\n%s@sha256:%s\\n' "$repository" "$digest" "$repository" '${"3".repeat(64)}' ;;
      duplicate) printf '%s@sha256:%s\\n%s@sha256:%s\\n' "$repository" "$digest" "$repository" "$digest" ;;
      *) printf '%s@sha256:%s\\n' "$repository" "$digest" ;;
    esac
    exit 0
  fi
  case "$image_ref" in
    'ghcr.io/silviomasuccio6/fleetum-backend@sha256:${previousBackendDigest}')
      if [ "\${MISMATCH_PREVIOUS_DIGEST_ID:-false}" = true ]; then
        printf 'sha256:${"4".repeat(64)}\\n'
      else
        printf '${previousBackendImageId}\\n'
      fi
      exit 0 ;;
    'ghcr.io/silviomasuccio6/fleetum-frontend@sha256:${previousFrontendDigest}')
      printf '${previousFrontendImageId}\\n'; exit 0 ;;
  esac
  image_kind=frontend
  case "$image_ref" in
    *fleetum-backend*) image_kind=backend ;;
  esac
  image_variant=release
  if [ "\${MISMATCH_IMAGE_ID:-false}" = true ]; then
    case "$image_ref" in
      *@sha256:*) image_variant=digest ;;
    esac
  fi
  printf 'sha256:%s-%s\\n' "$image_kind" "$image_variant"
  exit 0
fi
case " $* " in
  *" up -d --no-build "*)
    restart_attempt=1
    if [ -f "$RESTART_ATTEMPT_FILE" ]; then
      restart_attempt=$(( $(cat "$RESTART_ATTEMPT_FILE") + 1 ))
    fi
    printf '%s\n' "$restart_attempt" > "$RESTART_ATTEMPT_FILE"
    if [ "$restart_attempt" -eq 1 ] && [ "\${FAIL_INITIAL_RESTART:-true}" = "true" ]; then
      exit 42
    fi
    if [ "$restart_attempt" -gt 1 ] && [ "\${FAIL_ROLLBACK_RESTART:-false}" = "true" ]; then
      exit 43
    fi
    ;;
esac
exit 0
`
  );
  writeExecutable(
    join(binDir, "df"),
    "#!/usr/bin/env bash\nprintf 'Filesystem 1024-blocks Used Available Capacity Mounted on\\nmock 104857600 1024 104856576 1%% /\\n'\n"
  );
  writeExecutable(
    join(binDir, "curl"),
    `#!/usr/bin/env bash
attempt=1
if [ -f "$CURL_ATTEMPT_FILE" ]; then
  attempt=$(( $(cat "$CURL_ATTEMPT_FILE") + 1 ))
fi
printf '%s\n' "$attempt" > "$CURL_ATTEMPT_FILE"
if [ "$attempt" -eq 1 ] && [ "\${CURL_FAIL_FIRST:-false}" = "true" ]; then
  exit 22
fi
url="\${!#}"
if [ -n "\${CURL_FAIL_MATCH:-}" ]; then
  case "$url" in
    *"$CURL_FAIL_MATCH"*)
      if [ ! -f "$CURL_FAILED_MATCH_FILE" ]; then
        : > "$CURL_FAILED_MATCH_FILE"
        exit 22
      fi
      ;;
  esac
fi
case "$url" in
  */robots.txt) printf 'Sitemap: https://fleetum.it/sitemap.xml\n' ;;
  */sitemap.xml) printf '<loc>https://fleetum.it/demo</loc>\n' ;;
  */llms.txt) printf '# Fleetum\n' ;;
  */fleetum-social-preview.png) printf 'content-type: image/png\n' ;;
  */) printf 'Fleetum\n' ;;
esac
exit 0
`
  );
  writeExecutable(join(binDir, "flock"), "#!/usr/bin/env bash\nexit 0\n");

  return {
    root,
    appDir,
    binDir,
    commandLog: join(root, "commands.log"),
    restartAttemptFile: join(root, "restart-attempted"),
    curlAttemptFile: join(root, "curl-attempted"),
    curlFailedMatchFile: join(root, "curl-failed-match"),
    lastDeployFile: join(root, "last-deploy.txt"),
    lockFile: join(root, "deploy.lock")
  };
};

const runSafeDeploy = (fixture, overrides = {}) =>
  spawnSync("bash", [join(fixture.appDir, "deploy/scripts/safe-production-deploy.sh")], {
    encoding: "utf8",
    timeout: 30000,
    env: {
      ...process.env,
      PATH: `${fixture.binDir}:${process.env.PATH}`,
      APP_DIR: fixture.appDir,
      COMPOSE_FILE: join(fixture.appDir, "docker-compose.prod.yml"),
      ENV_FILE: join(fixture.root, "compose.env"),
      LAST_DEPLOY_FILE: fixture.lastDeployFile,
      DEPLOY_LOCK_FILE: fixture.lockFile,
      POSTGRES_BACKUP_DIR: join(fixture.root, "postgres-backups"),
      UPLOADS_BACKUP_DIR: join(fixture.root, "uploads-backups"),
      UPLOADS_DIR: join(fixture.root, "uploads"),
      DISK_ALERT_SCRIPT: join(fixture.root, "missing-disk-alert.sh"),
      CLEANUP_DOCKER_IMAGES: "false",
      MIN_FREE_DISK_GB: "1",
      MAX_DISK_USAGE_PERCENT: "99",
      HEALTH_RETRIES: "1",
      HEALTH_SLEEP_SECONDS: "0",
      HEALTH_URL: "https://staging.invalid/api/ready",
      COMMAND_LOG: fixture.commandLog,
      RESTART_ATTEMPT_FILE: fixture.restartAttemptFile,
      CURL_ATTEMPT_FILE: fixture.curlAttemptFile,
      CURL_FAILED_MATCH_FILE: fixture.curlFailedMatchFile,
      FAIL_INITIAL_RESTART: "true",
      FAIL_ROLLBACK_RESTART: "false",
      CURL_FAIL_FIRST: "false",
      CURL_FAIL_MATCH: "",
      MISMATCH_IMAGE_ID: "false",
      FLEETUM_RELEASE_SHA: releaseSha,
      FLEETUM_BACKEND_IMAGE: `ghcr.io/silviomasuccio6/fleetum-backend:${releaseSha}`,
      FLEETUM_FRONTEND_IMAGE: `ghcr.io/silviomasuccio6/fleetum-frontend:${releaseSha}`,
      FLEETUM_BACKEND_RELEASE_TAG: `ghcr.io/silviomasuccio6/fleetum-backend:${releaseSha}`,
      FLEETUM_FRONTEND_RELEASE_TAG: `ghcr.io/silviomasuccio6/fleetum-frontend:${releaseSha}`,
      FLEETUM_SHARED_STAGING_INGRESS: 'false',
      ...overrides
    }
  });

const prepareSharedIngress = fixture => {
  for (const name of ['docker-compose.prod.shared.yml', 'deploy/caddy/Caddyfile',
    'deploy/caddy/Caddyfile.production-shared', 'deploy/caddy/Caddyfile.staging-ingress',
    'deploy/scripts/shared-staging-ingress-preflight.sh']) {
    mkdirSync(dirname(join(fixture.appDir, name)), { recursive: true });
    copyFileSync(join(repositoryRoot, name), join(fixture.appDir, name));
  }
};
const sharedNetwork = JSON.stringify({ name: 'fleetum_staging_ingress', driver: 'bridge', internal: true,
  ipam: [{ Subnet: '10.203.91.0/28', Gateway: '10.203.91.1' }],
  labels: { 'com.fleetum.environment': 'staging', 'com.fleetum.purpose': 'shared-ingress' }, members: {} });

test('shared ingress survives deploy failure and the inherited application rollback', t => {
  const fixture = createFixture(); t.after(() => rmSync(fixture.root, { recursive: true, force: true }));
  prepareSharedIngress(fixture);
  const run = runSafeDeploy(fixture, { FLEETUM_SHARED_STAGING_INGRESS: 'true',
    ACTIVE_SHARED_INGRESS: 'true', SYNTHETIC_NETWORK: sharedNetwork });
  assert.equal(run.status, 42, run.stdout + run.stderr);
  const commands = readFileSync(fixture.commandLog, 'utf8').split('\n').filter(x => x.startsWith('compose '));
  assert.ok(commands.some(x => x.includes('migrate deploy')));
  assert.equal(commands.filter(x => x.includes('up -d --no-build')).length, 2);
  for (const command of commands) assert.ok(command.includes(`-f ${fixture.appDir}/docker-compose.prod.shared.yml`), command);
  assert.match(run.stdout, /rollback completed/);
});

for (const reason of ['disabled flag with active ingress', 'missing shared bundle', 'foreign network']) {
  test(`rejects ${reason} before state writes, backup, migration or restart`, t => {
    const fixture = createFixture(); t.after(() => rmSync(fixture.root, { recursive: true, force: true }));
    if (reason === 'foreign network') prepareSharedIngress(fixture);
    const run = runSafeDeploy(fixture, { FLEETUM_SHARED_STAGING_INGRESS: reason.startsWith('disabled') ? 'false' : 'true',
      ACTIVE_SHARED_INGRESS: 'true', SYNTHETIC_NETWORK: sharedNetwork.replace('"internal":true', '"internal":false') });
    assert.equal(run.status, 2, run.stdout + run.stderr);
    const commands = existsSync(fixture.commandLog) ? readFileSync(fixture.commandLog, 'utf8') : '';
    assert.doesNotMatch(commands, /compose |up -d|prune|image rm/);
    assert.throws(() => readFileSync(fixture.lastDeployFile));
  });
}

test("a partial container restart failure triggers application rollback", (t) => {
  const fixture = createFixture();
  t.after(() => rmSync(fixture.root, { recursive: true, force: true }));

  const result = runSafeDeploy(fixture, {
    FLEETUM_BACKEND_IMAGE: `ghcr.io/silviomasuccio6/fleetum-backend@sha256:${"c".repeat(64)}`,
    FLEETUM_FRONTEND_IMAGE: `ghcr.io/silviomasuccio6/fleetum-frontend@sha256:${"d".repeat(64)}`
  });
  const output = `${result.stdout}\n${result.stderr}`;
  const commands = readFileSync(fixture.commandLog, "utf8");
  const state = readFileSync(fixture.lastDeployFile, "utf8");

  assert.equal(result.status, 42, output);
  assert.match(output, /backend digest verified against release tag/);
  assert.match(output, /frontend digest verified against release tag/);
  assert.match(output, /container restart failed, starting application rollback/);
  assert.match(output, /\[rollback-production\].*rollback completed/);
  assert.doesNotMatch(output, /deploy completed successfully/);
  assert.equal((commands.match(/ up -d --no-build/g) ?? []).length, 2);
  assert.match(
    commands,
    new RegExp(`up -d --no-build\\|backend=ghcr\\.io/silviomasuccio6/fleetum-backend@sha256:${previousBackendDigest}`)
  );
  assert.match(state, new RegExp(`^RELEASE_SHA=${releaseSha}$`, "m"));
  assert.doesNotMatch(state, /^DEPLOY_COMPLETED_AT=/m);
});

test("release identity mismatch is rejected before any Docker mutation", (t) => {
  const fixture = createFixture();
  t.after(() => rmSync(fixture.root, { recursive: true, force: true }));

  const result = runSafeDeploy(fixture, {
    FLEETUM_BACKEND_IMAGE: `ghcr.io/silviomasuccio6/fleetum-backend:${previousSha}`
  });
  const output = `${result.stdout}\n${result.stderr}`;

  assert.equal(result.status, 2, output);
  assert.match(output, /backend image for the selected release/);
  assert.throws(() => readFileSync(fixture.commandLog, "utf8"));
});

test("a failed readiness check triggers rollback without marking the release complete", (t) => {
  const fixture = createFixture();
  t.after(() => rmSync(fixture.root, { recursive: true, force: true }));

  const result = runSafeDeploy(fixture, {
    FAIL_INITIAL_RESTART: "false",
    CURL_FAIL_FIRST: "true"
  });
  const output = `${result.stdout}\n${result.stderr}`;
  const commands = readFileSync(fixture.commandLog, "utf8");
  const state = readFileSync(fixture.lastDeployFile, "utf8");

  assert.equal(result.status, 1, output);
  assert.match(output, /post-deploy release health checks failed, starting application rollback/);
  assert.match(output, /\[rollback-production\].*rollback completed/);
  assert.equal((commands.match(/ up -d --no-build/g) ?? []).length, 2);
  assert.doesNotMatch(state, /^DEPLOY_COMPLETED_AT=/m);
});

test("a failed public frontend check triggers rollback before release completion", (t) => {
  const fixture = createFixture();
  t.after(() => rmSync(fixture.root, { recursive: true, force: true }));

  const result = runSafeDeploy(fixture, {
    FAIL_INITIAL_RESTART: "false",
    CURL_FAIL_MATCH: "robots.txt"
  });
  const output = `${result.stdout}\n${result.stderr}`;
  const state = readFileSync(fixture.lastDeployFile, "utf8");

  assert.equal(result.status, 1, output);
  assert.match(output, /robots check attempt 1\/1 failed/);
  assert.match(output, /post-deploy release health checks failed, starting application rollback/);
  assert.match(output, /\[rollback-production\].*rollback completed/);
  assert.doesNotMatch(state, /^DEPLOY_COMPLETED_AT=/m);
});

test("a digest that does not match the full-SHA release tag is rejected before backup", (t) => {
  const fixture = createFixture();
  t.after(() => rmSync(fixture.root, { recursive: true, force: true }));

  const result = runSafeDeploy(fixture, {
    MISMATCH_IMAGE_ID: "true",
    FLEETUM_BACKEND_IMAGE: `ghcr.io/silviomasuccio6/fleetum-backend@sha256:${"c".repeat(64)}`,
    FLEETUM_FRONTEND_IMAGE: `ghcr.io/silviomasuccio6/fleetum-frontend@sha256:${"d".repeat(64)}`
  });
  const output = `${result.stdout}\n${result.stderr}`;

  assert.equal(result.status, 1, output);
  assert.match(output, /backend deployment digest does not match the image tagged for release/);
  assert.throws(() => readFileSync(fixture.lastDeployFile, "utf8"));
});

test("a rollback failure is reported separately while preserving the original deploy status", (t) => {
  const fixture = createFixture();
  t.after(() => rmSync(fixture.root, { recursive: true, force: true }));

  const result = runSafeDeploy(fixture, { FAIL_ROLLBACK_RESTART: "true" });
  const output = `${result.stdout}\n${result.stderr}`;

  assert.equal(result.status, 42, output);
  assert.match(output, /container restart failed, starting application rollback/);
  assert.match(output, /CRITICAL: application rollback also failed/);
  assert.doesNotMatch(output, /rollback completed/);
});

test("deploy and rollback scripts keep the release state and lock contracts", () => {
  const safeDeploy = readFileSync(safeDeploySource, "utf8");
  const rollback = readFileSync(rollbackSource, "utf8");
  const healthCheck = readFileSync(healthCheckSource, "utf8");

  assert.match(safeDeploy, /mktemp "\$\{LAST_DEPLOY_FILE\}\.tmp\.XXXXXX"/);
  assert.match(safeDeploy, /flock -n 9/);
  assert.match(safeDeploy, /DEPLOY_LOCK_HELD=true/);
  assert.doesNotMatch(rollback, /^\s*\. "\$LAST_DEPLOY_FILE"/m);
  assert.match(rollback, /if ! flock -n 9/);
  assert.match(safeDeploy, /fleetum-\(backend\|frontend\)\(:\|@sha256:\)/);
  assert.match(safeDeploy, /check-production-health\.sh/);
  assert.match(rollback, /check-production-health\.sh/);
  assert.match(healthCheck, /social preview/);
  assert.match(rollback, /another Fleetum deploy or rollback is already running/);
});


test("rollback captures the running image digest when its original latest tag has moved", (t) => {
  const fixture = createFixture();
  t.after(() => rmSync(fixture.root, { recursive: true, force: true }));
  const result = runSafeDeploy(fixture, { PREVIOUS_TAG_LATEST: "true" });
  const output = `${result.stdout}\n${result.stderr}`;
  const state = readFileSync(fixture.lastDeployFile, "utf8");
  const commands = readFileSync(fixture.commandLog, "utf8");

  assert.equal(result.status, 42, output);
  assert.match(state, new RegExp(`^PREVIOUS_BACKEND_IMAGE=ghcr\\.io/silviomasuccio6/fleetum-backend@sha256:${previousBackendDigest}$`, "m"));
  assert.match(state, new RegExp(`^PREVIOUS_FRONTEND_IMAGE=ghcr\\.io/silviomasuccio6/fleetum-frontend@sha256:${previousFrontendDigest}$`, "m"));
  assert.match(commands, new RegExp(`up -d --no-build\\|backend=ghcr\\.io/silviomasuccio6/fleetum-backend@sha256:${previousBackendDigest}`));
  assert.doesNotMatch(commands, /image inspect[^\n]*:latest/);
  assert.doesNotMatch(commands, /pull\|backend=[^\n]*:latest/);
});

for (const mode of ["missing", "foreign", "invalid", "malformed", "ambiguous"]) {
  test(`a ${mode} previous repository digest blocks migration and restart`, (t) => {
    const fixture = createFixture();
    t.after(() => rmSync(fixture.root, { recursive: true, force: true }));
    const result = runSafeDeploy(fixture, { PREVIOUS_DIGEST_MODE: mode });
    const output = `${result.stdout}\n${result.stderr}`;
    const commands = readFileSync(fixture.commandLog, "utf8");
    assert.notEqual(result.status, 0, output);
    assert.match(output, /currently deployed immutable images|previous.*digest/i);
    assert.doesNotMatch(commands, /prisma(?:\/build\/index\.js)? migrate|money:reconcile|scripts\/reconcile-exact-money\.js| up -d --no-build/);
    assert.throws(() => readFileSync(fixture.lastDeployFile, "utf8"));
  });
}

for (const mode of ["missing", "ambiguous"]) {
  test(`a ${mode} previous frontend digest blocks migration and restart`, (t) => {
    const fixture = createFixture();
    t.after(() => rmSync(fixture.root, { recursive: true, force: true }));
    const result = runSafeDeploy(fixture, { PREVIOUS_DIGEST_MODE: mode, PREVIOUS_DIGEST_ROLE: "frontend" });
    assert.notEqual(result.status, 0, `${result.stdout}\n${result.stderr}`);
    assert.doesNotMatch(readFileSync(fixture.commandLog, "utf8"), /prisma(?:\/build\/index\.js)? migrate|money:reconcile|scripts\/reconcile-exact-money\.js| up -d --no-build/);
    assert.throws(() => readFileSync(fixture.lastDeployFile, "utf8"));
  });
}

test("a previous digest for a different local image is rejected", (t) => {
  const fixture = createFixture();
  t.after(() => rmSync(fixture.root, { recursive: true, force: true }));
  const result = runSafeDeploy(fixture, { MISMATCH_PREVIOUS_DIGEST_ID: "true" });
  const commands = readFileSync(fixture.commandLog, "utf8");
  assert.notEqual(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.doesNotMatch(commands, /prisma(?:\/build\/index\.js)? migrate|money:reconcile|scripts\/reconcile-exact-money\.js| up -d --no-build/);
  assert.throws(() => readFileSync(fixture.lastDeployFile, "utf8"));
});

test("duplicate identical previous digests retain one unambiguous identity", (t) => {
  const fixture = createFixture();
  t.after(() => rmSync(fixture.root, { recursive: true, force: true }));
  const result = runSafeDeploy(fixture, { PREVIOUS_DIGEST_MODE: "duplicate" });
  assert.equal(result.status, 42, `${result.stdout}\n${result.stderr}`);
  assert.match(readFileSync(fixture.lastDeployFile, "utf8"), new RegExp(`^PREVIOUS_BACKEND_IMAGE=ghcr\\.io/silviomasuccio6/fleetum-backend@sha256:${previousBackendDigest}$`, "m"));
});

test("manual rollback rejects legacy mutable release state before any Docker command", (t) => {
  const fixture = createFixture();
  t.after(() => rmSync(fixture.root, { recursive: true, force: true }));
  writeFileSync(fixture.lastDeployFile, "PREVIOUS_BACKEND_IMAGE=ghcr.io/silviomasuccio6/fleetum-backend:latest\nPREVIOUS_FRONTEND_IMAGE=ghcr.io/silviomasuccio6/fleetum-frontend:latest\n");
  const result = spawnSync("bash", [join(fixture.appDir, "deploy/scripts/rollback-production.sh")], {
    encoding: "utf8",
    env: {
      PATH: `${fixture.binDir}:${process.env.PATH}`,
      APP_DIR: fixture.appDir,
      LAST_DEPLOY_FILE: fixture.lastDeployFile,
      DEPLOY_LOCK_FILE: fixture.lockFile,
      COMMAND_LOG: fixture.commandLog,
      RESTART_ATTEMPT_FILE: fixture.restartAttemptFile,
      CURL_ATTEMPT_FILE: fixture.curlAttemptFile
    }
  });
  assert.equal(result.status, 2, `${result.stdout}\n${result.stderr}`);
  assert.match(`${result.stdout}\n${result.stderr}`, /immutable.*digest|invalid previous backend image/i);
  assert.throws(() => readFileSync(fixture.commandLog, "utf8"));
});
