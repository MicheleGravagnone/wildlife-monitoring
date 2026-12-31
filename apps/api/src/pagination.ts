import { z } from 'zod';

/** The `page` and `pageSize` parameters, with the limits in openapi.yaml */
export const pageQueryShape = {
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
};

export type PageQuery = { page: number; pageSize: number };

export type Page<T> = PageQuery & { items: T[]; total: number };

/** Prisma's `skip` and `take` for a 1-based page */
export const pageWindow = ({ page, pageSize }: PageQuery) => ({
  skip: (page - 1) * pageSize,
  take: pageSize,
});
