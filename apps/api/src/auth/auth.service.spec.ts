import { UnauthorizedException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service.js';
import { AuthService } from './auth.service.js';
import { verifyPassword } from './password.js';

// Keeps the real implementation and records the calls.
vi.mock('./password.js', { spy: true });

describe('AuthService.login', () => {
  it('still runs scrypt when the email is unknown', async () => {
    const prisma = {
      user: { findUnique: vi.fn().mockResolvedValue(null) },
    } as unknown as PrismaService;
    const service = new AuthService(prisma);

    await expect(
      service.login({ email: 'nobody@example.com', password: 'secret' }),
    ).rejects.toThrow(UnauthorizedException);

    expect(verifyPassword).toHaveBeenCalledExactlyOnceWith(
      'secret',
      expect.stringMatching(/^scrypt\$16384\$8\$1\$/),
    );
  });
});
