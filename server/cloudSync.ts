import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const BUCKET_NAME = 'campfire-persistence';
const DB_OBJECT_PATH = 'arena-db.json';

let cachedClient: SupabaseClient | null | undefined;
let bucketReadyPromise: Promise<boolean> | null = null;

function getCredentials(): { url: string; serviceKey: string } | null {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !serviceKey) return null;
  return { url, serviceKey };
}

export function isCloudSyncConfigured(): boolean {
  return getCredentials() !== null;
}

export function getSupabaseAdminClient(): SupabaseClient | null {
  if (cachedClient !== undefined) return cachedClient;
  const creds = getCredentials();
  if (!creds) {
    cachedClient = null;
    return null;
  }
  cachedClient = createClient(creds.url, creds.serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
  return cachedClient;
}

async function ensureCloudBucket(): Promise<boolean> {
  const client = getSupabaseAdminClient();
  if (!client) return false;
  if (bucketReadyPromise) return bucketReadyPromise;

  bucketReadyPromise = (async () => {
    try {
      const { data, error } = await client.storage.getBucket(BUCKET_NAME);
      if (data && !error) {
        return true;
      }
      const { error: createErr } = await client.storage.createBucket(BUCKET_NAME, {
        public: false,
      });
      if (!createErr || String(createErr.message || '').toLowerCase().includes('already exists')) {
        return true;
      }
      console.error('[CloudSync] Failed to ensure storage bucket:', createErr.message);
      bucketReadyPromise = null;
      return false;
    } catch (err: any) {
      console.error('[CloudSync] Bucket check error:', err?.message || err);
      bucketReadyPromise = null;
      return false;
    }
  })();

  return bucketReadyPromise;
}

export async function downloadCloudDbJson(): Promise<
  { status: 'ok'; text: string } | { status: 'not_found' } | { status: 'error' }
> {
  const client = getSupabaseAdminClient();
  if (!client) return { status: 'error' };
  const ready = await ensureCloudBucket();
  if (!ready) return { status: 'error' };

  try {
    const result = await Promise.race([
      client.storage.from(BUCKET_NAME).download(DB_OBJECT_PATH),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 8000)),
    ]);
    if (result.error) {
      const msg = String(result.error.message || '').toLowerCase();
      const statusCode = Number((result.error as any)?.statusCode || (result.error as any)?.status || 0);
      if (statusCode === 404 || msg.includes('not found') || msg.includes('object not found')) {
        return { status: 'not_found' };
      }
      console.error('[CloudSync] Download DB error:', result.error.message);
      return { status: 'error' };
    }
    if (!result.data) {
      return { status: 'not_found' };
    }
    const text = await result.data.text();
    if (!text.trim()) {
      return { status: 'not_found' };
    }
    return { status: 'ok', text };
  } catch (err: any) {
    console.error('[CloudSync] Download DB exception:', err?.message || err);
    return { status: 'error' };
  }
}

let activeSyncPromise: Promise<void> | null = null;
let pendingSnapshotFn: (() => string | null) | null = null;

async function uploadDbSnapshot(jsonText: string): Promise<void> {
  const client = getSupabaseAdminClient();
  if (!client) return;
  const ready = await ensureCloudBucket();
  if (!ready) return;

  const { error } = await client.storage
    .from(BUCKET_NAME)
    .upload(DB_OBJECT_PATH, Buffer.from(jsonText, 'utf8'), {
      contentType: 'application/json',
      upsert: true,
    });
  if (error) {
    console.error('[CloudSync] Failed to upload DB snapshot:', error.message);
  }
}

export function queueCloudDbUpload(getSnapshot: () => string | null): Promise<void> {
  if (!isCloudSyncConfigured()) return Promise.resolve();
  pendingSnapshotFn = getSnapshot;
  if (activeSyncPromise) return activeSyncPromise;

  activeSyncPromise = (async () => {
    try {
      while (pendingSnapshotFn) {
        const reader = pendingSnapshotFn;
        pendingSnapshotFn = null;
        const jsonText = reader();
        if (jsonText) {
          await uploadDbSnapshot(jsonText);
        }
      }
    } finally {
      activeSyncPromise = null;
    }
  })();

  return activeSyncPromise;
}

export async function flushCloudSync(): Promise<void> {
  if (activeSyncPromise) {
    await activeSyncPromise.catch(() => {});
  }
}

export async function uploadCloudAsset(
  objectPath: string,
  buffer: Buffer,
  contentType = 'application/octet-stream',
): Promise<boolean> {
  const client = getSupabaseAdminClient();
  if (!client) return false;
  const ready = await ensureCloudBucket();
  if (!ready) return false;

  try {
    const { error } = await client.storage.from(BUCKET_NAME).upload(objectPath, buffer, {
      contentType,
      upsert: true,
    });
    if (error) {
      console.error('[CloudSync] Failed to upload asset:', objectPath, error.message);
      return false;
    }
    return true;
  } catch (err: any) {
    console.error('[CloudSync] Asset upload error:', objectPath, err?.message || err);
    return false;
  }
}

export async function downloadCloudAsset(objectPath: string): Promise<Buffer | null> {
  const client = getSupabaseAdminClient();
  if (!client) return null;
  const ready = await ensureCloudBucket();
  if (!ready) return null;

  try {
    const { data, error } = await Promise.race([
      client.storage.from(BUCKET_NAME).download(objectPath),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 8000)),
    ]);
    if (error || !data) return null;
    const arrayBuf = await data.arrayBuffer();
    return Buffer.from(arrayBuf);
  } catch {
    return null;
  }
}

export async function deleteCloudAsset(objectPath: string): Promise<void> {
  const client = getSupabaseAdminClient();
  if (!client) return;
  const ready = await ensureCloudBucket();
  if (!ready) return;

  try {
    await client.storage.from(BUCKET_NAME).remove([objectPath]);
  } catch {
    // Best-effort cleanup
  }
}
