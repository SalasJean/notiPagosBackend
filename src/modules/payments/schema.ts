import { z } from 'zod';

import { InstallationId } from '#src/modules/devices/schema.ts';

/** Acepta epoch en milisegundos (como lo da Android) o fecha ISO-8601. */
export const Timestamp = z
  .union([
    z.number().int().positive(),
    z.iso.datetime({ offset: true }),
  ])
  .transform((v) => new Date(v));

export const CreatePaymentSchema = z.object({
  /** SHA-256 recortado que genera YapeParser.kt (32 hex). */
  clientId: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-f0-9]{32,64}$/, 'clientId debe ser hexadecimal de 32 a 64 caracteres'),
  payerName: z.string().trim().min(1).max(120),
  /** Monto en céntimos: S/ 25.50 -> 2550. Tope de seguridad: S/ 50,000. */
  amountCents: z.number().int().positive().max(5_000_000),
  rawText: z.string().max(500).optional(),
  source: z.literal('YAPE').default('YAPE'),
  /** Hora de captura según el reloj del celular. */
  capturedAt: Timestamp,
  /** Hora del celular al enviar: permite corregir su desfase de reloj. */
  sentAt: Timestamp.optional(),
  /** true si el pago estuvo en la cola offline (sin internet). */
  queued: z.boolean().default(false),
  installationId: InstallationId.optional(),
});

export const ListPaymentsQuerySchema = z.object({
  after: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  /** "today" o YYYY-MM-DD (día de Lima). */
  day: z
    .union([z.literal('today'), z.iso.date()])
    .optional(),
});

export const PaymentIdParamsSchema = z.object({
  id: z.uuid('id debe ser un UUID'),
});

export type CreatePaymentInput = z.output<typeof CreatePaymentSchema>;
export type ListPaymentsQuery = z.output<typeof ListPaymentsQuerySchema>;
