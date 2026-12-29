import type { Request, Response } from 'express';

import { parseInput } from '#src/shared/middlewares/validate.ts';

import { HeartbeatSchema } from './schema.ts';
import { statusService } from './service.ts';

export const statusController = {
  heartbeat: async (req: Request, res: Response) => {
    const input = parseInput(HeartbeatSchema, req.body);
    res.json(await statusService.heartbeat(req.auth!, input));
  },

  getStatus: async (req: Request, res: Response) => {
    res.json(await statusService.getStatus(req.auth!.businessId));
  },
};
