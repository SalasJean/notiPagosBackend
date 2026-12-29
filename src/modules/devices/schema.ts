import { z } from 'zod';

export const InstallationId = z
  .string()
  .trim()
  .min(8)
  .max(64)
  .regex(/^[A-Za-z0-9._-]+$/, 'Solo letras, números, punto, guion y guion bajo');

export const RegisterFcmTokenSchema = z.object({
  installationId: InstallationId,
  fcmToken: z.string().trim().min(20).max(4096),
  appVersion: z.string().trim().max(32).optional(),
  deviceName: z.string().trim().max(80).optional(),
});

export const DeviceIdParamsSchema = z.object({
  id: z.uuid('id debe ser un UUID'),
});

export const UpdateDeviceSchema = z.object({
  deviceName: z.string().trim().min(1, 'Ingresa un nombre para el móvil').max(80),
});

export type RegisterFcmTokenInput = z.output<typeof RegisterFcmTokenSchema>;
export type UpdateDeviceInput = z.output<typeof UpdateDeviceSchema>;
