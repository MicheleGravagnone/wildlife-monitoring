import { useTestApp } from '../support/test-app.js';

describe('Detection stream HTTP API', () => {
  const api = useTestApp();

  /** Opens the stream and reads it until `text` shows up */
  async function openStream(headers: Record<string, string>) {
    const abort = new AbortController();
    const response = await fetch(
      `${await api.listen()}/api/v1/detections/stream`,
      { headers, signal: abort.signal },
    );
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let received = '';
    const until = async (text: string) => {
      while (!received.includes(text)) {
        const { value, done } = await reader.read();
        if (done) break;
        received += decoder.decode(value, { stream: true });
      }
      return received;
    };
    return { response, until, close: () => abort.abort() };
  }

  it('requires a session', async () => {
    await api.http().get('/api/v1/detections/stream').expect(401);
  });

  it('sends a detection stored while connected', async () => {
    const { cookie } = await api.createSession();
    const stream = await openStream({ Cookie: cookie });
    expect(stream.response.headers.get('content-type')).toContain(
      'text/event-stream',
    );
    await stream.until(': connected');

    const stored = await api.createDetection();
    const received = await stream.until(`id: ${stored.id}\n`);
    stream.close();

    expect(received).toContain(`id: ${stored.id}\nevent: detection\ndata: `);
    expect(received).toContain('"deviceId":"e2e-');
  });

  it('replays what was stored after Last-Event-ID', async () => {
    const { cookie } = await api.createSession();
    const seen = await api.createDetection();
    const missed = await api.createDetection();

    const stream = await openStream({
      Cookie: cookie,
      'Last-Event-ID': seen.id,
    });
    const received = await stream.until(`id: ${missed.id}\n`);
    stream.close();

    expect(received).toContain(`id: ${missed.id}\n`);
    expect(received).not.toContain(`id: ${seen.id}\n`);
  });
});
