import type { User } from '../generated/prisma/client.js';

export type PublicUser = Pick<
  User,
  'id' | 'name' | 'surname' | 'email' | 'role'
>;

/** Lists the fields to expose, so a new column stays private by default. */
export const toPublicUser = ({
  id,
  name,
  surname,
  email,
  role,
}: User): PublicUser => ({ id, name, surname, email, role });
