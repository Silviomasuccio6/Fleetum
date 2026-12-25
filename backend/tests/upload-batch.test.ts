import assert from "node:assert/strict";
import { access, link, readFile, readlink, rename, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import type { Request } from "express";
import {
  cleanupRequestUploads,
  createStagingFileName,
  getRequestUploadStagingDirectory,
  readDocumentUploads,
  readSingleUpload,
  readUploadBatch,
  withRequestUploadCleanup
} from "../src/infrastructure/storage/upload-lifecycle.js";

const invalid = { statusCode: 400, code: "INVALID_UPLOAD_FILES" };
const stage = async (req: Request, originalname: string, fieldname = "files") => {
  const destination = await getRequestUploadStagingDirectory(req);
  const file = { fieldname, originalname, mimetype: "image/png", size: 9 } as Express.Multer.File;
  const filename = await createStagingFileName(req, file);
  const filePath = path.join(destination, filename);
  await writeFile(filePath, "synthetic");
  return { ...file, destination, filename, path: filePath };
};

test("upload batches preserve order and use a single count for audit and response", async () => {
  const req = {} as Request;
  await withRequestUploadCleanup(req, async () => {
    const files = [await stage(req, "first.png"), await stage(req, "second.png")];
    req.files = files;
    const batch = await readUploadBatch(req);
    assert.deepEqual(batch.files, files);
    assert.equal(batch.count, 2);
    files[0].path = "changed";
    assert.notEqual(batch.files[0].path, files[0].path);
  });
});

test("an absent or empty file list preserves the empty upload behavior", async () => {
  const req = {} as Request;
  assert.deepEqual(await readUploadBatch(req), { files: [], count: 0 });
  assert.equal(await readSingleUpload(req), undefined);
  assert.deepEqual(await readDocumentUploads(req), []);
  req.files = [];
  assert.deepEqual(await readUploadBatch(req), { files: [], count: 0 });
});

test("arrays reject wrong collections, repeated entries and incomplete disk records", async () => {
  const req = {} as Request;
  await withRequestUploadCleanup(req, async () => {
    const first = await stage(req, "a.png");
    const second = await stage(req, "b.png");
    for (const files of ["text", { photos: [first] }, {}, [null, second], [first, {}],
      [first, first], [first], [first, { ...second, originalname: null }]]) {
      req.files = files as Request["files"];
      await assert.rejects(readUploadBatch(req), invalid);
    }
  });
});

test("grouped documents accept both fields, but never incomplete or unissued groups", async () => {
  const req = {} as Request;
  await withRequestUploadCleanup(req, async () => {
    const first = await stage(req, "a.png", "file");
    const second = await stage(req, "b.png");
    req.files = { file: [first], files: [second] };
    assert.deepEqual(await readDocumentUploads(req), [first, second]);
    req.files = { file: [first], other: [second] };
    await assert.rejects(readDocumentUploads(req), invalid);
    req.files = { file: [first], files: [{ ...second, path: first.path }] };
    await assert.rejects(readDocumentUploads(req), invalid);
  });
});

test("cleanup after an invalid batch preserves the validation error and removes staging", async () => {
  const req = { files: { group: null } } as unknown as Request;
  const dir = await getRequestUploadStagingDirectory(req);
  await writeFile(path.join(dir, "pending.png"), "synthetic");
  await assert.rejects(withRequestUploadCleanup(req, async () => readUploadBatch(req)), invalid);
  await assert.rejects(access(dir), { code: "ENOENT" });
});

test("a request can neither consume nor clean up another request's staged file", async () => {
  const owner = {} as Request;
  const other = {} as Request;
  await withRequestUploadCleanup(owner, async () => {
    const original = await stage(owner, "shared.png", "file");
    owner.file = { ...original };
    other.file = { ...original };
    await assert.rejects(readSingleUpload(other), invalid);
    const ownDir = await getRequestUploadStagingDirectory(other);
    await stage(other, "shared.png", "file");
    await assert.rejects(withRequestUploadCleanup(other, () => readSingleUpload(other)), invalid);
    await assert.rejects(access(ownDir), { code: "ENOENT" });
    assert.equal((await readSingleUpload(owner))?.path, original.path);
    assert.equal(await readFile(original.path, "utf8"), "synthetic");
  });
  await assert.rejects(readSingleUpload(owner), invalid);
});

test("single uploads must match the name, path, directory, field, size and MIME issued for the request", async () => {
  const req = {} as Request;
  await withRequestUploadCleanup(req, async () => {
    const file = await stage(req, "document.png", "file");
    for (const change of [{ filename: "other.png" }, { path: "unregistered.png" },
      { destination: "." }, { fieldname: "other" }, { size: 42 }, { mimetype: "application/pdf" }]) {
      req.file = { ...file, ...change };
      await assert.rejects(readSingleUpload(req), invalid);
    }
    req.file = file;
    await writeFile(file.path + ".sanitized", "unexpected");
    await assert.rejects(readSingleUpload(req), invalid);
  });
});

for (const kind of ["symlink", "hard link"] as const) {
  test(`reject a ${kind} in place of a staged file without affecting its target`, async () => {
    const owner = {} as Request;
    const other = {} as Request;
    await withRequestUploadCleanup(owner, async () => {
      const first = await stage(owner, "a.png", "file");
      const second = await stage(other, "b.png", "file");
      other.file = { ...second };
      await rm(second.path);
      if (kind === "symlink") await symlink(first.path, second.path);
      else await link(first.path, second.path);
      await assert.rejects(withRequestUploadCleanup(other, () => readSingleUpload(other)), invalid);
      assert.equal(await readFile(first.path, "utf8"), "synthetic");
    });
  });
}

test("a replaced request directory cannot be consumed or recursively deleted", async () => {
  const req = {} as Request;
  const original = await getRequestUploadStagingDirectory(req);
  const moved = original + "-moved";
  try {
    const sample = await stage(req, "sample.png", "file");
    req.file = { ...sample };
    await rename(original, moved);
    await symlink(moved, original, "dir");
    await assert.rejects(readSingleUpload(req), invalid);
    await cleanupRequestUploads(req);
    assert.equal(await readlink(original), moved);
    assert.equal(await readFile(path.join(moved, sample.filename), "utf8"), "synthetic");
  } finally {
    await rm(original, { force: true });
    await rm(moved, { recursive: true, force: true });
  }
});
