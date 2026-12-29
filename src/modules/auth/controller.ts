import type { Request, Response } from 'express';

import { parseInput } from '#src/shared/middlewares/validate.ts';

import {
  LoginSchema,
  LogoutSchema,
  RefreshSchema,
  RegisterOwnerSchema,
} from './schema.ts';
import { authService } from './service.ts';

/** Controladores: traducen HTTP <-> servicio. Sin lógica de negocio. */
export const authController = {
  register: async (req: Request, res: Response) => {
    const input = parseInput(RegisterOwnerSchema, req.body);
    res.status(201).json(await authService.registerOwner(input));
  },

  login: async (req: Request, res: Response) => {
    const input = parseInput(LoginSchema, req.body);
    res.json(await authService.login(input));
  },

  refresh: async (req: Request, res: Response) => {
    const { refreshToken } = parseInput(RefreshSchema, req.body);
    res.json(await authService.refresh(refreshToken));
  },

  logout: async (req: Request, res: Response) => {
    const input = parseInput(LogoutSchema, req.body);
    await authService.logout(req.auth!.id, input);
    res.status(204).end();
  },
};
