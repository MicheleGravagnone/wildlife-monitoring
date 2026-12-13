import { Injectable } from '@nestjs/common';
import { Storage } from '@google-cloud/storage';
import { config } from 'dotenv';

config({ path: ['.env', '../../.env'], quiet: true });

export type SignedImageUrl = {
  url: string;
  expiresAt: string;
};

@Injectable()
export class StorageService {
  private readonly bucketName: string;
  private readonly storage: Storage;
  private readonly publicEndpoint?: string;

  constructor() {
    const bucketName = process.env.GCS_BUCKET;
    if (!bucketName) throw new Error('GCS_BUCKET is required');
    this.bucketName = bucketName;

    const emulatorHost = process.env.STORAGE_EMULATOR_HOST;
    if (emulatorHost) {
      // A trailing slash would produce "//download" in URLs.
      this.publicEndpoint = (
        process.env.GCS_PUBLIC_ENDPOINT || emulatorHost
      ).replace(/\/+$/, '');
      this.storage = new Storage({
        apiEndpoint: emulatorHost,
        projectId: 'wildlife-local',
      });
    } else {
      this.storage = new Storage();
    }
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
