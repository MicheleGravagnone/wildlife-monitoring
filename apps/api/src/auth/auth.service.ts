import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import type { LoginDto } from './dto/login.dto.js';
import { hashPassword, verifyPassword } from './password.js';
import { toPublicUser, type PublicUser } from './public-user.js';
import {
  createSessionToken,
  hashSessionToken,
  SESSION_TTL_MS,
} from './session.js';

@Injectable()
export class AuthService {
  /** Verified against when the email is unknown, so both failures cost the same. */
  private readonly dummyHash = hashPassword(createSessionToken());

  constructor(private readonly prisma: PrismaService) {}

  async login({ email, password }: LoginDto) {
    const user = await this.prisma.user.findUnique({ where: { email } });
    const valid = await verifyPassword(
      password,
      user?.passwordHash ?? (await this.dummyHash),
    );
    if (!user || !valid) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const token = createSessionToken();
    await this.prisma.session.create({
      data: {
        tokenHash: hashSessionToken(token),
        userId: user.id,
        expiresAt: new Date(Date.now() + SESSION_TTL_MS),
      },
    });
    return { token, user: toPublicUser(user) };
  }

  async logout(token: string): Promise<void> {
    await this.prisma.session.deleteMany({
      where: { tokenHash: hashSessionToken(token) },
    });
  }

  /** The user behind a session token, or null if it is unknown or expired. */
  async findUser(token: string): Promise<PublicUser | null> {
    const session = await this.prisma.session.findUnique({
      where: { tokenHash: hashSessionToken(token) },
      include: { user: true },
    });
    if (!session || session.expiresAt <= new Date()) return null;
    return toPublicUser(session.user);
  }
}
