import { StorageService } from './storage.service.js';

const { save, getSignedUrl, file, getFiles } = vi.hoisted(() => {
  const getFiles = vi.fn();
  const save = vi.fn();
  const getSignedUrl = vi.fn();
  const file = vi.fn(() => ({ save, getSignedUrl }));
  return { save, getSignedUrl, file, getFiles };
});

vi.mock('@google-cloud/storage', () => ({
  Storage: class {
    bucket() {
      return { file, getFiles };
    }
  },
}));

const imageKey = 'captures/dep/2026/12/12/event.jpg';

describe('StorageService', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-12T10:00:00.000Z') });
    vi.stubEnv('GCS_BUCKET', 'captures');
    vi.stubEnv('STORAGE_EMULATOR_HOST', '');
    vi.stubEnv('GCS_PUBLIC_ENDPOINT', '');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it('requires a bucket', () => {
    vi.stubEnv('GCS_BUCKET', '');
    expect(() => new StorageService()).toThrow('GCS_BUCKET is required');
  });

  it('sums the image sizes and reuses the result for five minutes', async () => {
    getFiles.mockResolvedValue([
      [{ metadata: { size: '100' } }, { metadata: { size: 50 } }],
    ]);
    const service = new StorageService();

    await expect(service.getTotalBytes()).resolves.toBe(150);
    await expect(service.getTotalBytes()).resolves.toBe(150);
    expect(getFiles).toHaveBeenCalledExactlyOnceWith({ prefix: 'captures/' });

    vi.advanceTimersByTime(5 * 60_000);
    await service.getTotalBytes();
    expect(getFiles).toHaveBeenCalledTimes(2);
  });

  it('does not cache a failed listing', async () => {
    getFiles.mockRejectedValueOnce(new Error('down')).mockResolvedValue([[]]);
    const service = new StorageService();

    await expect(service.getTotalBytes()).rejects.toThrow('down');
    await expect(service.getTotalBytes()).resolves.toBe(0);
  });

  it('uploads with the content type in a single request', async () => {
    const data = Buffer.from('image');
    await new StorageService().uploadImage(imageKey, data, 'image/jpeg');

    expect(file).toHaveBeenCalledWith(imageKey);
    expect(save).toHaveBeenCalledWith(data, {
      contentType: 'image/jpeg',
      resumable: false,
    });
  });

  it('signs a V4 read URL outside the emulator', async () => {
    getSignedUrl.mockResolvedValue(['https://signed.example']);

    await expect(
      new StorageService().getSignedImageUrl(imageKey, 60),
    ).resolves.toEqual({
      url: 'https://signed.example',
      expiresAt: '2026-12-12T10:01:00.000Z',
    });
    expect(getSignedUrl).toHaveBeenCalledWith({
      version: 'v4',
      action: 'read',
      expires: Date.parse('2026-12-12T10:01:00.000Z'),
    });
  });

  it('builds an encoded public URL in emulator mode', async () => {
    vi.stubEnv('STORAGE_EMULATOR_HOST', 'http://gcs:4443');
    vi.stubEnv('GCS_PUBLIC_ENDPOINT', 'http://localhost:4443');

    await expect(
      new StorageService().getSignedImageUrl(imageKey),
    ).resolves.toEqual({
      url: 'http://localhost:4443/download/storage/v1/b/captures/o/captures%2Fdep%2F2026%2F12%2F12%2Fevent.jpg?alt=media',
      expiresAt: '2026-12-12T10:15:00.000Z',
    });
    expect(getSignedUrl).not.toHaveBeenCalled();
  });

  it('falls back to the emulator host as the public endpoint', async () => {
    vi.stubEnv('STORAGE_EMULATOR_HOST', 'http://localhost:4443/');

    const { url } = await new StorageService().getSignedImageUrl('a.jpg');

    expect(url).toMatch(/^http:\/\/localhost:4443\/download\//);
  });
});
