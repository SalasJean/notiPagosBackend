import { z } from 'zod';

import { InstallationId } from '#src/modules/devices/schema.ts';
import { Timestamp } from '#src/modules/payments/schema.ts';

export const HeartbeatSchema = z.object({
  installationId: InstallationId,
  /** Hora actual del celular (ms o ISO): para calcular su desfase de reloj. */
  deviceTime: Timestamp,
  /** ¿El permiso de acceso a notificaciones sigue activo? */
  listenerEnabled: z.boolean().optional(),
  /** Pagos esperando en la cola offline (Room). */
  pendingQueue: z.number().int().min(0).max(100_000).optional(),
  appVersion: z.string().trim().max(32).optional(),
});

export type HeartbeatInput = z.output<typeof HeartbeatSchema>;
