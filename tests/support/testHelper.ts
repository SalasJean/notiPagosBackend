import { after, before, beforeEach } from 'node:test';
import supertest from 'supertest';

import { createApp } from '#src/app.ts';
import { prisma } from '#src/infra/db/prisma.ts';
import { seedUsers } from '#src/infra/db/seed.ts';
import { getPushSender } from '#src/infra/push/index.ts';
import { MockPushSender } from '#src/infra/push/MockPushSender.ts';

export const OWNER_CREDS = {
  username: 'dueno',
  password: 'Dueno#2026Seguro',
};

export const CASHIER_CREDS = {
  username: 'cajero',
  password: 'Cajero#2026Seguro',
};

export const OWNER_DEVICE_ID = 'owner-phone-01';
export const CASHIER_DEVICE_ID = 'cashier-phone-01';

export const app = createApp();
export const api = () => supertest(app);

export async function resetDb() {
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE push_jobs, payments, refresh_tokens, devices, users, businesses RESTART IDENTITY CASCADE',
  );
  const sender = getPushSender();
  if (sender instanceof MockPushSender) sender.reset();
}

export async function resetAndSeed() {
  await resetDb();
  const { business, owner, cashier } = await seedUsers({
    SEED_OWNER_USERNAME: OWNER_CREDS.username,
    SEED_OWNER_PASSWORD: OWNER_CREDS.password,
    SEED_CASHIER_USERNAME: CASHIER_CREDS.username,
    SEED_CASHIER_PASSWORD: CASHIER_CREDS.password,
  });

  // Pre-aprobar los dispositivos de prueba por defecto para tests de flujo principal
  const now = new Date();
  await prisma.device.createMany({
    data: [
      {
        businessId: business.id,
        userId: owner.id,
        installationId: OWNER_DEVICE_ID,
        deviceName: 'Samsung Dueño',
        status: 'APPROVED',
        approvedAt: now,
        approvedById: owner.id,
      },
      {
        businessId: business.id,
        userId: cashier.id,
        installationId: CASHIER_DEVICE_ID,
        deviceName: 'Xiaomi Cajero',
        status: 'APPROVED',
        approvedAt: now,
        approvedById: owner.id,
      },
    ],
  });

  return { business, owner, cashier };
}

export async function loginAs(
  creds: { username: string; password: string },
  installationId?: string,
) {
  const defaultIid =
    creds.username === OWNER_CREDS.username
      ? OWNER_DEVICE_ID
      : creds.username === CASHIER_CREDS.username
        ? CASHIER_DEVICE_ID
        : undefined;
  const iid = installationId ?? defaultIid;
  const res = await api()
    .post('/api/v1/auth/login')
    .send({ ...creds, ...(iid ? { installationId: iid } : {}) })
    .expect(200);
  return res.body as {
    accessToken: string;
    accessTokenExpiresIn: number;
    refreshToken: string;
    deviceStatus: 'PENDING' | 'APPROVED' | 'REVOKED' | null;
    user: { id: string; username: string; displayName: string | null; role: 'OWNER' | 'CASHIER' };
    business: { id: string; name: string };
  };
}

/** Hooks estándar para cada archivo de pruebas. */
export function useCleanDbPerTest() {
  before(async () => {
    await prisma.$connect();
  });
  beforeEach(async () => {
    await resetAndSeed();
  });
  after(async () => {
    await prisma.$disconnect();
  });
}
