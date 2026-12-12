export interface IStorageFile {
  filename: string;
  type: string;
  language: string;
  size: number;
  truncated: boolean;
  content: string;
}

export interface IStorageGist {
  id: string;
  description: string;
  public: boolean;
  created_at: string;
  updated_at: string;
  files: Record<string, IStorageFile>;
}

export interface IStorageCommit {
  version: string;
  committed_at: string;
  change_status: {
    total: number;
    additions: number;
    deletions: number;
  };
}

export interface ICreateGistInput {
  description?: string;
  public?: boolean;
  filename: string;
  content: string;
}

export type IDiagramSchema = Record<string, unknown>;

export interface IDiagramSummary {
  id: string;
  name: string;
  database: string;
  updatedAt: string;
}

export interface IStorageAdapter {
  createGist(input: ICreateGistInput): Promise<{ id: string; files: Record<string, IStorageFile> }>;
  getGist(id: string): Promise<IStorageGist>;
  updateGist(id: string, filename: string, content: string | null): Promise<{ deleted: boolean }>;
  deleteGist(id: string): Promise<void>;
  getCommits(id: string, perPage?: number, page?: number): Promise<IStorageCommit[]>;
  getRevision(id: string, version: string): Promise<IStorageGist>;
  listDiagrams(): Promise<IDiagramSummary[]>;
  getDiagramSchema(id: string): Promise<IDiagramSchema | null>;
  saveDiagramSchema(id: string, schema: IDiagramSchema): Promise<IDiagramSchema>;
  deleteDiagram(id: string): Promise<boolean>;
}

export class NotFoundError extends Error {
  status = 404;

  constructor(message = 'Gist not found') {
    super(message);
    this.name = 'NotFoundError';
  }
}

export class NotSupportedError extends Error {
  status = 501;

  constructor(message = 'This storage driver does not support the operation') {
    super(message);
    this.name = 'NotSupportedError';
  }
}

export function isNotFoundError(error: unknown): boolean {
  const e = error as { status?: number; response?: { status?: number } };
  return e?.status === 404 || e?.response?.status === 404;
}
