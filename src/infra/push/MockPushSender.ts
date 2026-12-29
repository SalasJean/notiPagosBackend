import { logger } from '#src/config/logger.ts';

import type { PushMessage, PushSender, PushSendResult } from './PushSender.ts';

export type MockMode = 'ok' | 'fail';

export interface MockPushLogEntry {
  at: string;
  ok: boolean;
  recipients: number;
  title: string;
  body: string;
  data: Record<string, string>;
  error?: string;
}

/**
 * Simulador de FCM para desarrollo y pruebas.
 *  - modo "ok": entrega a todos los tokens.
 *  - modo "fail": simula caída de FCM (sirve para probar reintentos).
 *  - tokens que empiezan con "invalid" se reportan como no registrados.
 * Guarda las últimas 100 notificaciones en memoria (ver GET /api/v1/dev/push-log).
 */
export class MockPushSender implements PushSender {
  public readonly name = 'mock';
  public mode: MockMode = 'ok';
  public readonly log: MockPushLogEntry[] = [];

  public send(tokens: string[], message: PushMessage): Promise<PushSendResult> {
    const invalidTokens = tokens.filter((t) => t.startsWith('invalid'));
    const valid = tokens.length - invalidTokens.length;

    let result: PushSendResult;
    if (this.mode === 'fail') {
      result = { successCount: 0, invalidTokens: [], error: 'MOCK: FCM no disponible' };
    } else if (valid === 0) {
      result = { successCount: 0, invalidTokens, error: 'Sin destinatarios válidos' };
    } else {
      result = { successCount: valid, invalidTokens };
    }

    this.log.unshift({
      at: new Date().toISOString(),
      ok: result.successCount > 0,
      recipients: result.successCount,
      title: message.title,
      body: message.body,
      data: message.data,
      error: result.error,
    });
    this.log.length = Math.min(this.log.length, 100);

    logger.debug(
      { ok: result.successCount > 0, recipients: result.successCount, type: message.data.type },
      '[push:mock] envío simulado',
    );
    return Promise.resolve(result);
  }

  public reset() {
    this.mode = 'ok';
    this.log.length = 0;
  }
}
