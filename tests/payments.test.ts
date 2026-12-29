import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { prisma } from '#src/infra/db/prisma.ts';
import { paymentsService } from '#src/modules/payments/service.ts';
import { sha256Hex } from '#src/shared/crypto.ts';

import {
  api,
  CASHIER_CREDS,
  loginAs,
  OWNER_CREDS,
  useCleanDbPerTest,
} from './support/testHelper.ts';

function makePaymentBody(seed: string, overrides: Record<string, unknown> = {}) {
  return {
    clientId: sha256Hex(seed).slice(0, 32),
    payerName: 'Juan Pérez',
    amountCents: 2550,
    rawText: 'Juan Pérez te envió un pago por S/ 25.50',
    capturedAt: Date.now() - 1000,
    ...overrides,
  };
}

describe('Payments', () => {
  useCleanDbPerTest();

  it('un cajero NO puede crear pagos (403)', async () => {
    const cashier = await loginAs(CASHIER_CREDS);
    const res = await api()
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${cashier.accessToken}`)
      .send(makePaymentBody('cashier-attempt'))
      .expect(403);
    assert.equal(res.body.error.code, 'FORBIDDEN');
  });

  it('crea pago (201), es idempotente al repetir (200) y detecta conflicto (409)', async () => {
    const owner = await loginAs(OWNER_CREDS);
    const body = makePaymentBody('pago-unico-1');

    // Primer envío -> 201
    const first = await api()
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send(body)
      .expect(201);
    assert.equal(first.body.created, true);
    assert.equal(first.body.payment.amountText, 'S/ 25.50');
    assert.equal(first.body.payment.isLate, false);

    // Repetición exacta -> 200, mismo id y 1 solo registro en BD
    const repeat = await api()
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send(body)
      .expect(200);
    assert.equal(repeat.body.created, false);
    assert.equal(repeat.body.payment.id, first.body.payment.id);
    assert.equal(await prisma.payment.count(), 1);
    assert.equal(await prisma.pushJob.count(), 1);

    // Mismo clientId con monto distinto -> 409 CLIENT_ID_CONFLICT
    const conflict = await api()
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ ...body, amountCents: 9999 })
      .expect(409);
    assert.equal(conflict.body.error.code, 'CLIENT_ID_CONFLICT');
  });

  it('dos pagos iguales y seguidos con distinto clientId generan 2 registros', async () => {
    const owner = await loginAs(OWNER_CREDS);
    const ts = Date.now() - 500;

    await api()
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send(makePaymentBody('igual-1', { capturedAt: ts }))
      .expect(201);

    await api()
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send(makePaymentBody('igual-2', { capturedAt: ts }))
      .expect(201);

    assert.equal(await prisma.payment.count(), 2);
  });

  it('20 envíos concurrentes del mismo clientId crean exactamente 1 fila', async () => {
    const owner = await loginAs(OWNER_CREDS);
    const body = makePaymentBody('concurrent-1');

    const responses = await Promise.all(
      Array.from({ length: 20 }, () =>
        api()
          .post('/api/v1/payments')
          .set('Authorization', `Bearer ${owner.accessToken}`)
          .send(body),
      ),
    );

    const statuses = responses.map((r) => r.status);
    assert.equal(statuses.filter((s) => s === 201).length, 1);
    assert.equal(statuses.filter((s) => s === 200).length, 19);
    assert.equal(await prisma.payment.count(), 1);
  });

  it('marca pago como atrasado (isLate) si queued=true o supera el umbral', async () => {
    const owner = await loginAs(OWNER_CREDS);

    const r1 = await api()
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send(makePaymentBody('offline-queued', { queued: true }))
      .expect(201);
    assert.equal(r1.body.payment.isLate, true);

    const r2 = await api()
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send(makePaymentBody('offline-old', { capturedAt: Date.now() - 120_000 }))
      .expect(201);
    assert.equal(r2.body.payment.isLate, true);
  });

  it('corrige desfase de reloj usando sentAt para no marcar atrasado falsamente', async () => {
    const owner = await loginAs(OWNER_CREDS);
    // Celular adelantado o atrasado 10 minutos
    const deviceNow = Date.now() - 10 * 60_000;
    const res = await api()
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send(
        makePaymentBody('skewed-clock', {
          capturedAt: deviceNow - 500,
          sentAt: deviceNow,
        }),
      )
      .expect(201);
    assert.equal(res.body.payment.isLate, false);
  });

  it('GET /payments pagina con cursor seq, calcula resumen del día y oculta rawText al cajero', async () => {
    const owner = await loginAs(OWNER_CREDS);
    const cashier = await loginAs(CASHIER_CREDS);

    for (let i = 1; i <= 3; i++) {
      await api()
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send(makePaymentBody(`list-${i}`, { amountCents: i * 1000 }))
        .expect(201);
    }

    // Página 1 (limit=2) como CASHIER
    const page1 = await api()
      .get('/api/v1/payments?after=0&limit=2&day=today')
      .set('Authorization', `Bearer ${cashier.accessToken}`)
      .expect(200);
    assert.equal(page1.body.items.length, 2);
    assert.equal(page1.body.hasMore, true);
    assert.equal(page1.body.summary.count, 3);
    assert.equal(page1.body.summary.totalCents, 6000);
    assert.equal(page1.body.summary.totalText, 'S/ 60.00');
    assert.equal('rawText' in page1.body.items[0], false);

    // Página 2 usando nextCursor
    const page2 = await api()
      .get(`/api/v1/payments?after=${page1.body.nextCursor}&limit=2`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    assert.equal(page2.body.items.length, 1);
    assert.equal(page2.body.hasMore, false);
    assert.ok(page2.body.items[0].rawText);
  });

  it('POST /payments/:id/delivered solo lo puede llamar CASHIER y es idempotente', async () => {
    const owner = await loginAs(OWNER_CREDS);
    const cashier = await loginAs(CASHIER_CREDS);

    const created = await api()
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send(makePaymentBody('deliver-1'))
      .expect(201);
    const id = created.body.payment.id as string;

    // OWNER no puede confirmar recepción
    await api()
      .post(`/api/v1/payments/${id}/delivered`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(403);

    // CASHIER confirma
    const d1 = await api()
      .post(`/api/v1/payments/${id}/delivered`)
      .set('Authorization', `Bearer ${cashier.accessToken}`)
      .expect(200);
    assert.ok(d1.body.deliveredAt);

    // Segunda confirmación mantiene la misma fecha
    const d2 = await api()
      .post(`/api/v1/payments/${id}/delivered`)
      .set('Authorization', `Bearer ${cashier.accessToken}`)
      .expect(200);
    assert.equal(d2.body.deliveredAt, d1.body.deliveredAt);
  });

  it('rechaza entradas inválidas (422) y cuerpos mayores a 16KB (413)', async () => {
    const owner = await loginAs(OWNER_CREDS);

    await api()
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ clientId: 'corto', payerName: '', amountCents: -50, capturedAt: Date.now() })
      .expect(422);

    await api()
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send(makePaymentBody('big', { rawText: 'x'.repeat(20_000) }))
      .expect(413);
  });

  it('purga rawText de pagos antiguos según retención', async () => {
    const owner = await loginAs(OWNER_CREDS);
    const created = await api()
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send(makePaymentBody('old-raw'))
      .expect(201);

    // Simulamos fecha futura de 35 días
    const future = new Date(Date.now() + 35 * 24 * 60 * 60_000);
    const purged = await paymentsService.purgeOldRawText(future);
    assert.equal(purged, 1);

    const row = await prisma.payment.findUnique({ where: { id: created.body.payment.id } });
    assert.equal(row?.rawText, null);
  });
});
