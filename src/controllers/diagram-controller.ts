import { Request, Response } from 'express';
import { getStorage } from '../storage';
import { IDiagramSchema } from '../storage/types';

const storage = getStorage();

const idPattern = /^[A-Za-z0-9_-]+$/;

function readId(req: Request, res: Response): string | null {
  const id = req.params.id;

  if (!idPattern.test(id)) {
    res.status(400).json({ error: 'invalid diagram id' });
    return null;
  }

  return id;
}

function sendError(res: Response, error: unknown) {
  const status = (error as { status?: number })?.status ?? 500;

  if (status >= 500) {
    console.error(error);
  }

  res.status(status).json({
    error:
      status === 404
        ? 'diagram not found'
        : status === 500
          ? 'internal error'
          : (error as Error).message,
  });
}

async function list(req: Request, res: Response) {
  try {
    const diagrams = await storage.listDiagrams();

    res.status(200).json({ diagrams });
  } catch (e) {
    sendError(res, e);
  }
}

async function getSchema(req: Request, res: Response) {
  const id = readId(req, res);
  if (!id) return;

  try {
    const schema = await storage.getDiagramSchema(id);

    if (!schema) {
      res.status(404).json({ error: 'diagram not found' });
      return;
    }

    res.status(200).json(schema);
  } catch (e) {
    sendError(res, e);
  }
}

async function putSchema(req: Request, res: Response) {
  const id = readId(req, res);
  if (!id) return;

  const body = req.body;

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    res.status(400).json({ error: 'schema must be a JSON object' });
    return;
  }

  try {
    const schema = await storage.saveDiagramSchema(id, body as IDiagramSchema);

    res.status(200).json(schema);
  } catch (e) {
    sendError(res, e);
  }
}

async function del(req: Request, res: Response) {
  const id = readId(req, res);
  if (!id) return;

  try {
    const deleted = await storage.deleteDiagram(id);

    if (!deleted) {
      res.status(404).json({ error: 'diagram not found' });
      return;
    }

    res.status(204).end();
  } catch (e) {
    sendError(res, e);
  }
}

export { list, getSchema, putSchema, del };
