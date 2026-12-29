import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { getPushSender } from '#src/infra/push/index.ts';
import { MockPushSender } from '#src/infra/push/MockPushSender.ts';
import { pushService } from '#src/modules/push/service.ts';
import { sha256Hex } from '#src/shared/crypto.ts';

import { api, useCleanDbPerTest } from './support/testHelper.ts';

describe('Multi-negocio, Registro de Dueño, Cajeros y Gestión de Móviles', () => {
  useCleanDbPerTest();

  it('flujo sin fricción: dueño crea cajero habilitado -> entra directo APPROVED, dueño edita móvil y puede revocar/re-aprobar', async () => {
    // 1. Dueño se registra (crea negocio y auto-aprueba su móvil)
    const reg = await api()
      .post('/api/v1/auth/register')
      .send({
        businessName: 'Cafetería Central',
        username: 'dueno_cafe',
        password: 'Password#1234',
        displayName: 'Pedro Dueño',
        installationId: 'cafe-owner-phone',
        deviceName: 'Pixel 8 Pedro',
      })
      .expect(201);
    assert.equal(reg.body.user.role, 'OWNER');
    assert.equal(reg.body.business.name, 'Cafetería Central');
    assert.equal(reg.body.deviceStatus, 'APPROVED');
    const ownerToken = reg.body.accessToken as string;

    // 2. Dueño crea cajero habilitado (isActive = true por defecto)
    const cashierCreated = await api()
      .post('/api/v1/cashiers')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        username: 'cajero_cafe',
        password: 'Cajero#12345',
        displayName: 'Lucía Mostrador',
      })
      .expect(201);
    assert.equal(cashierCreated.body.username, 'cajero_cafe');
    assert.equal(cashierCreated.body.isActive, true);

    // 3. Cajero habilitado inicia sesión en su móvil -> queda APPROVED de inmediato (cero fricción)
    const cashierLogin = await api()
      .post('/api/v1/auth/login')
      .send({
        username: 'cajero_cafe',
        password: 'Cajero#12345',
        installationId: 'cafe-cashier-new-phone',
        deviceName: 'Motorola G54',
      })
      .expect(200);
    assert.equal(cashierLogin.body.deviceStatus, 'APPROVED');
    const cashierToken = cashierLogin.body.accessToken as string;
    const cashierRefresh = cashierLogin.body.refreshToken as string;

    // 4. Cajero puede operar al instante (pagos, status, FCM), pero NO gestionar cajeros ni móviles
    await api()
      .get('/api/v1/payments')
      .set('Authorization', `Bearer ${cashierToken}`)
      .expect(200);
    await api()
      .get('/api/v1/status')
      .set('Authorization', `Bearer ${cashierToken}`)
      .expect(200);
    await api()
      .get('/api/v1/cashiers')
      .set('Authorization', `Bearer ${cashierToken}`)
      .expect(403);

    // 5. Dueño lista móviles y EDITA el nombre del móvil del cajero (Ticket 1)
    const listDev = await api()
      .get('/api/v1/devices')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    const cashierDevice = (listDev.body.items as { id: string; installationId: string }[]).find(
      (d) => d.installationId === 'cafe-cashier-new-phone',
    );
    assert.ok(cashierDevice);

    const edited = await api()
      .patch(`/api/v1/devices/${cashierDevice.id}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ deviceName: 'Caja Principal 1' })
      .expect(200);
    assert.equal(edited.body.deviceName, 'Caja Principal 1');

    // Un nuevo login del mismo móvil conserva el nombre editado por el dueño
    await api()
      .post('/api/v1/auth/login')
      .send({
        username: 'cajero_cafe',
        password: 'Cajero#12345',
        installationId: 'cafe-cashier-new-phone',
        deviceName: 'Motorola G54',
      })
      .expect(200);
    const listAfterLogin = await api()
      .get('/api/v1/devices')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    const kept = (listAfterLogin.body.items as { id: string; deviceName: string }[]).find(
      (d) => d.id === cashierDevice.id,
    );
    assert.equal(kept?.deviceName, 'Caja Principal 1');

    // 6. Dueño revoca el móvil -> queda bloqueado al instante y un nuevo login también se rechaza
    await api()
      .post(`/api/v1/devices/${cashierDevice.id}/revoke`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    const afterRevoke = await api()
      .get('/api/v1/payments')
      .set('Authorization', `Bearer ${cashierToken}`)
      .expect(403);
    assert.equal(afterRevoke.body.error.code, 'DEVICE_REVOKED');

    await api()
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: cashierRefresh })
      .expect(401);

    const loginRevoked = await api()
      .post('/api/v1/auth/login')
      .send({
        username: 'cajero_cafe',
        password: 'Cajero#12345',
        installationId: 'cafe-cashier-new-phone',
      })
      .expect(403);
    assert.equal(loginRevoked.body.error.code, 'DEVICE_REVOKED');

    // 7. Dueño puede volver a aprobar ese móvil revocado
    const reApproved = await api()
      .post(`/api/v1/devices/${cashierDevice.id}/approve`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    assert.equal(reApproved.body.status, 'APPROVED');
  });

  it('aislamiento estricto multi-negocio: Negocio A y Negocio B nunca se mezclan', async () => {
    const ownerA = await api()
      .post('/api/v1/auth/register')
      .send({
        businessName: 'Bodega Alfa',
        username: 'owner_alfa',
        password: 'Password#Alfa1',
        installationId: 'alfa-owner-01',
      })
      .expect(201);

    const ownerB = await api()
      .post('/api/v1/auth/register')
      .send({
        businessName: 'Bodega Beta',
        username: 'owner_beta',
        password: 'Password#Beta1',
        installationId: 'beta-owner-01',
      })
      .expect(201);

    await api()
      .post('/api/v1/cashiers')
      .set('Authorization', `Bearer ${ownerB.body.accessToken}`)
      .send({ username: 'cajero_beta', password: 'Password#Beta2' })
      .expect(201);

    // Cajero B entra directo APPROVED (sin paso extra)
    const cashierB = await api()
      .post('/api/v1/auth/login')
      .send({
        username: 'cajero_beta',
        password: 'Password#Beta2',
        installationId: 'beta-cashier-01',
      })
      .expect(200);
    assert.equal(cashierB.body.deviceStatus, 'APPROVED');

    const devicesB = await api()
      .get('/api/v1/devices')
      .set('Authorization', `Bearer ${ownerB.body.accessToken}`)
      .expect(200);
    const betaCashierDev = (devicesB.body.items as { id: string; installationId: string }[]).find(
      (d) => d.installationId === 'beta-cashier-01',
    )!;

    await api()
      .put('/api/v1/devices/fcm-token')
      .set('Authorization', `Bearer ${cashierB.body.accessToken}`)
      .send({
        installationId: 'beta-cashier-01',
        fcmToken: 'beta-cashier-fcm-token-1234567890',
      })
      .expect(200);

    const payA = await api()
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${ownerA.body.accessToken}`)
      .send({
        clientId: sha256Hex('pago-solo-alfa').slice(0, 32),
        payerName: 'Cliente Alfa',
        amountCents: 5000,
        capturedAt: Date.now() - 500,
      })
      .expect(201);

    const listB = await api()
      .get('/api/v1/payments')
      .set('Authorization', `Bearer ${cashierB.body.accessToken}`)
      .expect(200);
    assert.equal(listB.body.items.length, 0);

    await api()
      .post(`/api/v1/payments/${payA.body.payment.id}/delivered`)
      .set('Authorization', `Bearer ${cashierB.body.accessToken}`)
      .expect(404);

    // Dueño A NO puede editar ni revocar el móvil del Negocio B
    await api()
      .patch(`/api/v1/devices/${betaCashierDev.id}`)
      .set('Authorization', `Bearer ${ownerA.body.accessToken}`)
      .send({ deviceName: 'Hackeado' })
      .expect(404);

    await api()
      .post(`/api/v1/devices/${betaCashierDev.id}/revoke`)
      .set('Authorization', `Bearer ${ownerA.body.accessToken}`)
      .expect(404);

    const mock = getPushSender() as MockPushSender;
    await pushService.processDueJobs();
    assert.equal(mock.log.length, 0);
  });

  it('cajero creado deshabilitado no puede entrar hasta que el dueño lo habilite', async () => {
    const owner = await api()
      .post('/api/v1/auth/register')
      .send({
        businessName: 'Tienda Norte',
        username: 'owner_norte',
        password: 'Password#Norte1',
        installationId: 'norte-owner-01',
      })
      .expect(201);

    const created = await api()
      .post('/api/v1/cashiers')
      .set('Authorization', `Bearer ${owner.body.accessToken}`)
      .send({ username: 'cajero_norte', password: 'Password#Norte2', isActive: false })
      .expect(201);
    assert.equal(created.body.isActive, false);

    // Mientras esté deshabilitado -> 403 ACCOUNT_DISABLED
    const blocked = await api()
      .post('/api/v1/auth/login')
      .send({
        username: 'cajero_norte',
        password: 'Password#Norte2',
        installationId: 'norte-cashier-01',
      })
      .expect(403);
    assert.equal(blocked.body.error.code, 'ACCOUNT_DISABLED');

    // Dueño presiona habilitar (isActive = true) -> cajero ya entra directo APPROVED
    await api()
      .patch(`/api/v1/cashiers/${created.body.id}`)
      .set('Authorization', `Bearer ${owner.body.accessToken}`)
      .send({ isActive: true })
      .expect(200);

    const session = await api()
      .post('/api/v1/auth/login')
      .send({
        username: 'cajero_norte',
        password: 'Password#Norte2',
        installationId: 'norte-cashier-01',
      })
      .expect(200);
    assert.equal(session.body.deviceStatus, 'APPROVED');

    // Si el dueño edita usuario, nombre y contraseña del cajero -> puede entrar con las nuevas credenciales
    const editedCashier = await api()
      .patch(`/api/v1/cashiers/${created.body.id}`)
      .set('Authorization', `Bearer ${owner.body.accessToken}`)
      .send({
        username: 'cajero_norte_2',
        displayName: 'Cajero Turno Tarde',
        password: 'NuevaClave#2026',
        isActive: true,
      })
      .expect(200);
    assert.equal(editedCashier.body.username, 'cajero_norte_2');

    await api()
      .post('/api/v1/auth/login')
      .send({
        username: 'cajero_norte_2',
        password: 'NuevaClave#2026',
        installationId: 'norte-cashier-01',
      })
      .expect(200);

    // Si el dueño lo vuelve a deshabilitar -> cierra su sesión y bloquea login
    await api()
      .patch(`/api/v1/cashiers/${created.body.id}`)
      .set('Authorization', `Bearer ${owner.body.accessToken}`)
      .send({ isActive: false })
      .expect(200);

    await api()
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: session.body.refreshToken })
      .expect(401);
  });
});
