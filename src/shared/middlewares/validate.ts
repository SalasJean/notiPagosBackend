import { z } from 'zod';

import { Errors } from '#src/shared/errors.ts';

/**
 * Valida datos de entrada (body, query o params) con un esquema Zod.
 * Devuelve el dato ya tipado y transformado, o lanza 422 VALIDATION_ERROR.
 *
 *   const body = parseInput(LoginSchema, req.body);
 */
export function parseInput<S extends z.ZodType>(
  schema: S,
  data: unknown,
): z.output<S> {
  const result = schema.safeParse(data ?? {});
  if (!result.success) {
    throw Errors.validation(
      result.error.issues.map((i) => ({
        field: i.path.join('.') || '(root)',
        message: i.message,
      })),
    );
  }
  return result.data;
}
