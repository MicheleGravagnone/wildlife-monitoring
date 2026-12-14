import { UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RequireServiceToken } from './require-service-token.decorator.js';
import { ServiceTokenGuard } from './service-token.guard.js';

class Routes {
  @RequireServiceToken('provisioning')
  provisioning() {}

  @RequireServiceToken('ingestion')
  ingestion() {}

  unscoped() {}
}

function context(route: keyof Routes, authorization?: string) {
  return {
    getHandler: () => Routes.prototype[route],
    getClass: () => Routes,
    switchToHttp: () => ({
      getRequest: () => ({ headers: { authorization } }),
    }),
  } as unknown as ExecutionContext;
}

describe('ServiceTokenGuard', () => {
  let guard: ServiceTokenGuard;

  beforeEach(() => {
    vi.stubEnv('PROVISIONING_TOKEN', 'provisioning-secret');
    vi.stubEnv('INGESTION_TOKEN', 'ingestion-secret');
    guard = new ServiceTokenGuard(new Reflector());
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each(['provisioning', 'ingestion'] as const)(
    'accepts the %s token on its own routes',
    (scope) => {
      expect(guard.canActivate(context(scope, `Bearer ${scope}-secret`))).toBe(
        true,
      );
    },
  );

  it.each([
    ['a missing header', undefined],
    ['an empty header', ''],
    ['another scheme', 'Basic provisioning-secret'],
    ['no scheme', 'provisioning-secret'],
    ['a scheme without a token', 'Bearer'],
    ['an empty token', 'Bearer '],
    ['two spaces', 'Bearer  provisioning-secret'],
    ['leading text', 'x Bearer provisioning-secret'],
    ['trailing text', 'Bearer provisioning-secret extra'],
    ['a trailing newline', 'Bearer provisioning-secret\n'],
    ['a wrong token', 'Bearer wrong'],
    ['a token prefix', 'Bearer provisioning-secre'],
    ['the ingestion token', 'Bearer ingestion-secret'],
  ])('rejects %s', (_name, header) => {
    expect(() => guard.canActivate(context('provisioning', header))).toThrow(
      new UnauthorizedException(),
    );
  });

  it.each(['bearer', 'BEARER'])(
    'accepts the scheme written as %s',
    (scheme) => {
      const header = `${scheme} provisioning-secret`;
      expect(guard.canActivate(context('provisioning', header))).toBe(true);
    },
  );

  it('rejects the provisioning token on an ingestion route', () => {
    expect(() =>
      guard.canActivate(context('ingestion', 'Bearer provisioning-secret')),
    ).toThrow(UnauthorizedException);
  });

  it('rejects a route that declares no scope', () => {
    expect(() =>
      guard.canActivate(context('unscoped', 'Bearer provisioning-secret')),
    ).toThrow(UnauthorizedException);
  });

  it('fails at startup when both scopes share a token', () => {
    vi.stubEnv('INGESTION_TOKEN', 'provisioning-secret');
    expect(() => new ServiceTokenGuard(new Reflector())).toThrow('must differ');
  });

  describe.each(['PROVISIONING_TOKEN', 'INGESTION_TOKEN'])('%s', (name) => {
    it.each([
      ['unset', undefined],
      ['empty', ''],
      ['only whitespace', '  \n'],
      ['padded with whitespace', 'secret\n'],
    ])('fails at startup when %s', (_case, value) => {
      vi.stubEnv(name, value);
      expect(() => new ServiceTokenGuard(new Reflector())).toThrow(name);
    });
  });
});
