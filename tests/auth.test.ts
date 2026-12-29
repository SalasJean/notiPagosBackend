import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { prisma } from '#src/infra/db/prisma.ts';

import {
  api,
  CASHIER_CREDS,
  loginAs,
  OWNER_CREDS,
  useCleanDbPerTest,
} from './support/testHelper.ts';

describe('Health & Auth', () => {
  useCleanDbPerTest();

  it('GET /health responde 200 con db up y cabeceras de seguridad', async () => {
    const res = await api().get('/health').expect(200);
    assert.equal(res.body.status, 'ok');
    assert.equal(res.body.db, 'up');
    assert.equal(res.headers['x-powered-by'], undefined);
    assert.ok(res.headers['x-content-type-options']);
  });

  it('login exitoso para OWNER y CASHIER', async () => {
    const owner = await loginAs(OWNER_CREDS);
    assert.equal(owner.user.role, 'OWNER');
    assert.ok(owner.accessToken);
    assert.ok(owner.refreshToken);

    const cashier = await loginAs(CASHIER_CREDS);
    assert.equal(cashier.user.role, 'CASHIER');
  });

  it('rechaza credenciales incorrectas o usuario inexistente con 401', async () => {
    const r1 = await api()
      .post('/api/v1/auth/login')
      .send({ username: OWNER_CREDS.username, password: 'WrongPassword123' })
      .expect(401);
    assert.equal(r1.body.error.code, 'INVALID_CREDENTIALS');

    const r2 = await api()
      .post('/api/v1/auth/login')
      .send({ username: 'noexiste', password: 'WrongPassword123' })
      .expect(401);
    assert.equal(r2.body.error.code, 'INVALID_CREDENTIALS');
  });

  it('bloquea fuerza bruta en login con 429 después del límite de fallos', async () => {
    const badUser = { username: 'bruteuser', password: 'WrongPassword123' };
    for (let i = 0; i < 5; i++) {
      await api().post('/api/v1/auth/login').send(badUser).expect(401);
    }
    const blocked = await api().post('/api/v1/auth/login').send(badUser).expect(429);
    assert.equal(blocked.body.error.code, 'TOO_MANY_REQUESTS');
  });

  it('rota el refresh token y revoca toda la familia si se reusa uno viejo', async () => {
    const s1 = await loginAs(OWNER_CREDS);

    // Rotación válida -> s2
    const r2 = await api()
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: s1.refreshToken })
      .expect(200);
    const s2 = r2.body as { accessToken: string; refreshToken: string };
    assert.notEqual(s2.refreshToken, s1.refreshToken);

    // Atacante reusa s1 -> 401 REFRESH_TOKEN_REUSED y revoca la familia completa
    const reuse = await api()
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: s1.refreshToken })
      .expect(401);
    assert.equal(reuse.body.error.code, 'REFRESH_TOKEN_REUSED');

    // Ahora s2 (que era válido) también quedó revocado
    const afterRevoke = await api()
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: s2.refreshToken })
      .expect(401);
    assert.equal(afterRevoke.body.error.code, 'REFRESH_TOKEN_REUSED');
  });

  it('logout revoca el refresh token y limpia el FCM token del celular', async () => {
    const session = await loginAs(CASHIER_CREDS);

    await api()
      .put('/api/v1/devices/fcm-token')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({
        installationId: 'cashier-phone-01',
        fcmToken: 'fcm-token-cashier-1234567890abcdef',
      })
      .expect(200);

    await api()
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({
        refreshToken: session.refreshToken,
        installationId: 'cashier-phone-01',
      })
      .expect(204);

    // Refresh revocado
    await api()
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: session.refreshToken })
      .expect(401);

    // FCM token limpiado
    const device = await prisma.device.findUnique({
      where: { installationId: 'cashier-phone-01' },
    });
    assert.equal(device?.fcmToken, null);
  });

  it('rechaza peticiones sin token o con token inválido', async () => {
    await api().get('/api/v1/payments').expect(401);
    await api()
      .get('/api/v1/payments')
      .set('Authorization', 'Bearer token-basura')
      .expect(401);
  });
});
