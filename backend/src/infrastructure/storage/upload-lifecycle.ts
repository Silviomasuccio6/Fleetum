import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { Request, RequestHandler } from "express";
import { logger } from "../logging/logger.js";
import { metrics } from "../observability/metrics.js";
import { AppError } from "../../shared/errors/app-error.js";
import { storageProvider } from "./storage-provider.js";

const stagingRoot = path.resolve(os.tmpdir(), "fleetum-upload-staging");

type RequestStaging = {
  directory: string;
  dev: number;
  ino: number;
  files: Map<string, { path: string; mimetype: string; fieldname: string }>;
};

const requestStaging = new WeakMap<object, Promise<RequestStaging>>();

const mimeExtensions = new Map<string, string>([
  ["image/jpeg", ".jpg"],
  ["image/png", ".png"],
  ["image/webp", ".webp"],
  ["application/pdf", ".pdf"],
  ["text/plain", ".txt"],
  ["text/csv", ".csv"],
  ["application/msword", ".doc"],
  ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", ".docx"],
  ["application/vnd.ms-excel", ".xls"],
  ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".xlsx"]
]);

export const trustedExtensionForMime = (mimeType: string) => mimeExtensions.get(mimeType) ?? ".bin";

const invalidUpload = () => new AppError("File caricato non valido", 400, "INVALID_UPLOAD_FILES");

const privateDirectory = async (directory: string) => {
  const stat = await fs.lstat(directory);
  if (!stat.isDirectory() || (process.getuid && (stat.uid !== process.getuid() || (stat.mode & 0o077) !== 0))) {
    throw invalidUpload();
  }
  return stat;
};

const createStaging = async (): Promise<RequestStaging> => {
  await fs.mkdir(stagingRoot, { recursive: true, mode: 0o700 });
  await privateDirectory(stagingRoot);
  const directory = path.join(stagingRoot, crypto.randomUUID());
  await fs.mkdir(directory, { mode: 0o700 });
  const { dev, ino } = await privateDirectory(directory);
  return { directory, dev, ino, files: new Map() };
};

export const getRequestUploadStagingDirectory = async (req: Request) => {
  let pending = requestStaging.get(req);
  if (!pending) {
    pending = createStaging();
    requestStaging.set(req, pending);
  }
  try {
    return (await pending).directory;
  } catch (error) {
    if (requestStaging.get(req) === pending) requestStaging.delete(req);
    throw error;
  }
};

// Multer asks for a filename after destination. Keep the issued path outside the request fields.
export const createStagingFileName = async (req: Request, file: Express.Multer.File) => {
  const staging = await requestStaging.get(req);
  if (!staging) throw invalidUpload();
  const filename = `${crypto.randomUUID()}${trustedExtensionForMime(file.mimetype)}`;
  staging.files.set(filename, {
    path: path.join(staging.directory, filename),
    mimetype: file.mimetype,
    fieldname: file.fieldname
  });
  return filename;
};

const checkDirectory = async (staging: RequestStaging) => {
  await privateDirectory(stagingRoot);
  const stat = await privateDirectory(staging.directory);
  if (stat.dev !== staging.dev || stat.ino !== staging.ino) throw invalidUpload();
};

// Check the whole set before parsing or transforming any file. Only server-issued paths reach consumers.
const stagedFiles = async (req: Request, entries: Express.Multer.File[]) => {
  const staging = await requestStaging.get(req);
  if (!staging && entries.length === 0) return [];
  if (!staging || staging.files.size !== entries.length) throw invalidUpload();
  await checkDirectory(staging);
  const names = await fs.readdir(staging.directory);
  if (names.length !== entries.length || names.some((name) => !staging.files.has(name))) throw invalidUpload();

  const seen = new Set<string>();
  const files: Express.Multer.File[] = [];
  for (const file of entries) {
    const issued = staging.files.get(file?.filename);
    if (!issued || seen.has(file.filename) || file.path !== issued.path || file.destination !== staging.directory ||
        file.fieldname !== issued.fieldname || file.mimetype !== issued.mimetype || typeof file.originalname !== "string") {
      throw invalidUpload();
    }
    const stat = await fs.lstat(issued.path);
    if (!stat.isFile() || stat.nlink !== 1 || stat.size !== file.size) throw invalidUpload();
    seen.add(file.filename);
    files.push({ ...file, path: issued.path });
  }
  return files;
};

export const readSingleUpload = async (req: Request): Promise<Express.Multer.File | undefined> => {
  const [file] = await stagedFiles(req, req.file ? [req.file] : []);
  return file;
};

export const readUploadBatch = async (req: Request) => {
  const entries = req.files ?? [];
  if (!Array.isArray(entries)) throw invalidUpload();
  const files = await stagedFiles(req, entries);
  return { files, count: files.length };
};

export const readDocumentUploads = async (req: Request) => {
  const groups = req.files ?? {};
  if (typeof groups !== "object" || Array.isArray(groups)) throw invalidUpload();
  const files: Express.Multer.File[] = [];
  for (const [field, group] of Object.entries(groups)) {
    if ((field !== "file" && field !== "files") || !Array.isArray(group)) throw invalidUpload();
    files.push(...group);
  }
  return stagedFiles(req, files);
};

export const cleanupRequestUploads = async (req: Request) => {
  // Never infer a directory to remove from file.path, including on partial or rejected uploads.
  const pending = requestStaging.get(req);
  if (!pending) return;
  requestStaging.delete(req);
  const staging = await pending.catch(() => undefined);
  if (!staging) return;
  try {
    await checkDirectory(staging);
    await fs.rm(staging.directory, { recursive: true, force: true });
    metrics.observeStorageCleanup({
      status: "success", provider: "staging", resourceType: "RequestUploadStaging", objects: 1
    });
  } catch {
    metrics.observeStorageCleanup({
      status: "failure", provider: "staging", resourceType: "RequestUploadStaging", objects: 1
    });
    logger.error({ failedDirectories: 1 }, "Upload request staging directory cleanup failed");
  }
};

export const withRequestUploadCleanup = async <T>(req: Request, action: () => Promise<T>) => {
  try {
    return await action();
  } finally {
    await cleanupRequestUploads(req);
  }
};

export const cleanupOnUploadFailure = (middleware: RequestHandler): RequestHandler =>
  (req, res, next) => {
    middleware(req, res, (error?: unknown) => {
      if (!error) {
        next();
        return;
      }
      void cleanupRequestUploads(req).then(
        () => next(error),
        () => next(error)
      );
    });
  };

export const buildTenantStorageKey = (input: {
  tenantId: string;
  category: string;
  mimeType: string;
}) => {
  if (!/^[A-Za-z0-9_-]+$/.test(input.tenantId)) {
    throw new AppError("Tenant storage non valido", 500, "INVALID_STORAGE_TENANT");
  }
  if (!/^[a-z0-9-]+$/.test(input.category)) {
    throw new AppError("Categoria storage non valida", 500, "INVALID_STORAGE_CATEGORY");
  }
  return storageProvider.buildKey(
    "tenants",
    input.tenantId,
    input.category,
    `${crypto.randomUUID()}${trustedExtensionForMime(input.mimeType)}`
  );
};

export const uploadStagingRootForTests = () => stagingRoot;
