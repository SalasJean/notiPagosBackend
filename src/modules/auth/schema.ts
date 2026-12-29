import { z } from 'zod';

import { InstallationId } from '#src/modules/devices/schema.ts';

export const Username = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, 'Mínimo 3 caracteres')
  .max(50, 'Máximo 50 caracteres')
  .regex(/^[a-z0-9._-]+$/, 'Solo minúsculas, números, punto, guion y guion bajo');

export const Password = z
  .string()
  .min(8, 'Mínimo 8 caracteres')
  .max(128, 'Máximo 128 caracteres');

/** Registro público exclusivo para dueños (crea su propio negocio aislado). */
export const RegisterOwnerSchema = z.object({
  businessName: z.string().trim().min(2, 'Nombre del negocio muy corto').max(100),
  username: Username,
  password: Password,
  displayName: z.string().trim().min(1).max(80).optional(),
  installationId: InstallationId.optional(),
  deviceName: z.string().trim().max(80).optional(),
  appVersion: z.string().trim().max(32).optional(),
});

export const LoginSchema = z.object({
  username: z.string().trim().toLowerCase().min(3).max(50),
  password: z.string().min(8).max(128),
  installationId: InstallationId.optional(),
  deviceName: z.string().trim().max(80).optional(),
  appVersion: z.string().trim().max(32).optional(),
});

export const RefreshSchema = z.object({
  refreshToken: z.string().min(20).max(200),
});

export const LogoutSchema = z.object({
  refreshToken: z.string().min(20).max(200),
  /** Si se envía, el celular deja de recibir notificaciones push. */
  installationId: InstallationId.optional(),
});

export type RegisterOwnerInput = z.output<typeof RegisterOwnerSchema>;
export type LoginInput = z.output<typeof LoginSchema>;
