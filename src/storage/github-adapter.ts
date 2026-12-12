import axios from 'axios';
import { gistsBaseUrl, headers } from '../constants/gist-constants';
import { GistService } from '../services/gist-service';
import {
  ICreateGistInput,
  IDiagramSchema,
  IDiagramSummary,
  IStorageAdapter,
  IStorageCommit,
  IStorageFile,
  IStorageGist,
  NotSupportedError,
} from './types';

const DIAGRAMS_UNSUPPORTED = 'Diagram storage is only available with the sqlite storage driver';

function toFile(filename: string, file: Record<string, unknown>): IStorageFile {
  return {
    filename: (file.filename as string) ?? filename,
    type: (file.type as string) ?? 'text/plain',
    language: (file.language as string) ?? 'Text',
    size: (file.size as number) ?? 0,
    truncated: Boolean(file.truncated),
    content: (file.content as string) ?? '',
  };
}

function toFiles(files: Record<string, Record<string, unknown>> = {}) {
  return Object.fromEntries(
    Object.entries(files).map(([filename, file]) => [filename, toFile(filename, file)]),
  );
}

export const GitHubStorageAdapter: IStorageAdapter = {
  async createGist(input: ICreateGistInput) {
    const { data } = await axios.post(
      gistsBaseUrl,
      {
        description: input.description || '',
        public: input.public || false,
        files: {
          [input.filename]: { content: input.content },
        },
      },
      { headers },
    );

    return { id: data.id, files: toFiles(data.files) };
  },

  async getGist(id: string): Promise<IStorageGist> {
    const { data } = await axios.get(`${gistsBaseUrl}/${id}`, { headers });

    return {
      id: data.id,
      description: data.description ?? '',
      public: Boolean(data.public),
      created_at: data.created_at,
      updated_at: data.updated_at,
      files: toFiles(data.files),
    };
  },

  async updateGist(id: string, filename: string, content: string | null) {
    const { data } = await axios.patch(
      `${gistsBaseUrl}/${id}`,
      {
        files: {
          [filename]: content === null ? null : { content },
        },
      },
      { headers },
    );

    if (!Object.keys(data.files ?? {}).length) {
      await GistService.deleteGist(id);
      return { deleted: true };
    }

    return { deleted: false };
  },

  async deleteGist(id: string) {
    await GistService.deleteGist(id);
  },

  async listDiagrams(): Promise<IDiagramSummary[]> {
    throw new NotSupportedError(DIAGRAMS_UNSUPPORTED);
  },

  async getDiagramSchema(): Promise<IDiagramSchema | null> {
    throw new NotSupportedError(DIAGRAMS_UNSUPPORTED);
  },

  async saveDiagramSchema(): Promise<IDiagramSchema> {
    throw new NotSupportedError(DIAGRAMS_UNSUPPORTED);
  },

  async deleteDiagram(): Promise<boolean> {
    throw new NotSupportedError(DIAGRAMS_UNSUPPORTED);
  },

  async getCommits(id: string, perPage?: number, page?: number): Promise<IStorageCommit[]> {
    const data = await GistService.getCommits(id, perPage, page);

    return data.map((commit: IStorageCommit) => ({
      version: commit.version,
      commited_at: commit.commited_at,
      change_status: commit.change_status,
    }));
  },

  async getRevision(id: string, version: string): Promise<IStorageGist> {
    const data = await GistService.getCommit(id, version);

    return {
      id: data.id,
      description: data.description ?? '',
      public: Boolean(data.public),
      created_at: data.created_at,
      updated_at: data.updated_at,
      files: toFiles(data.files),
    };
  },
};

export function createGitHubStorageAdapter(): IStorageAdapter {
  return GitHubStorageAdapter;
}
