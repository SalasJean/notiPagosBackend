import { Router } from 'express';

import { authenticate } from '#src/shared/middlewares/authenticate.ts';
import { loginLimiter } from '#src/shared/middlewares/rateLimit.ts';

import { authController } from './controller.ts';

export const authRoutes = Router();

authRoutes.post('/register', loginLimiter, authController.register);
authRoutes.post('/login', loginLimiter, authController.login);
authRoutes.post('/refresh', authController.refresh);
authRoutes.post('/logout', authenticate, authController.logout);
