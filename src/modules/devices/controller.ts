import type { Request, Response } from 'express';

import { parseInput } from '#src/shared/middlewares/validate.ts';

import { DeviceIdParamsSchema, RegisterFcmTokenSchema, UpdateDeviceSchema } from './schema.ts';
import { devicesService } from './service.ts';

export const devicesController = {
  me: async (req: Request, res: Response) => {
    res.json(await devicesService.getMyDevice(req.auth!));
  },

  registerFcmToken: async (req: Request, res: Response) => {
    const input = parseInput(RegisterFcmTokenSchema, req.body);
    res.json(await devicesService.registerFcmToken(req.auth!, input));
  },

  list: async (req: Request, res: Response) => {
    res.json(await devicesService.listBusinessDevices(req.auth!.businessId));
  },

  update: async (req: Request, res: Response) => {
    const { id } = parseInput(DeviceIdParamsSchema, req.params);
    const input = parseInput(UpdateDeviceSchema, req.body);
    res.json(await devicesService.update(req.auth!, id, input));
  },

  approve: async (req: Request, res: Response) => {
    const { id } = parseInput(DeviceIdParamsSchema, req.params);
    res.json(await devicesService.approve(req.auth!, id));
  },

  revoke: async (req: Request, res: Response) => {
    const { id } = parseInput(DeviceIdParamsSchema, req.params);
    res.json(await devicesService.revoke(req.auth!, id));
  },
};
