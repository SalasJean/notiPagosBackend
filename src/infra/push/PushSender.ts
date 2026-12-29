/**
 * Contrato del proveedor de notificaciones push. Hoy: MockPushSender.
 * Mañana: FcmPushSender (firebase-admin) sin tocar el resto del código.
 */
export interface PushMessage {
  title: string;
  body: string;
  /** Datos para la app (FCM data message: solo strings). */
  data: Record<string, string>;
  /** Canal de notificación Android (sonido/importancia). */
  channelId: string;
}

export interface PushSendResult {
  successCount: number;
  /** Tokens que el proveedor reporta como no registrados: se borran. */
  invalidTokens: string[];
  error?: string;
}

export interface PushSender {
  readonly name: string;
  send(tokens: string[], message: PushMessage): Promise<PushSendResult>;
}
