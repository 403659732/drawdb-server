import { Request, Response } from 'express';
import { getStorage } from '../storage';
import { IStorageCommit, isNotFoundError } from '../storage/types';

const storage = getStorage();

function sendError(res: Response, error: unknown, notFoundMessage: string) {
  if (isNotFoundError(error)) {
    res.status(404).json({
      success: false,
      message: notFoundMessage,
    });
    return;
  }

  console.error(error);

  res.status(500).json({
    success: false,
    message: 'Something went wrong',
  });
}

async function get(req: Request, res: Response) {
  try {
    const data = await storage.getGist(req.params.id);

    res.status(200).json({
      success: true,
      data,
    });
  } catch (e) {
    sendError(res, e, 'Gist not found');
  }
}

async function create(req: Request, res: Response) {
  try {
    const { description, filename, content, public: isGistPublic } = req.body;

    const data = await storage.createGist({
      description,
      filename,
      content,
      public: isGistPublic,
    });

    res.status(200).json({
      success: true,
      data,
    });
  } catch (e) {
    sendError(res, e, 'Gist not found');
  }
}

async function update(req: Request, res: Response) {
  try {
    const { filename } = req.body;
    const content = req.body.content ?? null;

    const { deleted } = await storage.updateGist(req.params.id, filename, content);

    res.status(200).json({
      deleted,
      success: true,
      message: 'Gist updated',
    });
  } catch (e) {
    sendError(res, e, 'Gist not found');
  }
}

async function del(req: Request, res: Response) {
  try {
    await storage.deleteGist(req.params.id);

    res.status(200).json({
      success: true,
      message: 'Gist deleted',
    });
  } catch (e) {
    sendError(res, e, 'Gist not found');
  }
}

async function getCommits(req: Request, res: Response) {
  try {
    const page = req.query.page ? parseInt(req.query.page as string) : undefined;
    const perPage = req.query.per_page ? parseInt(req.query.per_page as string) : undefined;

    const data = await storage.getCommits(req.params.id, perPage, page);

    res.status(200).json({
      success: true,
      data,
    });
  } catch (e) {
    sendError(res, e, 'Gist not found');
  }
}

async function getRevision(req: Request, res: Response) {
  try {
    const data = await storage.getRevision(req.params.id, req.params.sha);

    res.status(200).json({
      success: true,
      data,
    });
  } catch (e) {
    sendError(res, e, 'Gist not found');
  }
}

async function getRevisionsForFile(req: Request, res: Response) {
  try {
    const gistId = req.params.id;
    const file = req.params.file;

    const cursor = req.query.cursor as string;
    const limit = req.query.limit ? parseInt(req.query.limit as string) : 10;

    const batchSize = Math.max(limit * 2, 50);
    let page = 1;
    let startProcessing = !cursor;

    const versionsWithChanges: IStorageCommit[] = [];
    let hasMore = true;
    let nextCursor: string | null = null;

    while (versionsWithChanges.length < limit && hasMore) {
      const commitsBatch = await storage.getCommits(gistId, batchSize, page);

      if (commitsBatch.length === 0) {
        hasMore = false;
        break;
      }

      for (let i = 0; i < commitsBatch.length && versionsWithChanges.length < limit; i++) {
        const currentCommit = commitsBatch[i];

        if (!startProcessing) {
          if (currentCommit.version === cursor) {
            startProcessing = true;
          }
          continue;
        }

        if (versionsWithChanges.length === 0) {
          const version = await storage.getRevision(gistId, currentCommit.version);
          if (version.files[file]) {
            versionsWithChanges.push(currentCommit);
          }
          continue;
        }

        const lastAddedCommit = versionsWithChanges[versionsWithChanges.length - 1];

        try {
          const [lastVersion, currentVersion] = await Promise.all([
            storage.getRevision(gistId, lastAddedCommit.version),
            storage.getRevision(gistId, currentCommit.version),
          ]);

          if (!currentVersion.files[file]) {
            break;
          }

          if (!lastVersion.files[file]) {
            versionsWithChanges.push(currentCommit);
            continue;
          }

          const lastContent = lastVersion.files[file].content;
          const currentContent = currentVersion.files[file].content;

          if (lastContent !== currentContent) {
            versionsWithChanges.push(currentCommit);
          }
        } catch (error) {
          console.error(`Error comparing versions:`, error);
          versionsWithChanges.push(currentCommit);
        }
      }

      if (commitsBatch.length < batchSize) {
        hasMore = false;
      } else {
        page++;
      }
    }

    if (versionsWithChanges.length === limit) {
      nextCursor = versionsWithChanges[versionsWithChanges.length - 1].version;
    }

    res.status(200).json({
      success: true,
      data: versionsWithChanges,
      pagination: {
        cursor: nextCursor,
        hasMore: nextCursor !== null,
        limit,
        count: versionsWithChanges.length,
      },
    });
  } catch (e) {
    sendError(res, e, 'Gist not found');
  }
}

async function compare(req: Request, res: Response) {
  try {
    const { id, file, versionA, versionB } = req.params;

    const dataA = await storage.getRevision(id, versionA);

    let contentB = '';
    if (versionB !== 'null') {
      const dataB = await storage.getRevision(id, versionB);
      contentB = dataB.files[file]?.content || '';
    }

    res.status(200).json({
      success: true,
      data: {
        contentA: dataA.files[file]?.content || '',
        contentB,
      },
    });
  } catch (e) {
    sendError(res, e, 'Gist or file not found');
  }
}

export { get, create, del, update, getCommits, getRevision, getRevisionsForFile, compare };
