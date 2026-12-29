import { hash, verify } from '@node-rs/argon2';
import { randomUUID } from 'node:crypto';

import { env } from '#src/config/env.ts';
import { logger } from '#src/config/logger.ts';
import { Prisma } from '#src/generated/prisma/client.ts';
import type { DeviceStatus, Role } from '#src/generated/prisma/enums.ts';
import { devicesRepository } from '#src/modules/devices/repository.ts';
import { randomToken, sha256Hex } from '#src/shared/crypto.ts';
import { Errors } from '#src/shared/errors.ts';
import { days } from '#src/shared/time.ts';

import { authRepository } from './repository.ts';
import type { LoginInput, RegisterOwnerInput } from './schema.ts';
import { signAccessToken } from './tokens.ts';

/** Parámetros argon2id (OWASP: m=19 MiB, t=2, p=1). */
const ARGON_OPTS = { memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

export const hashPassword = (plain: string) => hash(plain, ARGON_OPTS);

// Hash ficticio para que un usuario inexistente tarde lo mismo (anti-enumeración)
const dummyHashPromise = hashPassword('usuario-inexistente-dummy');

interface SessionUser {
  id: string;
  businessId: string;
  username: string;
  displayName: string | null;
  role: Role;
  business: { id: string; name: string };
}

function issueRefreshRecord(
  userId: string,
  installationId?: string | null,
  familyId: string = randomUUID(),
) {
  const refreshToken = randomToken();
  const expiresAt = new Date(Date.now() + days(env.REFRESH_TOKEN_TTL_DAYS));
  return {
    refreshToken,
    record: {
      userId,
      installationId: installationId ?? null,
      familyId,
      tokenHash: sha256Hex(refreshToken),
      expiresAt,
    },
  };
}

async function buildSession(
  user: SessionUser,
  refreshToken: string,
  installationId: string | undefined,
  deviceStatus: DeviceStatus | null,
) {
  return {
    accessToken: await signAccessToken({
      id: user.id,
      businessId: user.businessId,
      role: user.role,
      installationId,
    }),
    accessTokenExpiresIn: env.ACCESS_TOKEN_TTL_SEC,
    refreshToken,
    deviceStatus,
    user: {
      id: user.id,
      username: user.username,
      displayName: user.displayName,
      role: user.role,
    },
    business: {
      id: user.business.id,
      name: user.business.name,
    },
  };
}

export const authService = {
  /** Registro exclusivo de dueño: crea negocio propio y autoriza su móvil. */
  async registerOwner(input: RegisterOwnerInput) {
    const passwordHash = await hashPassword(input.password);
    let user: SessionUser;
    try {
      user = await authRepository.createOwnerWithBusiness({
        businessName: input.businessName,
        username: input.username,
        displayName: input.displayName,
        passwordHash,
        installationId: input.installationId,
        deviceName: input.deviceName,
        appVersion: input.appVersion,
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw Errors.conflict('Ese nombre de usuario ya está en uso', 'USERNAME_TAKEN');
      }
      throw err;
    }

    const { refreshToken, record } = issueRefreshRecord(user.id, input.installationId);
    await authRepository.createRefresh(record);
    logger.info({ userId: user.id, businessId: user.businessId }, 'nuevo dueño registrado');
    return buildSession(
      user,
      refreshToken,
      input.installationId,
      input.installationId ? 'APPROVED' : null,
    );
  },

  async login(input: LoginInput) {
    const user = await authRepository.findUserByUsername(input.username);
    const passwordOk = user
      ? await verify(user.passwordHash, input.password)
      : await verify(await dummyHashPromise, input.password).then(() => false);

    if (!user || !passwordOk) {
      throw Errors.unauthorized('Usuario o contraseña incorrectos', 'INVALID_CREDENTIALS');
    }
    if (!user.isActive) {
      throw Errors.forbidden('Tu cuenta fue desactivada por el dueño', 'ACCOUNT_DISABLED');
    }

    let deviceStatus: DeviceStatus | null = null;
    if (input.installationId) {
      const device = await devicesRepository.registerOnLogin({
        businessId: user.businessId,
        userId: user.id,
        role: user.role,
        installationId: input.installationId,
        deviceName: input.deviceName,
        appVersion: input.appVersion,
      });
      if (device.status === 'REVOKED') {
        throw Errors.forbidden(
          'Este móvil fue revocado por el dueño del negocio',
          'DEVICE_REVOKED',
        );
      }
      deviceStatus = device.status;
    }

    const { refreshToken, record } = issueRefreshRecord(user.id, input.installationId);
    await authRepository.createRefresh(record);
    logger.info(
      { userId: user.id, businessId: user.businessId, role: user.role, deviceStatus },
      'login ok',
    );
    return buildSession(user, refreshToken, input.installationId, deviceStatus);
  },

  /**
   * Rotación de refresh token con detección de reuso:
   * si llega un token ya revocado, alguien lo copió -> se revoca toda la familia.
   */
  async refresh(refreshToken: string) {
    const current = await authRepository.findRefreshByHash(sha256Hex(refreshToken));
    if (!current) {
      throw Errors.unauthorized('Refresh token inválido', 'INVALID_REFRESH_TOKEN');
    }
    if (current.revokedAt) {
      await authRepository.revokeFamily(current.familyId);
      logger.warn({ userId: current.userId }, 'reuso de refresh token detectado');
      throw Errors.unauthorized(
        'Sesión invalidada por seguridad, vuelve a iniciar sesión',
        'REFRESH_TOKEN_REUSED',
      );
    }
    if (current.expiresAt.getTime() <= Date.now()) {
      throw Errors.unauthorized('Refresh token expirado', 'REFRESH_TOKEN_EXPIRED');
    }

    const user = await authRepository.findUserById(current.userId);
    if (!user) throw Errors.unauthorized('Usuario no existe', 'INVALID_REFRESH_TOKEN');
    if (!user.isActive) {
      await authRepository.revokeFamily(current.familyId);
      throw Errors.forbidden('Tu cuenta fue desactivada por el dueño', 'ACCOUNT_DISABLED');
    }

    const installationId = current.installationId ?? undefined;
    let deviceStatus: DeviceStatus | null = null;
    if (installationId) {
      const device = await devicesRepository.findByInstallation(installationId);
      if (device?.status === 'REVOKED') {
        await authRepository.revokeFamily(current.familyId);
        throw Errors.forbidden('Este móvil fue revocado por el dueño', 'DEVICE_REVOKED');
      }
      deviceStatus = device?.status ?? 'PENDING';
    }

    const { refreshToken: nextToken, record } = issueRefreshRecord(
      user.id,
      installationId,
      current.familyId,
    );
    const rotated = await authRepository.rotateRefresh(current.id, record);
    if (!rotated) {
      await authRepository.revokeFamily(current.familyId);
      throw Errors.unauthorized(
        'Sesión invalidada por seguridad, vuelve a iniciar sesión',
        'REFRESH_TOKEN_REUSED',
      );
    }
    return buildSession(user, nextToken, installationId, deviceStatus);
  },

  async logout(
    userId: string,
    input: { refreshToken: string; installationId?: string },
  ) {
    const current = await authRepository.findRefreshByHash(sha256Hex(input.refreshToken));
    if (current && current.userId === userId) {
      await authRepository.revokeFamily(current.familyId);
    }
    const iid = input.installationId ?? current?.installationId ?? undefined;
    if (iid) {
      await devicesRepository.clearFcmToken(userId, iid);
    }
  },
};
