import { Injectable } from '@nestjs/common';
import { Storage } from '@google-cloud/storage';
import { config } from 'dotenv';

config({ path: ['.env', '../../.env'], quiet: true });

const TOTAL_BYTES_TTL_MS = 5 * 60_000;

export type SignedImageUrl = {
  url: string;
  expiresAt: string;
};

@Injectable()
export class StorageService {
  private readonly bucketName: string;
  private readonly storage: Storage;
  private readonly publicEndpoint?: string;
  private totalBytes?: { value: Promise<number>; expires: number };

  constructor() {
    const bucketName = process.env.GCS_BUCKET;
    if (!bucketName) throw new Error('GCS_BUCKET is required');
    this.bucketName = bucketName;

    const emulatorHost = process.env.STORAGE_EMULATOR_HOST;
    if (emulatorHost) {
      // A trailing slash would produce "//download" in URLs
      this.publicEndpoint = (
        process.env.GCS_PUBLIC_ENDPOINT || emulatorHost
      ).replace(/\/+$/, '');
      this.storage = new Storage({
        apiEndpoint: emulatorHost,
        projectId: 'wildlife-local',
      });
      // With STORAGE_EMULATOR_HOST set the library drops this path, so
      // listing objects gets a 404
      this.storage.baseUrl = `${emulatorHost.replace(/\/+$/, '')}/storage/v1`;
    } else {
      this.storage = new Storage();
    }
  }

  /** Rejects when the bucket can't be listed */
  async checkAccess(): Promise<void> {
    await this.storage
      .bucket(this.bucketName)
      .getFiles({ maxResults: 1, autoPaginate: false });
  }

  /**
   * Bytes used by capture images. It lists every object, so the result is
   * reused for a few minutes, including by requests that arrive mid-listing
   */
  getTotalBytes(): Promise<number> {
    if (this.totalBytes && Date.now() < this.totalBytes.expires) {
      return this.totalBytes.value;
    }
    const value = this.sumBytes();
    const entry = { value, expires: Date.now() + TOTAL_BYTES_TTL_MS };
    this.totalBytes = entry;
    // A failed listing is not cached
    value.catch(() => {
      if (this.totalBytes === entry) this.totalBytes = undefined;
    });
    return value;
  }

  private async sumBytes(): Promise<number> {
    const [files] = await this.storage
      .bucket(this.bucketName)
      .getFiles({ prefix: 'captures/' });
    return files.reduce(
      (sum, file) => sum + Number(file.metadata.size ?? 0),
      0,
    );
  }

  async uploadImage(
    imageKey: string,
    data: Buffer,
    contentType: string,
  ): Promise<void> {
    await this.file(imageKey).save(data, { contentType, resumable: false });
  }

  async getSignedImageUrl(
    imageKey: string,
    ttlSeconds = 900,
  ): Promise<SignedImageUrl> {
    const expires = Date.now() + ttlSeconds * 1000;
    const expiresAt = new Date(expires).toISOString();

    if (this.publicEndpoint) {
      const bucket = encodeURIComponent(this.bucketName);
      const object = encodeURIComponent(imageKey);
      return {
        url: `${this.publicEndpoint}/download/storage/v1/b/${bucket}/o/${object}?alt=media`,
        expiresAt,
      };
    }

    const [url] = await this.file(imageKey).getSignedUrl({
      version: 'v4',
      action: 'read',
      expires,
    });
    return { url, expiresAt };
  }

  private file(imageKey: string) {
    return this.storage.bucket(this.bucketName).file(imageKey);
  }
}
