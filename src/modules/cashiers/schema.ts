import { z } from 'zod';

import { Password, Username } from '#src/modules/auth/schema.ts';

export const CreateCashierSchema = z.object({
  username: Username,
  password: Password,
  displayName: z.string().trim().min(1).max(80).optional(),
  isActive: z.boolean().default(true),
});

export const UpdateCashierSchema = z
  .object({
    username: Username.optional(),
    displayName: z.string().trim().min(1).max(80).optional(),
    password: Password.optional(),
    isActive: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Envía al menos un campo para actualizar');

export const CashierIdParamsSchema = z.object({
  id: z.uuid('id debe ser un UUID'),
});

export type CreateCashierInput = z.output<typeof CreateCashierSchema>;
export type UpdateCashierInput = z.output<typeof UpdateCashierSchema>;
