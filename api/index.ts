import type { Request, Response } from "express";
import { getInitializedApp } from "../server/app.ts";

export default async function handler(req: Request, res: Response) {
  const app = await getInitializedApp();
  return app(req, res);
}

