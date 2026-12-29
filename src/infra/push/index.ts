import { env } from '#src/config/env.ts';

import { MockPushSender } from './MockPushSender.ts';
import type { PushSender } from './PushSender.ts';

function createPushSender(): PushSender {
  switch (env.PUSH_PROVIDER) {
    case 'mock':
      return new MockPushSender();
    case 'fcm':
      // TODO: implementar FcmPushSender con firebase-admin cuando exista el
      // service account (GOOGLE_APPLICATION_CREDENTIALS).
      throw new Error('PUSH_PROVIDER=fcm aún no está implementado; usa "mock"');
  }
}

let current: PushSender = createPushSender();

export const getPushSender = () => current;

/** Solo para pruebas: reemplazar el proveedor. */
export const setPushSender = (sender: PushSender) => {
  current = sender;
};
