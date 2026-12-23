import assert from "node:assert/strict";
import { access, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import type { Request } from "express";
import {
  getRequestUploadStagingDirectory,
  readUploadBatch,
  requestUploadedFiles,
  withRequestUploadCleanup
} from "../src/infrastructure/storage/upload-lifecycle.js";

const file = (name: string) => ({
  originalname: name, mimetype: "image/png", path: name, size: 12
}) as Express.Multer.File;

test("upload batches preserve order and use a single count for audit and response", () => {
  const files = [file("first.png"), file("second.png")];
  const batch = readUploadBatch({ files });
  assert.deepEqual(batch.files, files);
  assert.equal(batch.count, 2);
});

test("an absent or empty file list preserves the empty upload behavior", () => {
  assert.deepEqual(readUploadBatch({}), { files: [], count: 0 });
  assert.deepEqual(readUploadBatch({ files: [] }), { files: [], count: 0 });
});

test("array uploads reject other collection types and incomplete disk records", () => {
  for (const files of ["text", { photos: [file("first.png")] }, {}, [null], [file("first.png"), {}]]) {
    assert.throws(() => readUploadBatch({ files } as unknown as Request), {
      statusCode: 400, code: "INVALID_UPLOAD_FILES"
    });
  }
});

test("cleanup still collects single and grouped files and ignores unusable entries", () => {
  const first = file("first.png");
  const second = file("second.png");
  const req = { file: first, files: { a: [first, second], b: [null], c: null } } as unknown as Request;
  assert.deepEqual(requestUploadedFiles(req), [first, second]);
});

test("cleanup after an invalid batch preserves the validation error and removes staging", async () => {
  const req = { files: { group: null } } as unknown as Request;
  const dir = await getRequestUploadStagingDirectory(req);
  await writeFile(path.join(dir, "pending.png"), "synthetic");
  await assert.rejects(withRequestUploadCleanup(req, async () => readUploadBatch(req)), {
    statusCode: 400, code: "INVALID_UPLOAD_FILES"
  });
  await assert.rejects(access(dir), { code: "ENOENT" });
});
