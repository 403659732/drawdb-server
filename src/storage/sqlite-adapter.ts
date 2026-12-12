import { randomBytes } from 'crypto';
import { mkdirSync } from 'fs';
import { dirname, resolve } from 'path';
import { DatabaseSync } from 'node:sqlite';
import {
  ICreateGistInput,
  IDiagramSchema,
  IDiagramSummary,
  IStorageAdapter,
  IStorageCommit,
  IStorageFile,
  IStorageGist,
  NotFoundError,
} from './types';

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS gists (
    id TEXT PRIMARY KEY,
    description TEXT NOT NULL DEFAULT '',
    is_public INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS gist_files (
    gist_id TEXT NOT NULL REFERENCES gists (id) ON DELETE CASCADE,
    filename TEXT NOT NULL,
    content TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (gist_id, filename)
  );

  CREATE TABLE IF NOT EXISTS gist_commits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    gist_id TEXT NOT NULL REFERENCES gists (id) ON DELETE CASCADE,
    version TEXT NOT NULL,
    commited_at TEXT NOT NULL,
    additions INTEGER NOT NULL DEFAULT 0,
    deletions INTEGER NOT NULL DEFAULT 0,
    UNIQUE (gist_id, version)
  );

  CREATE TABLE IF NOT EXISTS gist_commit_files (
    gist_id TEXT NOT NULL,
    version TEXT NOT NULL,
    filename TEXT NOT NULL,
    content TEXT NOT NULL,
    additions INTEGER NOT NULL DEFAULT 0,
    deletions INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (gist_id, version, filename),
    FOREIGN KEY (gist_id, version)
      REFERENCES gist_commits (gist_id, version) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS diagrams (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL DEFAULT '',
    database TEXT NOT NULL DEFAULT 'generic',
    schema TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_diagrams_updated_at ON diagrams (updated_at DESC);
`;

interface GistRow {
  id: string;
  description: string;
  is_public: number;
  created_at: string;
  updated_at: string;
}

interface FileRow {
  filename: string;
  content: string;
}

interface CommitRow {
  version: string;
  commited_at: string;
  additions: number;
  deletions: number;
}

interface DiagramRow {
  id: string;
  name: string;
  database: string;
  updated_at: string;
}

interface FileChange {
  filename: string;
  content: string;
  additions: number;
  deletions: number;
}

function createId(): string {
  return randomBytes(16).toString('hex');
}

function createVersion(): string {
  return randomBytes(20).toString('hex');
}

function toLines(content: string): string[] {
  return content ? content.split('\n') : [];
}

function countLineChanges(previous: string, next: string) {
  const prevLines = toLines(previous);
  const nextLines = toLines(next);

  let prefix = 0;
  while (
    prefix < prevLines.length &&
    prefix < nextLines.length &&
    prevLines[prefix] === nextLines[prefix]
  ) {
    prefix++;
  }

  let suffix = 0;
  while (
    suffix < prevLines.length - prefix &&
    suffix < nextLines.length - prefix &&
    prevLines[prevLines.length - 1 - suffix] === nextLines[nextLines.length - 1 - suffix]
  ) {
    suffix++;
  }

  return {
    additions: nextLines.length - prefix - suffix,
    deletions: prevLines.length - prefix - suffix,
  };
}

function toFile(filename: string, content: string): IStorageFile {
  const isJson = filename.toLowerCase().endsWith('.json');

  return {
    filename,
    type: isJson ? 'application/json' : 'text/plain',
    language: isJson ? 'JSON' : 'Text',
    size: Buffer.byteLength(content, 'utf8'),
    truncated: false,
    content,
  };
}

export class SqliteStorageAdapter implements IStorageAdapter {
  private readonly db: DatabaseSync;

  constructor(file: string) {
    const location = resolve(file);
    mkdirSync(dirname(location), { recursive: true });

    this.db = new DatabaseSync(location);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec(SCHEMA);
  }

  close() {
    this.db.close();
  }

  async createGist(input: ICreateGistInput) {
    const now = new Date().toISOString();
    const id = createId();

    this.transaction(() => {
      this.db
        .prepare(
          'INSERT INTO gists (id, description, is_public, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
        )
        .run(id, input.description ?? '', input.public ? 1 : 0, now, now);
      this.db
        .prepare(
          'INSERT INTO gist_files (gist_id, filename, content, updated_at) VALUES (?, ?, ?, ?)',
        )
        .run(id, input.filename, input.content, now);
      this.insertCommit(id, createVersion(), now, [
        {
          filename: input.filename,
          content: input.content,
          ...countLineChanges('', input.content),
        },
      ]);
    });

    return { id, files: { [input.filename]: toFile(input.filename, input.content) } };
  }

  async getGist(id: string): Promise<IStorageGist> {
    const row = this.findGistRow(id);
    if (!row) {
      throw new NotFoundError();
    }

    return this.toGist(row);
  }

  async updateGist(id: string, filename: string, content: string | null) {
    const row = this.findGistRow(id);
    if (!row) {
      throw new NotFoundError();
    }

    const now = new Date().toISOString();
    let deleted = false;

    this.transaction(() => {
      let changes: FileChange[];

      if (content === null) {
        this.db
          .prepare('DELETE FROM gist_files WHERE gist_id = ? AND filename = ?')
          .run(id, filename);
        changes = [];
      } else {
        const existing = this.db
          .prepare('SELECT content FROM gist_files WHERE gist_id = ? AND filename = ?')
          .get(id, filename) as { content: string } | undefined;

        this.db
          .prepare(
            `INSERT INTO gist_files (gist_id, filename, content, updated_at) VALUES (?, ?, ?, ?)
             ON CONFLICT (gist_id, filename)
             DO UPDATE SET content = excluded.content, updated_at = excluded.updated_at`,
          )
          .run(id, filename, content, now);

        changes = [{ filename, content, ...countLineChanges(existing?.content ?? '', content) }];
      }

      const files = this.db
        .prepare('SELECT filename, content FROM gist_files WHERE gist_id = ? ORDER BY filename')
        .all(id) as unknown as FileRow[];

      if (files.length === 0) {
        this.db.prepare('DELETE FROM gists WHERE id = ?').run(id);
        deleted = true;
        return;
      }

      this.db.prepare('UPDATE gists SET updated_at = ? WHERE id = ?').run(now, id);

      const changeByFile = new Map(changes.map((change) => [change.filename, change]));
      this.insertCommit(
        id,
        createVersion(),
        now,
        files.map((file) => {
          const change = changeByFile.get(file.filename);
          return {
            filename: file.filename,
            content: file.content,
            additions: change?.additions ?? 0,
            deletions: change?.deletions ?? 0,
          };
        }),
      );
    });

    return { deleted };
  }

  async deleteGist(id: string) {
    this.db.prepare('DELETE FROM gists WHERE id = ?').run(id);
  }

  async listDiagrams(): Promise<IDiagramSummary[]> {
    const rows = this.db
      .prepare(
        'SELECT id, name, database, updated_at FROM diagrams ORDER BY updated_at DESC, rowid DESC',
      )
      .all() as unknown as DiagramRow[];

    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      database: row.database,
      updatedAt: row.updated_at,
    }));
  }

  async getDiagramSchema(id: string): Promise<IDiagramSchema | null> {
    const row = this.db.prepare('SELECT schema FROM diagrams WHERE id = ?').get(id) as unknown as
      | { schema: string }
      | undefined;

    return row ? (JSON.parse(row.schema) as IDiagramSchema) : null;
  }

  async saveDiagramSchema(id: string, schema: IDiagramSchema): Promise<IDiagramSchema> {
    const now = new Date().toISOString();
    const document: IDiagramSchema = { ...schema, id: schema.id ?? id };
    if (!document.lastModified) {
      document.lastModified = now;
    }

    const name = this.pickString(document, ['name', 'title']) ?? 'Untitled diagram';
    const database = this.pickString(document, ['database']) ?? 'generic';

    this.db
      .prepare(
        `INSERT INTO diagrams (id, name, database, schema, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET
           name = excluded.name,
           database = excluded.database,
           schema = excluded.schema,
           updated_at = excluded.updated_at`,
      )
      .run(id, name, database, JSON.stringify(document), now, now);

    return document;
  }

  async deleteDiagram(id: string): Promise<boolean> {
    const result = this.db.prepare('DELETE FROM diagrams WHERE id = ?').run(id);

    return Number(result.changes) > 0;
  }

  async getCommits(id: string, perPage?: number, page?: number): Promise<IStorageCommit[]> {
    if (!this.findGistRow(id)) {
      throw new NotFoundError();
    }

    const baseQuery =
      'SELECT version, commited_at, additions, deletions FROM gist_commits WHERE gist_id = ? ORDER BY id DESC';
    const limit = perPage && perPage > 0 ? perPage : undefined;

    const rows = limit
      ? (this.db
          .prepare(`${baseQuery} LIMIT ? OFFSET ?`)
          .all(id, limit, Math.max((page ?? 1) - 1, 0) * limit) as unknown as CommitRow[])
      : (this.db.prepare(baseQuery).all(id) as unknown as CommitRow[]);

    return rows.map((row) => ({
      version: row.version,
      commited_at: row.commited_at,
      change_status: {
        total: row.additions + row.deletions,
        additions: row.additions,
        deletions: row.deletions,
      },
    }));
  }

  async getRevision(id: string, version: string): Promise<IStorageGist> {
    const row = this.findGistRow(id);
    const commit = this.db
      .prepare('SELECT version, commited_at FROM gist_commits WHERE gist_id = ? AND version = ?')
      .get(id, version) as { version: string; commited_at: string } | undefined;

    if (!row || !commit) {
      throw new NotFoundError();
    }

    const files = this.db
      .prepare('SELECT filename, content FROM gist_commit_files WHERE gist_id = ? AND version = ?')
      .all(id, version) as unknown as FileRow[];

    return {
      id: row.id,
      description: row.description,
      public: row.is_public === 1,
      created_at: row.created_at,
      updated_at: commit.commited_at,
      files: Object.fromEntries(
        files.map((file) => [file.filename, toFile(file.filename, file.content)]),
      ),
    };
  }

  private pickString(document: IDiagramSchema, keys: string[]): string | undefined {
    for (const key of keys) {
      const value = document[key];
      if (typeof value === 'string' && value.trim()) {
        return value;
      }
    }

    return undefined;
  }

  private findGistRow(id: string): GistRow | undefined {
    return this.db
      .prepare('SELECT id, description, is_public, created_at, updated_at FROM gists WHERE id = ?')
      .get(id) as unknown as GistRow | undefined;
  }

  private toGist(row: GistRow): IStorageGist {
    const files = this.db
      .prepare('SELECT filename, content FROM gist_files WHERE gist_id = ? ORDER BY filename')
      .all(row.id) as unknown as FileRow[];

    return {
      id: row.id,
      description: row.description,
      public: row.is_public === 1,
      created_at: row.created_at,
      updated_at: row.updated_at,
      files: Object.fromEntries(
        files.map((file) => [file.filename, toFile(file.filename, file.content)]),
      ),
    };
  }

  private insertCommit(gistId: string, version: string, commitedAt: string, files: FileChange[]) {
    const additions = files.reduce((total, file) => total + file.additions, 0);
    const deletions = files.reduce((total, file) => total + file.deletions, 0);

    this.db
      .prepare(
        'INSERT INTO gist_commits (gist_id, version, commited_at, additions, deletions) VALUES (?, ?, ?, ?, ?)',
      )
      .run(gistId, version, commitedAt, additions, deletions);

    const insertFile = this.db.prepare(
      `INSERT INTO gist_commit_files (gist_id, version, filename, content, additions, deletions)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );

    for (const file of files) {
      insertFile.run(gistId, version, file.filename, file.content, file.additions, file.deletions);
    }
  }

  private transaction(fn: () => void) {
    this.db.exec('BEGIN');

    try {
      fn();
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }
}

export function createSqliteStorageAdapter(file: string): IStorageAdapter {
  return new SqliteStorageAdapter(file);
}
