import type { Request, Response } from 'express';

import { parseInput } from '#src/shared/middlewares/validate.ts';

import {
  CreatePaymentSchema,
  ListPaymentsQuerySchema,
  PaymentIdParamsSchema,
} from './schema.ts';
import { paymentsService } from './service.ts';

export const paymentsController = {
  create: async (req: Request, res: Response) => {
    const input = parseInput(CreatePaymentSchema, req.body);
    const result = await paymentsService.create(req.auth!, input);
    res.status(result.created ? 201 : 200).json(result);
  },

  list: async (req: Request, res: Response) => {
    const query = parseInput(ListPaymentsQuerySchema, req.query);
    res.json(await paymentsService.list(req.auth!, query));
  },

  markDelivered: async (req: Request, res: Response) => {
    const { id } = parseInput(PaymentIdParamsSchema, req.params);
    res.json(await paymentsService.markDelivered(req.auth!, id));
  },
};
