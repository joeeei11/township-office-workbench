import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024; // 20 MB

const MIME_TO_EXT: ReadonlyMap<string, string> = new Map([
  ['application/pdf', '.pdf'],
  ['application/msword', '.doc'],
  ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.docx'],
  ['application/vnd.ms-excel', '.xls'],
  ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.xlsx'],
  ['image/png', '.png'],
  ['image/jpeg', '.jpg'],
]);

export const ALLOWED_MIME_TYPES: ReadonlySet<string> = new Set(MIME_TO_EXT.keys());

export class StorageValidationError extends Error {
  readonly status = 400;
  readonly code = 'INVALID_FILE_TYPE';

  constructor(message: string) {
    super(message);
    this.name = 'StorageValidationError';
  }
}

export class StorageSizeError extends Error {
  readonly status = 413;
  readonly code = 'FILE_TOO_LARGE';

  constructor(message: string) {
    super(message);
    this.name = 'StorageSizeError';
  }
}

export interface StoragePutInput {
  buffer: Buffer;
  originalName: string;
  mimeType: string;
}

export interface StoragePutResult {
  storageKey: string;
  sizeBytes: number;
  mimeType: string;
}

export interface StorageAdapter {
  put(input: StoragePutInput): Promise<StoragePutResult>;
  getBuffer(storageKey: string): Promise<Buffer>;
  delete(storageKey: string): Promise<void>;
  exists(storageKey: string): Promise<boolean>;
}

export class LocalDiskStorageAdapter implements StorageAdapter {
  private readonly baseDir: string;
  private readonly maxBytes: number;

  constructor(uploadsDir: string, maxBytes = MAX_FILE_SIZE_BYTES) {
    this.baseDir = path.resolve(uploadsDir);
    this.maxBytes = maxBytes;
    fs.mkdirSync(this.baseDir, { recursive: true });
  }

  resolveSafePath(storageKey: string): string {
    if (
      !storageKey ||
      storageKey.includes('\0') ||
      storageKey.includes('..') ||
      storageKey.includes('/') ||
      storageKey.includes('\\')
    ) {
      throw new StorageValidationError('非法的文件存储键');
    }
    const resolved = path.resolve(this.baseDir, storageKey);
    const prefix = this.baseDir.endsWith(path.sep) ? this.baseDir : `${this.baseDir}${path.sep}`;
    if (!resolved.startsWith(prefix)) {
      throw new StorageValidationError('文件路径超出允许范围');
    }
    return resolved;
  }

  async put(input: StoragePutInput): Promise<StoragePutResult> {
    if (input.buffer.byteLength === 0) {
      throw new StorageValidationError('不能上传空文件');
    }
    if (input.buffer.byteLength > this.maxBytes) {
      const limitMb = Math.round(this.maxBytes / (1024 * 1024));
      throw new StorageSizeError(`文件大小超过 ${limitMb} MB 上限`);
    }

    const normalizedMime = input.mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
    const safeExt = MIME_TO_EXT.get(normalizedMime);
    if (!safeExt) {
      throw new StorageValidationError(
        '不支持的文件类型，仅允许 PDF、DOC、DOCX、XLS、XLSX、PNG、JPG',
      );
    }

    const storageKey = `${crypto.randomUUID()}${safeExt}`;
    const targetPath = this.resolveSafePath(storageKey);
    fs.mkdirSync(this.baseDir, { recursive: true });
    await fs.promises.writeFile(targetPath, input.buffer);

    return {
      storageKey,
      sizeBytes: input.buffer.byteLength,
      mimeType: normalizedMime,
    };
  }

  async getBuffer(storageKey: string): Promise<Buffer> {
    const targetPath = this.resolveSafePath(storageKey);
    return fs.promises.readFile(targetPath);
  }

  async delete(storageKey: string): Promise<void> {
    const targetPath = this.resolveSafePath(storageKey);
    try {
      await fs.promises.unlink(targetPath);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT') throw err;
    }
  }

  async exists(storageKey: string): Promise<boolean> {
    const targetPath = this.resolveSafePath(storageKey);
    try {
      await fs.promises.access(targetPath, fs.constants.F_OK);
      return true;
    } catch {
      return false;
    }
  }
}
