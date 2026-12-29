# NotiPagos API

Backend monolítico modular en **Node.js 24 + Express 5 + TypeScript (strict) + Prisma 7 + PostgreSQL** para reenviar notificaciones de pagos Yape desde el celular del dueño (`OWNER`) hacia el celular del cajero (`CASHIER`) en tiempo real.

## Arquitectura (Monolito Modular Escalable)

Cada funcionalidad vive aislada en `src/modules/<modulo>/` con 5 archivos con responsabilidad única:

```
src/
  main.ts                  # Arranque, workers de fondo y apagado ordenado (SIGTERM)
  app.ts                   # Middlewares globales (helmet, límite 16 KB, pinoHttp, errores)
  routes.ts                # Registro central de módulos (/api/v1)
  config/
    env.ts                 # Validación estricta de variables de entorno con Zod
    logger.ts              # Pino JSON con redacción automática de datos sensibles
  infra/
    db/                    # PrismaClient (@prisma/adapter-pg) y seed.ts
    push/                  # Interfaz PushSender + MockPushSender (listo para FcmPushSender)
  shared/
    errors.ts, time.ts, crypto.ts, types.ts
    middlewares/           # authenticate, requireRole, validate, rateLimit, errorHandler
  modules/
    auth/                  # register (solo OWNER), login, refresh rotativo, logout
    cashiers/              # CRUD de cajeros por negocio (solo OWNER)
    devices/               # /me, FCM token, listar/aprobar/revocar móviles (solo OWNER)
    payments/              # creación idempotente, cursor seq, resumen diario, delivered
    push/                  # outbox transaccional + worker con backoff (aislado por negocio)
    status/                # heartbeat, desfase de reloj y watchdog RF6 por negocio
    health/                # GET /health
    dev/                   # herramientas de prueba (deshabilitadas en producción)
```

> Para agregar Plin u otros bancos en la versión 2, solo se amplía `PaymentSource` o se añade un módulo nuevo sin romper los existentes.

## Arranque rápido (desarrollo local)

### 1. Levantar PostgreSQL en WSL (`postgresdb`)

```powershell
npm run db:up
```

Esto crea/levanta el contenedor `postgresdb` (`postgres:17-alpine`) con las bases `notipagos_dev` y `notipagos_test`.

### 2. Aplicar migraciones y cargar usuarios iniciales (y pagos demo)

```powershell
npm run db:generate
npm run db:migrate
node --env-file=config/.env.development src/infra/db/seed.ts --demo
```

Credenciales de desarrollo (definidas en `config/.env.development`):
- **Dueño (`OWNER`):** `dueno` / `Dueno#2026Seguro`
- **Cajero (`CASHIER`):** `cajero` / `Cajero#2026Seguro`

### 3. Iniciar la API

```powershell
npm run dev
```

La API escucha en `http://localhost:3000/api/v1` (y `GET http://localhost:3000/health`).

## Probar manualmente en Postman

1. Importa en Postman:
   - Colección: `docs/postman/NotiPagos.postman_collection.json`
   - Entorno: `docs/postman/NotiPagos.local.postman_environment.json`
2. Selecciona el entorno **NotiPagos - Local**.
3. Ejecuta en orden las carpetas `00` a `05`:
   - Los login de Dueño y Cajero guardan automáticamente `ownerAccessToken`, `cashierAccessToken` y sus refresh tokens.
   - `Subir Pago Yape NUEVO` genera un `clientId` hexadecimal aleatorio (como `YapeParser.kt`), crea el pago (`201`) y dispara el push simulado.
   - `Repetir MISMO Pago` demuestra la idempotencia (`200`, `created: false`, sin duplicar).
   - En la carpeta `05 Mock Push y Simulador` puedes ver exactamente qué notificación "habría recibido" el cajero (`GET /api/v1/dev/push-log`), simular que FCM se cae (`mode: fail`), ver cómo el pago queda guardado en `outbox` esperando reintento, y simular que el dueño se desconectó hace 40 minutos (`RF6`).

## Pruebas automáticas y calidad

```powershell
npm run typecheck
npm run lint
npm test
```

Las pruebas corren contra `notipagos_test` dentro del mismo contenedor `postgresdb` (limpiando tablas antes de cada prueba).

## Contrato de API y despliegue en VPS

- Contrato OpenAPI para el equipo Android: `docs/openapi.yaml`
- Variables de entorno de ejemplo: `.env.example`
- Despliegue en VPS (con Caddy HTTPS automático): `Dockerfile`, `docker-compose.prod.yml` y `docker/caddy/Caddyfile`
