import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const root = fileURLToPath(new URL("../../", import.meta.url));
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "fleetum-mail-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const capture = join(dir, "calls");
  writeFileSync(join(dir, "curl"), '#!/bin/sh\nwhile [ "$#" -gt 0 ]; do\n if [ "$1" = "--data" ]; then printf "%s\\n" "$2" >> "$CAPTURE"; exit 0; fi\n shift\ndone\nexit 1\n', { mode: 0o755 });
  const env = {
    PATH: dir + ":" + process.env.PATH, CAPTURE: capture, BACKUP_ENV_FILE: "/dev/null", DISK_ALERT_ENV_FILE: "/dev/null",
    DISK_ALERT_STATE_FILE: join(dir, "disk.state"), RESEND_API_KEY: "synthetic", BACKUP_ALERT_EMAIL: "ops@example.test"
  };
  return {
    dir, run(args, extra = {}) {
      const r = spawnSync("bash", args, { cwd: root, env: { ...env, ...extra }, encoding: "utf8" });
      assert.equal(r.status, 0, r.stderr);
    },
    calls: () => existsSync(capture) ? readFileSync(capture, "utf8").trimEnd().split("\n").map(x => JSON.parse(x)) : []
  };
}

test("failure keeps the webhook plain and sends one readable, escaped email", t => {
  const f = fixture(t);
  const detail = 'Backup <fixture> & "QA"\nSeconda riga\t{{title}}';
  f.run(["-c", 'source deploy/backup/lib.sh; notify_backup_failure "$1"', "test", detail], {
    BACKUP_ALERT_WEBHOOK_URL: "https://example.invalid", BACKUP_ALERT_EMAIL: "one@example.test,two@example.test"
  });
  const [webhook, mail] = f.calls();
  assert.equal(f.calls().length, 2);
  assert.deepEqual(webhook, { text: "Fleetum backup failure: " + detail });
  assert.deepEqual(mail.to, ["one@example.test"]);
  assert.equal(mail.subject, "Fleetum backup failure");
  assert.equal(mail.text, detail);
  assert.match(mail.html, /Backup non riuscito/);
  assert.match(mail.html, /&lt;fixture&gt; &amp; &quot;QA&quot;<br>Seconda riga/);
  assert.match(mail.html, /{{title}}/);
});

test("backup success remains opt-in and honors the configured subject", t => {
  const f = fixture(t);
  const args = ["-c", 'source deploy/backup/lib.sh; notify_backup_success "QA upload"'];
  f.run(args);
  assert.deepEqual(f.calls(), []);
  f.run(args, { BACKUP_NOTIFY_SUCCESS: "true", BACKUP_SUCCESS_SUBJECT: "Custom" });
  assert.equal(f.calls()[0].subject, "Custom");
  assert.match(f.calls()[0].html, /Operazione backup completata/);
});

test("a renderer outage falls back to one text-only backup alert", t => {
  const f = fixture(t);
  writeFileSync(join(f.dir, "python3"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  f.run(["-c", 'source deploy/backup/lib.sh; notify_backup_failure "qa"']);
  assert.equal(f.calls().length, 1);
  assert.equal(f.calls()[0].text, "qa");
  assert.equal(f.calls()[0].html, undefined);
});

test("disk warnings and critical alerts retain distinct levels and cooldown", t => {
  const f = fixture(t);
  const args = ["deploy/scripts/disk-capacity-alert.sh", "--check", "qa"];
  for (const usage of ["75", "83", "83", "94"]) f.run(args, { DISK_USAGE_PERCENT_OVERRIDE: usage });
  const calls = f.calls();
  assert.equal(calls.length, 2);
  assert.match(calls[0].html, /Spazio disco in esaurimento/);
  assert.match(calls[1].html, /Spazio disco critico/);
  assert.match(calls[1].html, />94%<\/p>/);
  assert.match(calls[1].text, /94% used/);
});
