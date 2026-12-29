/* eslint-disable no-process-env */
import { z } from 'zod';

import { logger } from '#src/config/logger.ts';
import { prisma } from '#src/infra/db/prisma.ts';
import { hashPassword } from '#src/modules/auth/service.ts';
import { sha256Hex } from '#src/shared/crypto.ts';

/**
 * Crea un negocio de demostración + sus 2 usuarios (OWNER y CASHIER)
 * y opcionalmente pagos demo (--demo) + dispositivos aprobados para pruebas rápidas.
 */
const SeedEnv = z.object({
  SEED_OWNER_USERNAME: z.string().min(3).toLowerCase(),
  SEED_OWNER_PASSWORD: z.string().min(10, 'Contraseña del dueño: mínimo 10 caracteres'),
  SEED_CASHIER_USERNAME: z.string().min(3).toLowerCase(),
  SEED_CASHIER_PASSWORD: z.string().min(10, 'Contraseña del cajero: mínimo 10 caracteres'),
});

export async function seedUsers(vars: z.infer<typeof SeedEnv> = SeedEnv.parse(process.env)) {
  const existingOwner = await prisma.user.findUnique({
    where: { username: vars.SEED_OWNER_USERNAME },
    include: { business: true },
  });

  const business =
    existingOwner?.business ??
    (await prisma.business.create({ data: { name: 'Bodega Demo' } }));

  const ownerHash = await hashPassword(vars.SEED_OWNER_PASSWORD);
  const cashierHash = await hashPassword(vars.SEED_CASHIER_PASSWORD);

  const owner = await prisma.user.upsert({
    where: { username: vars.SEED_OWNER_USERNAME },
    create: {
      businessId: business.id,
      username: vars.SEED_OWNER_USERNAME,
      displayName: 'Dueño Demo',
      passwordHash: ownerHash,
      role: 'OWNER',
    },
    update: { passwordHash: ownerHash, role: 'OWNER', isActive: true },
  });

  const cashier = await prisma.user.upsert({
    where: { username: vars.SEED_CASHIER_USERNAME },
    create: {
      businessId: business.id,
      username: vars.SEED_CASHIER_USERNAME,
      displayName: 'Cajero Mostrador',
      passwordHash: cashierHash,
      role: 'CASHIER',
    },
    update: { passwordHash: cashierHash, role: 'CASHIER', isActive: true },
  });

  return { business, owner, cashier };
}

async function seedDemoPayments(businessId: string, ownerId: string) {
  const demo = [
    { name: 'Juan Pérez', cents: 2500 },
    { name: 'María Quispe', cents: 1050 },
    { name: 'Carlos Huamán', cents: 4590 },
  ];
  const now = Date.now();
  for (const [i, d] of demo.entries()) {
    const capturedAt = new Date(now - (demo.length - i) * 15 * 60_000);
    const clientId = sha256Hex(`demo-${i}`).slice(0, 32);
    await prisma.payment.upsert({
      where: { businessId_clientId: { businessId, clientId } },
      create: {
        businessId,
        clientId,
        payerName: d.name,
        amountCents: d.cents,
        rawText: `Yape! ${d.name} te envió un pago por S/ ${(d.cents / 100).toFixed(2)}`,
        capturedAt,
        deviceCapturedAt: capturedAt,
        receivedAt: new Date(capturedAt.getTime() + 800),
        createdById: ownerId,
      },
      update: {},
    });
  }
}

if (import.meta.main) {
  try {
    const { business, owner, cashier } = await seedUsers();
    logger.info(`✔ negocio "${business.name}" (${business.id})`);
    logger.info(`✔ usuario ${owner.username} (OWNER)`);
    logger.info(`✔ usuario ${cashier.username} (CASHIER)`);
    if (process.argv.includes('--demo')) {
      await seedDemoPayments(business.id, owner.id);
      logger.info('✔ pagos de demostración creados');
    }
  } finally {
    await prisma.$disconnect();
  }
}
