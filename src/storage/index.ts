import { config } from '../config';
import { createGitHubStorageAdapter } from './github-adapter';
import { createSqliteStorageAdapter } from './sqlite-adapter';
import { IStorageAdapter } from './types';

let storage: IStorageAdapter | null = null;

export function getStorage(): IStorageAdapter {
  if (storage) {
    return storage;
  }

  switch (config.storage.driver) {
    case 'github':
      storage = createGitHubStorageAdapter();
      break;
    case 'sqlite':
      storage = createSqliteStorageAdapter(config.storage.sqlite.file);
      break;
    default:
      throw new Error(
        `Unsupported storage driver "${config.storage.driver}". Use "sqlite" or "github".`,
      );
  }

  return storage;
}

export type { IStorageAdapter, IStorageCommit, IStorageFile, IStorageGist } from './types';
