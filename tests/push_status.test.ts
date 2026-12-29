import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { pino } from 'pino';

import { REDACT_PATHS } from '#src/config/logger.ts';
import { prisma } from '#src/infra/db/prisma.ts';
import { getPushSender } from '#src/infra/push/index.ts';
import { MockPushSender } from '#src/infra/push/MockPushSender.ts';
import { pushService } from '#src/modules/push/service.ts';
import { statusService } from '#src/modules/status/service.ts';
import { sha256Hex } from '#src/shared/crypto.ts';

import {
  api,
  CASHIER_CREDS,
  CASHIER_DEVICE_ID,
  loginAs,
  OWNER_CREDS,
  OWNER_DEVICE_ID,
  useCleanDbPerTest,
} from './support/testHelper.ts';

describe('Push outbox, Devices, Heartbeat & Watchdog (RF6)', () => {
  useCleanDbPerTest();

  it('si FCM falla, el pago queda guardado y el outbox reintenta hasta SENT', async () => {
    const owner = await loginAs(OWNER_CREDS);
    const cashier = await loginAs(CASHIER_CREDS);
    const mock = getPushSender() as MockPushSender;

    await api()
      .put('/api/v1/devices/fcm-token')
      .set('Authorization', `Bearer ${cashier.accessToken}`)
      .send({
        installationId: CASHIER_DEVICE_ID,
        fcmToken: 'valid-cashier-token-1234567890',
        appVersion: '1.0.0',
      })
      .expect(200);

    mock.mode = 'fail';

    await api()
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        clientId: sha256Hex('push-retry-1').slice(0, 32),
        payerName: 'María Quispe',
        amountCents: 1500,
        capturedAt: Date.now() - 500,
      })
      .expect(201);

    await pushService.processDueJobs();
    let job = (await prisma.pushJob.findMany())[0];
    assert.equal(job.status, 'PENDING');
    assert.equal(job.attempts, 1);
    assert.ok(job.nextAttemptAt.getTime() > Date.now());

    mock.mode = 'ok';
    await prisma.pushJob.update({
      where: { id: job.id },
      data: { nextAttemptAt: new Date(Date.now() - 1000) },
    });

    await pushService.processDueJobs();
    job = (await prisma.pushJob.findMany())[0];
    assert.equal(job.status, 'SENT');
    assert.equal(job.attempts, 2);
    assert.equal(mock.log[0].ok, true);
    assert.equal(mock.log[0].data.amountCents, '1500');
  });

  it('elimina tokens FCM reportados como inválidos', async () => {
    const owner = await loginAs(OWNER_CREDS);
    const cashier = await loginAs(CASHIER_CREDS);

    await api()
      .put('/api/v1/devices/fcm-token')
      .set('Authorization', `Bearer ${cashier.accessToken}`)
      .send({
        installationId: CASHIER_DEVICE_ID,
        fcmToken: 'invalid-token-should-be-removed-12345',
      })
      .expect(200);

    await api()
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        clientId: sha256Hex('invalid-token-test').slice(0, 32),
        payerName: 'Pedro',
        amountCents: 500,
        capturedAt: Date.now() - 200,
      })
      .expect(201);

    await pushService.processDueJobs();
    const device = await prisma.device.findUnique({
      where: { installationId: CASHIER_DEVICE_ID },
    });
    assert.equal(device?.fcmToken, null);
  });

  it('heartbeat actualiza estado y el watchdog avisa una vez al caer y una vez al volver', async () => {
    const owner = await loginAs(OWNER_CREDS);
    const cashier = await loginAs(CASHIER_CREDS);

    await api()
      .post('/api/v1/heartbeat')
      .set('Authorization', `Bearer ${cashier.accessToken}`)
      .send({ installationId: CASHIER_DEVICE_ID, deviceTime: Date.now() })
      .expect(403);

    const hb = await api()
      .post('/api/v1/heartbeat')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        installationId: OWNER_DEVICE_ID,
        deviceTime: Date.now() - 2000,
        listenerEnabled: true,
        pendingQueue: 0,
      })
      .expect(200);
    assert.ok(hb.body.clockOffsetMs >= 1500);

    const status = await api()
      .get('/api/v1/status')
      .set('Authorization', `Bearer ${cashier.accessToken}`)
      .expect(200);
    assert.equal(status.body.ownerOnline, true);
    assert.equal(status.body.listenerEnabled, true);

    const later = new Date(Date.now() + 40 * 60_000);
    const c1 = await statusService.checkOwnerPresence(owner.business.id, later);
    assert.deepEqual(c1, { online: false, changed: true });

    const c2 = await statusService.checkOwnerPresence(
      owner.business.id,
      new Date(later.getTime() + 60_000),
    );
    assert.deepEqual(c2, { online: false, changed: false });
    assert.equal(await prisma.pushJob.count({ where: { kind: 'OWNER_OFFLINE' } }), 1);

    await api()
      .post('/api/v1/heartbeat')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ installationId: OWNER_DEVICE_ID, deviceTime: Date.now() })
      .expect(200);
    assert.equal(await prisma.pushJob.count({ where: { kind: 'OWNER_ONLINE' } }), 1);
  });

  it('el logger redacta datos personales y secretos', () => {
    const lines: string[] = [];
    const testLogger = pino(
      { redact: { paths: REDACT_PATHS, censor: '[REDACTED]' } },
      { write: (chunk) => lines.push(chunk) },
    );

    testLogger.info({
      user: {
        payerName: 'Carlos Secret',
        rawText: 'Carlos te envió S/ 99',
        password: 'mi-clave-secreta',
        accessToken: 'jwt-secreto',
        fcmToken: 'fcm-secreto',
      },
    });

    const out = lines.join('');
    assert.equal(out.includes('Carlos Secret'), false);
    assert.equal(out.includes('mi-clave-secreta'), false);
    assert.equal(out.includes('jwt-secreto'), false);
    assert.equal(out.includes('fcm-secreto'), false);
    assert.ok(out.includes('[REDACTED]'));
  });
});
