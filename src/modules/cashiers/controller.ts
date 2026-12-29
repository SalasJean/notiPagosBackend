import type { Request, Response } from 'express';

import { parseInput } from '#src/shared/middlewares/validate.ts';

import {
  CashierIdParamsSchema,
  CreateCashierSchema,
  UpdateCashierSchema,
} from './schema.ts';
import { cashiersService } from './service.ts';

export const cashiersController = {
  create: async (req: Request, res: Response) => {
    const input = parseInput(CreateCashierSchema, req.body);
    res.status(201).json(await cashiersService.create(req.auth!.businessId, input));
  },

  list: async (req: Request, res: Response) => {
    res.json(await cashiersService.list(req.auth!.businessId));
  },

  update: async (req: Request, res: Response) => {
    const { id } = parseInput(CashierIdParamsSchema, req.params);
    const input = parseInput(UpdateCashierSchema, req.body);
    res.json(await cashiersService.update(req.auth!.businessId, req.auth!.id, id, input));
  },

  remove: async (req: Request, res: Response) => {
    const { id } = parseInput(CashierIdParamsSchema, req.params);
    await cashiersService.remove(req.auth!.businessId, id);
    res.status(204).end();
  },
};
