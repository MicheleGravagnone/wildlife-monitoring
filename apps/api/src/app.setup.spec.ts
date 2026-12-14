import { readProxyHops } from './app.setup.js';

describe('readProxyHops', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    [undefined, 0],
    ['', 0],
    ['0', 0],
    ['1', 1],
    ['2', 2],
  ])('reads %j as %i', (value, hops) => {
    vi.stubEnv('TRUST_PROXY_HOPS', value);

    expect(readProxyHops()).toBe(hops);
  });

  it.each(['abc', '-1', '1.5', ' ', '1 ', 'true', '0x1'])(
    'refuses %j',
    (value) => {
      vi.stubEnv('TRUST_PROXY_HOPS', value);

      expect(() => readProxyHops()).toThrow('TRUST_PROXY_HOPS');
    },
  );
});
