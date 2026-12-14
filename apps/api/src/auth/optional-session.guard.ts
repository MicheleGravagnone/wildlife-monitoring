import {
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { AuthService } from './auth.service.js';
import {
  readSessionToken,
  type AuthenticatedRequest,
} from './authenticated-request.js';

/**
 * For public routes that answer signed-in users differently. It never rejects:
 * without a valid session, request.user stays undefined.
 */
@Injectable()
export class OptionalSessionGuard implements CanActivate {
  constructor(private readonly authService: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = readSessionToken(request);
    const user = token ? await this.authService.findUser(token) : null;
    if (user) request.user = user;
    return true;
  }
}
