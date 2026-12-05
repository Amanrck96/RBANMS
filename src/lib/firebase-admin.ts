// Cloudflare Workers–compatible Firebase Admin implementation via REST APIs and Web Crypto.
import {
  getGoogleAccessToken,
  verifyFirebaseIdToken,
  type DecodedFirebaseIdToken,
} from './google-auth';

const FIRESTORE_SCOPES = ['https://www.googleapis.com/auth/datastore'];
const IDENTITY_TOOLKIT_SCOPES = ['https://www.googleapis.com/auth/identitytoolkit'];

interface ServiceAccountConfig {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

type FirestorePrimitiveValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { timestampValue: string }
  | { stringValue: string }
  | { arrayValue: { values?: FirestoreValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreValue> } };

type FirestoreValue = FirestorePrimitiveValue;

interface FirestoreDocumentResponse {
  name: string;
  fields?: Record<string, FirestoreValue>;
}

interface RunQueryRow {
  document?: FirestoreDocumentResponse;
}

type WhereOperator = '==' | '!=' | '<' | '<=' | '>' | '>=' | 'array-contains' | 'in';
type OrderDirection = 'asc' | 'desc';

interface QueryFilterSpec {
  field: string;
  op: WhereOperator;
  value: unknown;
}

interface QueryOrderSpec {
  field: string;
  direction: OrderDirection;
}

const FIRESTORE_OP_MAP: Record<WhereOperator, string> = {
  '==': 'EQUAL',
  '!=': 'NOT_EQUAL',
  '<': 'LESS_THAN',
  '<=': 'LESS_THAN_OR_EQUAL',
  '>': 'GREATER_THAN',
  '>=': 'GREATER_THAN_OR_EQUAL',
  'array-contains': 'ARRAY_CONTAINS',
  in: 'IN',
};

const ID_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

function resolveProjectId(): string {
  return process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || '';
}

function getServiceAccountConfig(): ServiceAccountConfig {
  const projectId = resolveProjectId();
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL || '';
  const privateKey = process.env.FIREBASE_PRIVATE_KEY || '';

  if (!projectId || !clientEmail || !privateKey) {
    throw new Error(
      'Firebase Admin credentials not configured (FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY).'
    );
  }

  return { projectId, clientEmail, privateKey };
}

function generateFirestoreDocId(): string {
  const randomBytes = new Uint8Array(20);
  crypto.getRandomValues(randomBytes);
  let id = '';
  for (let i = 0; i < 20; i++) {
    id += ID_ALPHABET[randomBytes[i] % ID_ALPHABET.length];
  }
  return id;
}

function formatFieldPath(key: string): string {
  return /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(key)
    ? key
    : '`' + key.replace(/\\/g, '\\\\').replace(/`/g, '\\`') + '`';
}

function toFirestoreValue(value: unknown): FirestoreValue {
  if (value === null) return { nullValue: null };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return { nullValue: null };
    return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  }
  if (typeof value === 'string') return { stringValue: value };
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (Array.isArray(value)) {
    const values = value.filter((item) => item !== undefined).map(toFirestoreValue);
    return { arrayValue: { values } };
  }
  if (typeof value === 'object') {
    return { mapValue: { fields: toFirestoreFields(value as Record<string, unknown>) } };
  }
  return { stringValue: String(value) };
}

function toFirestoreFields(data: Record<string, unknown>): Record<string, FirestoreValue> {
  const fields: Record<string, FirestoreValue> = {};
  for (const [key, value] of Object.entries(data)) {
    if (value !== undefined) {
      fields[key] = toFirestoreValue(value);
    }
  }
  return fields;
}

function fromFirestoreValue(value: FirestoreValue): unknown {
  if ('nullValue' in value) return null;
  if ('booleanValue' in value) return value.booleanValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return Number(value.doubleValue);
  if ('timestampValue' in value) return value.timestampValue;
  if ('stringValue' in value) return value.stringValue;
  if ('arrayValue' in value) {
    return (value.arrayValue.values ?? []).map(fromFirestoreValue);
  }
  if ('mapValue' in value) {
    return fromFirestoreFields(value.mapValue.fields ?? {});
  }
  return null;
}

function fromFirestoreFields(fields: Record<string, FirestoreValue>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [key, value] of Object.entries(fields)) {
    out[key] = fromFirestoreValue(value);
  }
  return out;
}

function extractDocId(resourceName: string): string {
  const parts = resourceName.split('/');
  return parts[parts.length - 1] || '';
}

async function firestoreRequest(
  pathSuffix: string,
  init: RequestInit & { scopes?: string[] } = {}
): Promise<Response> {
  const config = getServiceAccountConfig();
  const accessToken = await getGoogleAccessToken({
    clientEmail: config.clientEmail,
    privateKey: config.privateKey,
    scopes: init.scopes ?? FIRESTORE_SCOPES,
  });

  const base = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(config.projectId)}/databases/(default)/documents`;
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${accessToken}`);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  return fetch(`${base}${pathSuffix}`, {
    ...init,
    headers,
  });
}

async function parseErrorMessage(response: Response): Promise<string> {
  const text = await response.text();
  try {
    const parsed = JSON.parse(text) as { error?: { message?: string } };
    return parsed.error?.message || text || `HTTP ${response.status}`;
  } catch {
    return text || `HTTP ${response.status}`;
  }
}

export interface DocumentSnapshot {
  exists: boolean;
  id: string;
  data: () => Record<string, any> | undefined;
}

export interface QuerySnapshot {
  empty: boolean;
  size: number;
  docs: DocumentSnapshot[];
}

export class DocumentReference {
  public readonly id: string;
  public readonly _collection: string;

  constructor(collectionName: string, docId?: string) {
    this._collection = collectionName;
    this.id = docId || generateFirestoreDocId();
  }

  async get(): Promise<DocumentSnapshot> {
    const response = await firestoreRequest(
      `/${encodeURIComponent(this._collection)}/${encodeURIComponent(this.id)}`
    );

    if (response.status === 404) {
      return {
        exists: false,
        id: this.id,
        data: () => undefined,
      };
    }

    if (!response.ok) {
      throw new Error(`Firestore GET failed (${response.status}): ${await parseErrorMessage(response)}`);
    }

    const doc = (await response.json()) as FirestoreDocumentResponse;
    const decoded = fromFirestoreFields(doc.fields ?? {});
    return {
      exists: true,
      id: this.id,
      data: () => decoded,
    };
  }

  async set(data: Record<string, any>, options?: { merge?: boolean }): Promise<void> {
    const fields = toFirestoreFields(data);
    let queryString = '';

    if (options?.merge) {
      const keys = Object.keys(fields);
      if (keys.length === 0) return;
      const params = new URLSearchParams();
      for (const key of keys) {
        params.append('updateMask.fieldPaths', formatFieldPath(key));
      }
      queryString = `?${params.toString()}`;
    }

    const response = await firestoreRequest(
      `/${encodeURIComponent(this._collection)}/${encodeURIComponent(this.id)}${queryString}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ fields }),
      }
    );

    if (!response.ok) {
      throw new Error(`Firestore SET failed (${response.status}): ${await parseErrorMessage(response)}`);
    }
  }

  async update(updates: Record<string, any>): Promise<void> {
    const fields = toFirestoreFields(updates);
    const keys = Object.keys(fields);
    if (keys.length === 0) return;

    const params = new URLSearchParams();
    params.set('currentDocument.exists', 'true');
    for (const key of keys) {
      params.append('updateMask.fieldPaths', formatFieldPath(key));
    }

    const response = await firestoreRequest(
      `/${encodeURIComponent(this._collection)}/${encodeURIComponent(this.id)}?${params.toString()}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ fields }),
      }
    );

    if (!response.ok) {
      throw new Error(`Firestore UPDATE failed (${response.status}): ${await parseErrorMessage(response)}`);
    }
  }

  async delete(): Promise<void> {
    const response = await firestoreRequest(
      `/${encodeURIComponent(this._collection)}/${encodeURIComponent(this.id)}`,
      { method: 'DELETE' }
    );

    if (!response.ok && response.status !== 404) {
      throw new Error(`Firestore DELETE failed (${response.status}): ${await parseErrorMessage(response)}`);
    }
  }
}

export class FirestoreQuery {
  protected readonly collectionName: string;
  private readonly filters: QueryFilterSpec[];
  private readonly orders: QueryOrderSpec[];
  private readonly limitCount?: number;

  constructor(
    collectionName: string,
    filters: QueryFilterSpec[] = [],
    orders: QueryOrderSpec[] = [],
    limitCount?: number
  ) {
    this.collectionName = collectionName;
    this.filters = filters;
    this.orders = orders;
    this.limitCount = limitCount;
  }

  where(field: string, op: WhereOperator, value: unknown): FirestoreQuery {
    return new FirestoreQuery(
      this.collectionName,
      [...this.filters, { field, op, value }],
      this.orders,
      this.limitCount
    );
  }

  orderBy(field: string, direction: OrderDirection = 'asc'): FirestoreQuery {
    return new FirestoreQuery(
      this.collectionName,
      this.filters,
      [...this.orders, { field, direction }],
      this.limitCount
    );
  }

  limit(count: number): FirestoreQuery {
    return new FirestoreQuery(this.collectionName, this.filters, this.orders, count);
  }

  async get(): Promise<QuerySnapshot> {
    const structuredQuery: Record<string, unknown> = {
      from: [{ collectionId: this.collectionName }],
    };

    if (this.filters.length === 1) {
      const f = this.filters[0];
      structuredQuery.where = {
        fieldFilter: {
          field: { fieldPath: formatFieldPath(f.field) },
          op: FIRESTORE_OP_MAP[f.op],
          value: toFirestoreValue(f.value),
        },
      };
    } else if (this.filters.length > 1) {
      structuredQuery.where = {
        compositeFilter: {
          op: 'AND',
          filters: this.filters.map((f) => ({
            fieldFilter: {
              field: { fieldPath: formatFieldPath(f.field) },
              op: FIRESTORE_OP_MAP[f.op],
              value: toFirestoreValue(f.value),
            },
          })),
        },
      };
    }

    if (this.orders.length > 0) {
      structuredQuery.orderBy = this.orders.map((o) => ({
        field: { fieldPath: formatFieldPath(o.field) },
        direction: o.direction === 'desc' ? 'DESCENDING' : 'ASCENDING',
      }));
    }

    if (typeof this.limitCount === 'number') {
      structuredQuery.limit = this.limitCount;
    }

    const response = await firestoreRequest(':runQuery', {
      method: 'POST',
      body: JSON.stringify({ structuredQuery }),
    });

    if (!response.ok) {
      throw new Error(`Firestore QUERY failed (${response.status}): ${await parseErrorMessage(response)}`);
    }

    const rows = (await response.json()) as RunQueryRow[];
    const docs: DocumentSnapshot[] = rows
      .filter((row): row is { document: FirestoreDocumentResponse } => Boolean(row.document))
      .map((row) => {
        const docId = extractDocId(row.document.name);
        const decoded = fromFirestoreFields(row.document.fields ?? {});
        return {
          exists: true,
          id: docId,
          data: () => decoded,
        };
      });

    return {
      empty: docs.length === 0,
      size: docs.length,
      docs,
    };
  }
}

export class CollectionReference extends FirestoreQuery {
  constructor(collectionName: string) {
    super(collectionName);
  }

  doc(docId?: string): DocumentReference {
    return new DocumentReference(this.collectionName, docId);
  }
}

interface PendingBatchWrite {
  docRef: DocumentReference;
  data: Record<string, any>;
}

export class WriteBatch {
  private readonly writes: PendingBatchWrite[] = [];

  set(docRef: DocumentReference, data: Record<string, any>): WriteBatch {
    this.writes.push({ docRef, data });
    return this;
  }

  async commit(): Promise<void> {
    if (this.writes.length === 0) return;

    const { projectId } = getServiceAccountConfig();
    const docBase = `projects/${projectId}/databases/(default)/documents`;
    const chunkSize = 500;

    for (let i = 0; i < this.writes.length; i += chunkSize) {
      const chunk = this.writes.slice(i, i + chunkSize).map((item) => ({
        update: {
          name: `${docBase}/${item.docRef._collection}/${item.docRef.id}`,
          fields: toFirestoreFields(item.data),
        },
      }));

      const response = await firestoreRequest(':commit', {
        method: 'POST',
        body: JSON.stringify({ writes: chunk }),
      });

      if (!response.ok) {
        throw new Error(`Firestore BATCH commit failed (${response.status}): ${await parseErrorMessage(response)}`);
      }
    }
  }
}

export const adminAuth = {
  async verifyIdToken(token: string): Promise<DecodedFirebaseIdToken> {
    const projectId = resolveProjectId();
    return verifyFirebaseIdToken(token, projectId);
  },

  async createUser(params: {
    email: string;
    password: string;
    displayName?: string;
  }): Promise<{ uid: string; email?: string; displayName?: string }> {
    const config = getServiceAccountConfig();
    const accessToken = await getGoogleAccessToken({
      clientEmail: config.clientEmail,
      privateKey: config.privateKey,
      scopes: IDENTITY_TOOLKIT_SCOPES,
    });

    const response = await fetch(
      `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(config.projectId)}/accounts`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: params.email,
          password: params.password,
          displayName: params.displayName || '',
        }),
      }
    );

    if (!response.ok) {
      throw new Error(`Firebase Auth createUser failed (${response.status}): ${await parseErrorMessage(response)}`);
    }

    const result = (await response.json()) as {
      localId: string;
      email?: string;
      displayName?: string;
    };

    return {
      uid: result.localId,
      email: result.email ?? params.email,
      displayName: result.displayName ?? params.displayName,
    };
  },

  async deleteUser(uid: string): Promise<void> {
    const config = getServiceAccountConfig();
    const accessToken = await getGoogleAccessToken({
      clientEmail: config.clientEmail,
      privateKey: config.privateKey,
      scopes: IDENTITY_TOOLKIT_SCOPES,
    });

    const response = await fetch(
      `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(config.projectId)}/accounts:delete`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ localId: uid }),
      }
    );

    if (!response.ok) {
      throw new Error(`Firebase Auth deleteUser failed (${response.status}): ${await parseErrorMessage(response)}`);
    }
  },
};

export const adminDb = {
  collection(collectionName: string): CollectionReference {
    return new CollectionReference(collectionName);
  },

  batch(): WriteBatch {
    return new WriteBatch();
  },
};

export const adminStorage = {
  bucket(): never {
    throw new Error('Firebase Admin Storage SDK is disabled on Cloudflare Workers; use Cloudinary uploads.');
  },
};
