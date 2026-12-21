import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const scripts = fileURLToPath(new URL("../../deploy/backup", import.meta.url));
const file = "tenants/qa/contract-signing/example.pdf";
const image = "sha256:" + "a".repeat(64);
const realTar = spawnSync("sh", ["-c", "command -v tar"], { encoding: "utf8" }).stdout.trim();
const mock = `#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const name = path.basename(process.argv[1]);
const args = process.argv.slice(2);
const env = process.env;
fs.appendFileSync(env.TRACE, JSON.stringify({name,args})+"\\n");
if (name === "tar" && args[0] === "-czf") {
  console.error("synthetic private path: example.pdf");
  process.exit(1); // The host backup account cannot open the private files.
}
if (name === "docker") {
  if (args[0] === "inspect") {
    const source = env.FAULT === "mount" ? "/unrelated" : path.resolve(env.UPLOADS_DIR);
    const id = env.FAULT === "image" ? "mutable" : env.IMAGE;
    console.log(id+"|node|bind|"+source);
  } else if (args[0] === "run" && args.includes("/bin/tar")) {
    if (env.FAULT === "read") {
      process.stdout.write("partial");
      console.error("example.pdf: synthetic read error");
      process.exit(1);
    }
    if (env.FAULT === "truncated") {process.stdout.write("not an archive");process.exit(0);}
    const opts = {cwd:path.dirname(env.UPLOADS_DIR),stdio:["ignore","inherit","inherit"]};
    process.exit(require("node:child_process").spawnSync(env.REAL_TAR, ["-czf","-","uploads"], opts).status);
  } else process.stdout.write(JSON.stringify(env.FILE)+"\\n");
}
if (name === "tar") process.exit(require("node:child_process").spawnSync(env.REAL_TAR,args,{stdio:"inherit"}).status);
`;

function fixture(t, suffix = "") {
  const dir = mkdtempSync(join(tmpdir(), "fleetum-readonly-"));
  t.after(() => rmSync(dir, {recursive:true,force:true}));
  const bin = join(dir,"bin"), uploads = join(dir,"uploads"), dest = join(dir,"dest");
  const trace = join(dir,"trace"), backup = join(dir,"scripts","backup-uploads.sh");
  cpSync(scripts, join(dir,"scripts"), {recursive:true});
  // Redirect only the canonical path in this test copy. Production has no test override.
  writeFileSync(backup, readFileSync(backup,"utf8").replaceAll("/opt/fleetum/uploads",uploads));
  mkdirSync(bin);
  mkdirSync(join(uploads,"tenants/qa/contract-signing"),{recursive:true});
  writeFileSync(join(uploads,file),"synthetic PDF",{mode:0o600});
  writeFileSync(trace,"");
  for (const name of ["docker","tar","rclone","curl"]) writeFileSync(join(bin,name),mock,{mode:0o755});
  const env = {
    PATH:bin+":"+process.env.PATH, TRACE:trace, FILE:file, IMAGE:image, REAL_TAR:realTar,
    BACKUP_ENV_FILE:join(dir,"none"), BACKUP_DIR:dest, UPLOADS_DIR:uploads+suffix,
    RCLONE_BIN:join(bin,"rclone"), OFFSITE_RCLONE_TARGET:"test-only:backup",
    BACKUP_ALERT_WEBHOOK_URL:"https://qa.example.invalid/alert"
  };
  return {
    dest, uploads,
    run:(args,fault="")=>spawnSync("bash",[backup,...args],{env:{...env,FAULT:fault},encoding:"utf8",timeout:15000}),
    calls:()=>readFileSync(trace,"utf8").trim().split("\n").filter(Boolean).map(s=>JSON.parse(s))
  };
}

for (const [scheduled, suffix] of [[false,""],[true,""],[false,"/"],[true,"//"]]) {
  test("private uploads remain owner-only during "+(scheduled?"scheduled":"release")+" backup, suffix "+JSON.stringify(suffix), t=>{
    const f=fixture(t, suffix);
    const r=f.run(scheduled?["--check-references"]:[]);
    assert.equal(r.status,0,r.stdout+r.stderr);
    const runs=f.calls().filter(c=>c.name==="docker" && c.args.includes("/bin/tar"));
    assert.equal(runs.length,1);
    assert.deepEqual(runs[0].args,["run","--rm","--pull=never","--network=none","--read-only","--cap-drop=ALL",
      "--security-opt=no-new-privileges","--user=node","--mount","type=bind,src="+f.uploads+",dst=/app/backend/uploads,readonly",
      "--entrypoint","/bin/tar",image,"-czf","-","-C","/app/backend","uploads"]);
    if (scheduled) assert.match(r.stdout,/registered=1 missing=0/);
    const entries=readdirSync(f.dest);
    assert.equal(entries.length,1);
    const output=join(f.dest,entries[0]);
    assert.equal(statSync(output).mode&0o777,0o600);
    assert.equal(statSync(join(f.uploads,file)).mode&0o777,0o600);
    const content=spawnSync(realTar,["-xOzf",output,"uploads/"+file],{encoding:"utf8"});
    assert.equal(content.status,0);
    assert.equal(content.stdout,"synthetic PDF");
    assert.ok(f.calls().some(c=>c.name==="rclone"&&c.args.includes("copyto")));
  });
}

for (const failure of ["mount","image","read","truncated"]) {
  test("private uploads fail closed before publication or pruning on "+failure, t=>{
    const f=fixture(t);
    const r=f.run([],failure);
    assert.equal(r.status,1);
    assert.doesNotMatch(r.stderr+r.stdout,/example\.pdf/);
    assert.deepEqual(readdirSync(f.dest),[]);
    assert.ok(!f.calls().some(c=>c.name==="rclone"));
    if (failure==="mount"||failure==="image") assert.ok(!f.calls().some(c=>c.args.includes("/bin/tar")));
  });
}
