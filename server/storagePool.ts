import crypto from 'node:crypto';
import fs from 'node:fs';
import { Readable } from 'node:stream';

export interface StoragePoolNode {
  id: string; // Safe short identifier matching ^[a-z0-9]{1,12}$ (e.g. n1, n2, r2a)
  label: string;
  endpoint: string; // Origin without trailing slash, e.g. https://<acct>.r2.cloudflarestorage.com
  region: string; // e.g. 'auto', 'us-east-1', 'eu-central-003'
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  prefix: string; // e.g. 'apks'
  maxBytes: number; // Configured capacity quota for this project/bucket
  forcePathStyle: boolean;
}

export interface StoragePoolNodeStats {
  id: string;
  label: string;
  bucket: string;
  endpointHost: string;
  prefix: string;
  healthy: boolean;
  error?: string;
  objectCount: number;
  usedBytes: number;
  usedLabel: string;
  maxBytes: number;
  maxLabel: string;
  freeBytes: number;
  freeLabel: string;
  usedPct: number;
}

export interface StoragePoolSummary {
  configured: boolean;
  nodeCount: number;
  healthyNodeCount: number;
  combinedCapacityBytes: number;
  combinedCapacityLabel: string;
  combinedUsedBytes: number;
  combinedUsedLabel: string;
  combinedFreeBytes: number;
  combinedFreeLabel: string;
  combinedUsedPct: number;
  totalObjectCount: number;
  nodes: StoragePoolNodeStats[];
  configWarnings?: string[];
}

export interface PooledHeadResult {
  node: StoragePoolNode;
  storageId: string;
  objectKey: string;
  fileSizeBytes: number;
  fileSizeLabel: string;
  sha256: string;
  contentType: string;
}

export interface PooledObjectRecord {
  node: StoragePoolNode;
  nodeId: string;
  nodeLabel: string;
  bucket: string;
  objectKey: string;
  storageId: string;
  sizeBytes: number;
  sizeLabel: string;
  lastModifiedMs: number;
  lastModifiedIso: string;
}

export interface PrunePoolResult {
  totalFound: number;
  kept: Array<{
    storageId: string;
    objectKey: string;
    nodeId: string;
    nodeLabel: string;
    sizeBytes: number;
    sizeLabel: string;
    lastModifiedIso: string;
  }>;
  deleted: Array<{
    storageId: string;
    objectKey: string;
    nodeId: string;
    nodeLabel: string;
    sizeBytes: number;
    sizeLabel: string;
    lastModifiedIso: string;
  }>;
  freedBytes: number;
  freedLabel: string;
  errors: string[];
}

const EMPTY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
const DEFAULT_NODE_MAX_BYTES = 10 * 1024 * 1024 * 1024; // 10 GB default per free project/bucket
const STATS_CACHE_TTL_MS = 60_000;

let cachedStats: { value: StoragePoolSummary; expiresAt: number } | null = null;
const loggedConfigWarnings = new Set<string>();

function warnOnce(key: string, message: string): void {
  if (loggedConfigWarnings.has(key)) return;
  loggedConfigWarnings.add(key);
  console.warn(message);
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function cleanEnv(raw: string | undefined): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function sanitizeNodeId(raw: string, fallbackIndex: number): string {
  const cleaned = raw.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12);
  return cleaned || `n${fallbackIndex + 1}`;
}

function sanitizePrefix(raw: string | undefined): string {
  const s = String(raw || '').trim();
  if (!s || s.includes('#')) return 'apks';
  const cleaned = s
    .replace(/^\/+|\/+$/g, '')
    .replace(/[^a-zA-Z0-9/_-]/g, '');
  return cleaned || 'apks';
}

function sanitizeRegion(raw: string | undefined): string {
  const s = String(raw || '').trim();
  if (!s || !/^[a-zA-Z0-9_-]{2,32}$/.test(s)) return 'auto';
  return s;
}

function isValidBucketName(bucket: string): boolean {
  return /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket);
}

function isValidAccessKeyId(endpoint: string, accessKeyId: string): boolean {
  if (!accessKeyId || /\s/.test(accessKeyId) || accessKeyId.includes('#')) return false;
  return accessKeyId.length >= 8 && accessKeyId.length <= 128;
}

function isValidSecretAccessKey(secretAccessKey: string): boolean {
  return secretAccessKey.length >= 16 && !/\s/.test(secretAccessKey);
}

function normalizeEndpoint(raw: string, bucketHint?: string): string {
  const cleaned = raw.trim().replace(/\/+$/, '');
  try {
    const u = new URL(cleaned);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    // Cloudflare R2 bucket dashboard shows S3 API URL as https://<acct>.r2.cloudflarestorage.com/<bucket>.
    // Since path-style signing appends /<bucket> automatically, strip any matching or single-segment bucket path on R2 endpoints.
    if (u.hostname.toLowerCase().endsWith('.r2.cloudflarestorage.com')) {
      const pathSeg = u.pathname.replace(/^\/+|\/+$/g, '');
      if (pathSeg && (!bucketHint || pathSeg.toLowerCase() === bucketHint.toLowerCase() || !pathSeg.includes('/'))) {
        return u.origin;
      }
    }
    return u.origin + (u.pathname === '/' ? '' : u.pathname.replace(/\/+$/, ''));
  } catch {
    return '';
  }
}

let lastLoadWarnings: string[] = [];

export function loadStoragePoolNodes(): StoragePoolNode[] {
  const nodes: StoragePoolNode[] = [];
  const seenIds = new Set<string>();
  const warnings: string[] = [];

  const pushNode = (candidate: Partial<StoragePoolNode>, idx: number) => {
    const rawBucket = String(candidate.bucket || '').trim();
    const bucket = rawBucket.toLowerCase();
    const endpoint = normalizeEndpoint(String(candidate.endpoint || ''), bucket);
    const accessKeyId = String(candidate.accessKeyId || '').trim();
    const secretAccessKey = String(candidate.secretAccessKey || '').trim();
    const labelRef = String(candidate.label || candidate.id || `Node ${idx + 1}`).trim();
    if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
      if (endpoint || bucket || accessKeyId || secretAccessKey) {
        const missing: string[] = [];
        if (!endpoint) missing.push('ENDPOINT');
        if (!bucket) missing.push('BUCKET');
        if (!accessKeyId) missing.push('ACCESS_KEY_ID');
        if (!secretAccessKey) missing.push('SECRET_ACCESS_KEY');
        warnings.push(`${labelRef}: missing ${missing.join(', ')}.`);
      }
      return;
    }

    let id = sanitizeNodeId(String(candidate.id || ''), idx);
    while (seenIds.has(id)) {
      id = sanitizeNodeId(`${id.slice(0, 9)}${idx + 1}`, idx + 1);
    }

    if (!isValidBucketName(bucket)) {
      const msg = `${labelRef} (${id}): invalid bucket name format.`;
      warnings.push(msg);
      warnOnce(
        `bucket:${id}:${bucket.length}`,
        `[storagePool] Skipping node ${id}: invalid bucket name format (must be lowercase letters, numbers, dots, or hyphens without '#').`
      );
      return;
    }
    if (!isValidAccessKeyId(endpoint, accessKeyId)) {
      const expected = endpoint.includes('.r2.cloudflarestorage.com') ? '32-char hex R2 key' : '16+ char key';
      const msg = `${labelRef} (${id}): invalid ACCESS_KEY_ID (expected ${expected}, got length ${accessKeyId.length}).`;
      warnings.push(msg);
      warnOnce(
        `key:${id}:${accessKeyId.length}`,
        `[storagePool] Skipping node ${id}: invalid accessKeyId (expected ${expected}, got length ${accessKeyId.length}).`
      );
      return;
    }
    if (!isValidSecretAccessKey(secretAccessKey)) {
      const msg = `${labelRef} (${id}): invalid SECRET_ACCESS_KEY length.`;
      warnings.push(msg);
      warnOnce(
        `secret:${id}:${secretAccessKey.length}`,
        `[storagePool] Skipping node ${id}: invalid secretAccessKey length.`
      );
      return;
    }

    seenIds.add(id);

    const maxBytesRaw = Number(candidate.maxBytes);
    const maxBytes =
      Number.isFinite(maxBytesRaw) && maxBytesRaw > 0 ? maxBytesRaw : DEFAULT_NODE_MAX_BYTES;

    nodes.push({
      id,
      label: String(candidate.label || `Storage Project ${nodes.length + 1}`).trim().slice(0, 64),
      endpoint,
      region: sanitizeRegion(candidate.region),
      bucket,
      accessKeyId,
      secretAccessKey,
      prefix: sanitizePrefix(candidate.prefix),
      maxBytes,
      forcePathStyle: candidate.forcePathStyle !== false,
    });
  };

  // Option 1: STORAGE_POOL_JSON (JSON array of bucket nodes)
  const rawJson = cleanEnv(process.env.STORAGE_POOL_JSON);
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson);
      if (Array.isArray(parsed)) {
        parsed.forEach((item, i) => {
          if (item && typeof item === 'object') {
            const obj = item as Record<string, unknown>;
            const maxGb = Number(obj.maxGb);
            pushNode(
              {
                id: typeof obj.id === 'string' ? obj.id : `p${i + 1}`,
                label: typeof obj.label === 'string' ? obj.label : undefined,
                endpoint: typeof obj.endpoint === 'string' ? obj.endpoint : '',
                region: typeof obj.region === 'string' ? obj.region : 'auto',
                bucket: typeof obj.bucket === 'string' ? obj.bucket : '',
                accessKeyId: typeof obj.accessKeyId === 'string' ? obj.accessKeyId : '',
                secretAccessKey: typeof obj.secretAccessKey === 'string' ? obj.secretAccessKey : '',
                prefix: typeof obj.prefix === 'string' ? obj.prefix : 'apks',
                maxBytes:
                  Number(obj.maxBytes) > 0
                    ? Number(obj.maxBytes)
                    : Number.isFinite(maxGb) && maxGb > 0
                      ? maxGb * 1024 * 1024 * 1024
                      : DEFAULT_NODE_MAX_BYTES,
                forcePathStyle: obj.forcePathStyle !== false,
              },
              i
            );
          }
        });
      }
    } catch {
      warnOnce(
        `json:${rawJson.length}`,
        '[storagePool] Invalid STORAGE_POOL_JSON; ignoring until valid JSON array is configured.'
      );
    }
  }

  // Option 2: Numbered env vars (supports NODE_1_*, STORAGE_NODE_1_*, R2_NODE_1_*, etc.)
  // Automatically discovers any NODE_n (e.g. NODE_3_ENDPOINT, NODE_3_BUCKET, etc.) and auto-expands
  const discoveredIndices = new Set<number>();
  for (let i = 1; i <= 30; i += 1) {
    discoveredIndices.add(i);
  }
  for (const k of Object.keys(process.env)) {
    const m = k.match(/^(?:STORAGE_NODE|NODE|R2_NODE|R2|STORAGE_PROJECT|PROJECT)_?(\d+)_/i);
    if (m) {
      const num = parseInt(m[1], 10);
      if (Number.isFinite(num) && num > 0 && num <= 100) {
        discoveredIndices.add(num);
      }
    }
  }

  const sortedIndices = Array.from(discoveredIndices).sort((a, b) => a - b);

  for (const i of sortedIndices) {
    const prefixes = [
      `STORAGE_NODE_${i}_`,
      `NODE_${i}_`,
      `R2_NODE_${i}_`,
      `R2_${i}_`,
      `STORAGE_PROJECT_${i}_`,
      `PROJECT_${i}_`,
    ];

    const getVal = (...suffixes: string[]) => {
      for (const p of prefixes) {
        for (const s of suffixes) {
          const v = cleanEnv(process.env[`${p}${s}`]);
          if (v) return v;
        }
      }
      return '';
    };

    const endpoint = getVal('ENDPOINT', 'URL', 'HOST', 'S3_ENDPOINT');
    const bucket = getVal('BUCKET', 'BUCKET_NAME', 'BUCKETNAME');
    const accessKeyId = getVal('ACCESS_KEY_ID', 'ACCESS_KEY', 'KEY_ID', 'KEYID', 'ACCESSKEYID');
    const secretAccessKey = getVal('SECRET_ACCESS_KEY', 'SECRET_KEY', 'SECRET', 'SECRETACCESSKEY');
    if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) continue;

    const maxGbRaw = getVal('MAX_GB', 'MAXGB', 'CAPACITY_GB', 'MAX_BYTES');
    const maxGb = Number(maxGbRaw);
    const label = getVal('LABEL', 'NAME', 'TITLE');
    const id = getVal('ID');
    const region = getVal('REGION', 'S3_REGION');
    const prefix = getVal('PREFIX', 'FOLDER');

    pushNode(
      {
        id: id || `n${i}`,
        label: label || `Storage Project ${i}`,
        endpoint,
        region: region || 'auto',
        bucket,
        accessKeyId,
        secretAccessKey,
        prefix: prefix || 'apks',
        maxBytes:
          Number.isFinite(maxGb) && maxGb > 0
            ? maxGb * 1024 * 1024 * 1024
            : DEFAULT_NODE_MAX_BYTES,
      },
      nodes.length
    );
  }

  // Fallback: unnumbered R2_* or STORAGE_* credentials if no numbered nodes were configured
  if (nodes.length === 0) {
    const unnumberedPrefixes = ['R2_', 'STORAGE_NODE_', 'STORAGE_', 'S3_'];
    const getUnnumberedVal = (...suffixes: string[]) => {
      for (const p of unnumberedPrefixes) {
        for (const s of suffixes) {
          const v = cleanEnv(process.env[`${p}${s}`]);
          if (v) return v;
        }
      }
      return '';
    };

    const endpoint = getUnnumberedVal('ENDPOINT', 'URL', 'HOST');
    const bucket = getUnnumberedVal('BUCKET', 'BUCKET_NAME');
    const accessKeyId = getUnnumberedVal('ACCESS_KEY_ID', 'ACCESS_KEY', 'KEY_ID');
    const secretAccessKey = getUnnumberedVal('SECRET_ACCESS_KEY', 'SECRET_KEY', 'SECRET');
    if (endpoint && bucket && accessKeyId && secretAccessKey) {
      pushNode(
        {
          id: 'n1',
          label: getUnnumberedVal('LABEL') || 'Cloudflare R2 Primary',
          endpoint,
          region: getUnnumberedVal('REGION') || 'auto',
          bucket,
          accessKeyId,
          secretAccessKey,
          prefix: getUnnumberedVal('PREFIX') || 'apks',
          maxBytes: DEFAULT_NODE_MAX_BYTES,
        },
        0
      );
    }
  }

  lastLoadWarnings = warnings;
  return nodes;
}

export function isStoragePoolConfigured(): boolean {
  return loadStoragePoolNodes().length > 0;
}

export function buildPooledStorageId(nodeId: string, ext: string): string {
  const safeId = sanitizeNodeId(nodeId, 0);
  const safeExt = ext && /^\.[a-zA-Z0-9]{1,16}$/.test(ext) ? ext.toLowerCase() : '.apk';
  return `pkg-p${safeId}-${crypto.randomUUID()}${safeExt}`;
}

export function parseNodeIdFromStorageId(storageId: string): string | null {
  const m = String(storageId || '').match(/^pkg-p([a-z0-9]{1,12})-[a-f0-9-]{8,}/i);
  return m ? m[1].toLowerCase() : null;
}

function buildObjectKey(node: StoragePoolNode, storageId: string): string {
  const safeFile = storageId.replace(/[^a-zA-Z0-9._-]/g, '');
  return node.prefix ? `${node.prefix}/${safeFile}` : safeFile;
}

function encodeRfc3986(str: string): string {
  return encodeURIComponent(str).replace(/[!'()*]/g, (c) =>
    '%' + c.charCodeAt(0).toString(16).toUpperCase()
  );
}

function encodeCanonicalPath(pathname: string): string {
  const parts = pathname.split('/');
  return parts.map((seg) => encodeRfc3986(seg)).join('/');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

function sha256Hex(data: string | Buffer): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function getSigningKey(secretAccessKey: string, dateStamp: string, region: string): Buffer {
  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, 's3');
  return hmacSha256(kService, 'aws4_request');
}

function formatAmzDate(date: Date): { amzDate: string; dateStamp: string } {
  const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return {
    amzDate: iso,
    dateStamp: iso.slice(0, 8),
  };
}

function buildSignedRequest(params: {
  node: StoragePoolNode;
  method: 'GET' | 'HEAD' | 'PUT' | 'DELETE';
  objectKey?: string;
  query?: Record<string, string>;
  payloadHash?: string;
  extraHeaders?: Record<string, string>;
}): { url: string; headers: Record<string, string> } {
  const { node, method, objectKey = '', query = {}, extraHeaders = {} } = params;
  const payloadHash = params.payloadHash || EMPTY_SHA256;

  const baseUrl = new URL(node.endpoint);
  const basePath = baseUrl.pathname === '/' ? '' : baseUrl.pathname.replace(/\/+$/, '');
  const keyPath = objectKey ? `/${objectKey.replace(/^\/+/, '')}` : '';

  const host = node.forcePathStyle ? baseUrl.host : `${node.bucket}.${baseUrl.host}`;
  const rawPathname = node.forcePathStyle ? `${basePath}/${node.bucket}${keyPath}` : `${basePath}${keyPath || '/'}`;
  const canonicalUri = encodeCanonicalPath(rawPathname);

  const sortedQueryKeys = Object.keys(query).sort();
  const canonicalQuery = sortedQueryKeys
    .map((k) => `${encodeRfc3986(k)}=${encodeRfc3986(query[k])}`)
    .join('&');

  const { amzDate, dateStamp } = formatAmzDate(new Date());

  const headersToSign: Record<string, string> = {
    host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  for (const [k, v] of Object.entries(extraHeaders)) {
    const lk = k.toLowerCase();
    if (v !== undefined && v !== null && lk !== 'content-length') {
      headersToSign[lk] = String(v).trim();
    }
  }

  const sortedHeaderKeys = Object.keys(headersToSign).sort();
  const canonicalHeaders = sortedHeaderKeys.map((k) => `${k}:${headersToSign[k]}\n`).join('');
  const signedHeaders = sortedHeaderKeys.join(';');

  const canonicalRequest = [
    method,
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${node.region}/s3/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const signingKey = getSigningKey(node.secretAccessKey, dateStamp, node.region);
  const signature = crypto
    .createHmac('sha256', signingKey)
    .update(stringToSign, 'utf8')
    .digest('hex');

  const authorization =
    `AWS4-HMAC-SHA256 Credential=${node.accessKeyId}/${credentialScope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const outHeaders: Record<string, string> = {
    ...extraHeaders,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
    Authorization: authorization,
  };
  // Node fetch manages Host automatically from URL.
  delete outHeaders.host;
  delete outHeaders.Host;

  const url = `${baseUrl.protocol}//${host}${canonicalUri}${canonicalQuery ? `?${canonicalQuery}` : ''}`;
  return { url, headers: outHeaders };
}

function extractXmlTag(xml: string, tag: string): string {
  const m = xml.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'i'));
  return m ? m[1].trim() : '';
}

async function fetchSingleNodeStats(node: StoragePoolNode): Promise<StoragePoolNodeStats> {
  let host = node.endpoint;
  try {
    host = new URL(node.endpoint).host;
  } catch {
    // keep raw
  }
  const base: StoragePoolNodeStats = {
    id: node.id,
    label: node.label,
    bucket: node.bucket,
    endpointHost: host,
    prefix: node.prefix,
    healthy: false,
    objectCount: 0,
    usedBytes: 0,
    usedLabel: '0 B',
    maxBytes: node.maxBytes,
    maxLabel: formatBytes(node.maxBytes),
    freeBytes: node.maxBytes,
    freeLabel: formatBytes(node.maxBytes),
    usedPct: 0,
  };

  try {
    let continuationToken = '';
    let pages = 0;
    let totalCount = 0;
    let totalBytes = 0;

    while (pages < 10) {
      pages += 1;
      const query: Record<string, string> = { 'list-type': '2' };
      if (node.prefix) query.prefix = `${node.prefix}/`;
      if (continuationToken) query['continuation-token'] = continuationToken;

      const { url, headers } = buildSignedRequest({
        node,
        method: 'GET',
        query,
        payloadHash: EMPTY_SHA256,
      });

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      let resp: Response;
      try {
        resp = await fetch(url, { method: 'GET', headers, signal: controller.signal });
      } finally {
        clearTimeout(timer);
      }

      if (!resp.ok) {
        return {
          ...base,
          error: `HTTP ${resp.status}`,
        };
      }

      const xml = await resp.text();
      const sizeMatches = xml.match(/<Size>(\d+)<\/Size>/gi) || [];
      for (const s of sizeMatches) {
        const num = Number(s.replace(/<\/?Size>/gi, ''));
        if (Number.isFinite(num) && num >= 0) {
          totalBytes += num;
          totalCount += 1;
        }
      }

      const isTruncated = extractXmlTag(xml, 'IsTruncated').toLowerCase() === 'true';
      const nextToken = extractXmlTag(xml, 'NextContinuationToken');
      if (!isTruncated || !nextToken) break;
      continuationToken = nextToken;
    }

    const freeBytes = Math.max(0, node.maxBytes - totalBytes);
    const usedPct =
      node.maxBytes > 0 ? Math.min(100, Math.round((totalBytes / node.maxBytes) * 1000) / 10) : 0;

    return {
      ...base,
      healthy: true,
      objectCount: totalCount,
      usedBytes: totalBytes,
      usedLabel: formatBytes(totalBytes),
      freeBytes,
      freeLabel: formatBytes(freeBytes),
      usedPct,
    };
  } catch (err) {
    return {
      ...base,
      error: err instanceof Error ? err.message : 'Unreachable',
    };
  }
}

export async function getStoragePoolSummary(forceRefresh = false): Promise<StoragePoolSummary> {
  if (!forceRefresh && cachedStats && Date.now() < cachedStats.expiresAt) {
    return cachedStats.value;
  }

  const nodes = loadStoragePoolNodes();
  const configWarnings = [...lastLoadWarnings];
  if (nodes.length === 0) {
    return {
      configured: false,
      nodeCount: 0,
      healthyNodeCount: 0,
      combinedCapacityBytes: 0,
      combinedCapacityLabel: '0 B',
      combinedUsedBytes: 0,
      combinedUsedLabel: '0 B',
      combinedFreeBytes: 0,
      combinedFreeLabel: '0 B',
      combinedUsedPct: 0,
      totalObjectCount: 0,
      nodes: [],
      configWarnings,
    };
  }

  const statsList = await Promise.all(nodes.map((n) => fetchSingleNodeStats(n)));
  const healthyNodeCount = statsList.filter((s) => s.healthy).length;
  let combinedCapacityBytes = 0;
  let combinedUsedBytes = 0;
  let totalObjectCount = 0;
  for (const s of statsList) {
    combinedCapacityBytes += s.maxBytes;
    combinedUsedBytes += s.usedBytes;
    totalObjectCount += s.objectCount;
  }
  const combinedFreeBytes = Math.max(0, combinedCapacityBytes - combinedUsedBytes);
  const combinedUsedPct =
    combinedCapacityBytes > 0
      ? Math.min(100, Math.round((combinedUsedBytes / combinedCapacityBytes) * 1000) / 10)
      : 0;

  const summary: StoragePoolSummary = {
    configured: true,
    nodeCount: nodes.length,
    healthyNodeCount,
    combinedCapacityBytes,
    combinedCapacityLabel: formatBytes(combinedCapacityBytes),
    combinedUsedBytes,
    combinedUsedLabel: formatBytes(combinedUsedBytes),
    combinedFreeBytes,
    combinedFreeLabel: formatBytes(combinedFreeBytes),
    combinedUsedPct,
    totalObjectCount,
    nodes: statsList,
    configWarnings,
  };

  cachedStats = { value: summary, expiresAt: Date.now() + STATS_CACHE_TTL_MS };
  return summary;
}

export async function putPooledObjectFromFile(params: {
  ext: string;
  filePath: string;
  contentType: string;
  fileSizeBytes: number;
  sha256: string;
}): Promise<{
  storageId: string;
  nodeId: string;
  nodeLabel: string;
  fileSizeBytes: number;
  sha256: string;
}> {
  const nodes = loadStoragePoolNodes();
  if (nodes.length === 0) {
    throw new Error('No cloud storage pool nodes configured');
  }

  const summary = await getStoragePoolSummary(false);
  const statsById = new Map(summary.nodes.map((s) => [s.id, s]));

  // Sort nodes so healthy projects with enough free space (and highest free space) go first.
  const ordered = [...nodes].sort((a, b) => {
    const sa = statsById.get(a.id);
    const sb = statsById.get(b.id);
    const aFit = (!sa || sa.healthy) && (!sa || sa.freeBytes >= params.fileSizeBytes);
    const bFit = (!sb || sb.healthy) && (!sb || sb.freeBytes >= params.fileSizeBytes);
    if (aFit !== bFit) return aFit ? -1 : 1;
    const freeA = sa ? sa.freeBytes : a.maxBytes;
    const freeB = sb ? sb.freeBytes : b.maxBytes;
    return freeB - freeA;
  });

  let lastErr: unknown = null;
  for (const node of ordered) {
    const storageId = buildPooledStorageId(node.id, params.ext);
    const objectKey = buildObjectKey(node, storageId);
    try {
      const { url, headers } = buildSignedRequest({
        node,
        method: 'PUT',
        objectKey,
        payloadHash: params.sha256,
        extraHeaders: {
          'content-type': params.contentType,
          'x-amz-meta-sha256': params.sha256,
        },
      });

      const webStream = Readable.toWeb(fs.createReadStream(params.filePath)) as ReadableStream<Uint8Array>;
      const resp = await fetch(url, {
        method: 'PUT',
        headers: {
          ...headers,
          'Content-Length': String(params.fileSizeBytes),
        },
        body: webStream,
        // Node undici requires duplex: 'half' when streaming a request body
        duplex: 'half',
      } as RequestInit);

      if (!resp.ok) {
        const txt = await resp.text().catch(() => '');
        throw new Error(`Node ${node.id} PUT failed (HTTP ${resp.status}): ${txt.slice(0, 120)}`);
      }

      // Invalidate stats cache so next upload & dashboard see updated free space.
      cachedStats = null;

      return {
        storageId,
        nodeId: node.id,
        nodeLabel: node.label,
        fileSizeBytes: params.fileSizeBytes,
        sha256: params.sha256,
      };
    } catch (err) {
      lastErr = err;
      console.warn(`[storagePool] Upload to node ${node.id} failed, trying next:`, err instanceof Error ? err.message : err);
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error('All storage pool nodes failed to accept upload');
}

async function headOnNode(node: StoragePoolNode, storageId: string): Promise<PooledHeadResult | null> {
  const objectKey = buildObjectKey(node, storageId);
  const { url, headers } = buildSignedRequest({
    node,
    method: 'HEAD',
    objectKey,
    payloadHash: EMPTY_SHA256,
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  let resp: Response;
  try {
    resp = await fetch(url, { method: 'HEAD', headers, signal: controller.signal });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }

  if (!resp.ok) return null;
  const sizeBytes = Number(resp.headers.get('content-length') || 0);
  const metaSha = (resp.headers.get('x-amz-meta-sha256') || '').trim().toLowerCase();
  const contentType = resp.headers.get('content-type') || 'application/octet-stream';

  return {
    node,
    storageId,
    objectKey,
    fileSizeBytes: sizeBytes,
    fileSizeLabel: formatBytes(sizeBytes),
    sha256: /^[a-f0-9]{64}$/.test(metaSha) ? metaSha : '',
    contentType,
  };
}

export async function headPooledObject(storageId: string): Promise<PooledHeadResult | null> {
  const nodes = loadStoragePoolNodes();
  if (nodes.length === 0) return null;

  const hintedId = parseNodeIdFromStorageId(storageId);
  if (hintedId) {
    const target = nodes.find((n) => n.id === hintedId);
    if (target) {
      const hit = await headOnNode(target, storageId);
      if (hit) return hit;
    }
  }

  // Fallback probe across all configured projects (handles migrated/legacy IDs).
  for (const node of nodes) {
    if (hintedId && node.id === hintedId) continue;
    const hit = await headOnNode(node, storageId);
    if (hit) return hit;
  }
  return null;
}

export async function openPooledObjectStream(
  storageId: string,
  rangeHeader?: string
): Promise<{
  stream: Readable;
  fileSizeBytes: number;
  totalSizeBytes: number;
  contentRange: string;
  isPartial: boolean;
  sha256: string;
  contentType: string;
  nodeId: string;
} | null> {
  const head = await headPooledObject(storageId);
  if (!head) return null;

  const extraHeaders = rangeHeader ? { range: rangeHeader } : undefined;
  const { url, headers } = buildSignedRequest({
    node: head.node,
    method: 'GET',
    objectKey: head.objectKey,
    payloadHash: EMPTY_SHA256,
    extraHeaders,
  });

  // Abort only if upstream response headers stall, not during long large-APK body streaming.
  const controller = new AbortController();
  const headerTimer = setTimeout(() => controller.abort(), 20_000);
  let resp: globalThis.Response;
  try {
    resp = await fetch(url, { method: 'GET', headers, signal: controller.signal });
  } finally {
    clearTimeout(headerTimer);
  }
  if (!resp.ok || !resp.body) return null;

  const isPartial = resp.status === 206;
  const contentRange = resp.headers.get('content-range') || '';
  const sizeBytes = Number(resp.headers.get('content-length') || 0);
  const totalSizeBytes = head.fileSizeBytes > 0 ? head.fileSizeBytes : sizeBytes;
  const metaSha = (resp.headers.get('x-amz-meta-sha256') || head.sha256 || '').trim().toLowerCase();
  const contentType = resp.headers.get('content-type') || head.contentType || 'application/octet-stream';

  return {
    stream: Readable.fromWeb(resp.body as unknown as import('node:stream/web').ReadableStream),
    fileSizeBytes: sizeBytes > 0 ? sizeBytes : totalSizeBytes,
    totalSizeBytes,
    contentRange,
    isPartial,
    sha256: /^[a-f0-9]{64}$/.test(metaSha) ? metaSha : '',
    contentType,
    nodeId: head.node.id,
  };
}

function decodeBasicXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

async function listNodeObjects(node: StoragePoolNode): Promise<PooledObjectRecord[]> {
  const items: PooledObjectRecord[] = [];
  let continuationToken = '';
  let pages = 0;

  while (pages < 25) {
    pages += 1;
    const query: Record<string, string> = { 'list-type': '2' };
    if (node.prefix) query.prefix = `${node.prefix}/`;
    if (continuationToken) query['continuation-token'] = continuationToken;

    const { url, headers } = buildSignedRequest({
      node,
      method: 'GET',
      query,
      payloadHash: EMPTY_SHA256,
    });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    let resp: Response;
    try {
      resp = await fetch(url, { method: 'GET', headers, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }

    if (!resp.ok) {
      throw new Error(`Node ${node.label} (${node.bucket}) list failed: HTTP ${resp.status}`);
    }

    const xml = await resp.text();
    const contentsMatches = xml.match(/<Contents>[\s\S]*?<\/Contents>/gi) || [];
    for (const block of contentsMatches) {
      const key = decodeBasicXmlEntities(extractXmlTag(block, 'Key'));
      if (!key || key.endsWith('/')) continue;
      const sizeBytes = Number(extractXmlTag(block, 'Size') || 0);
      const lastModifiedIso = extractXmlTag(block, 'LastModified');
      const lastModifiedMs = lastModifiedIso ? Date.parse(lastModifiedIso) || 0 : 0;
      const storageId = key.split('/').pop() || key;
      items.push({
        node,
        nodeId: node.id,
        nodeLabel: node.label,
        bucket: node.bucket,
        objectKey: key,
        storageId,
        sizeBytes: Number.isFinite(sizeBytes) && sizeBytes >= 0 ? sizeBytes : 0,
        sizeLabel: formatBytes(sizeBytes),
        lastModifiedMs,
        lastModifiedIso,
      });
    }

    const isTruncated = extractXmlTag(xml, 'IsTruncated').toLowerCase() === 'true';
    const nextToken = extractXmlTag(xml, 'NextContinuationToken');
    if (!isTruncated || !nextToken) break;
    continuationToken = decodeBasicXmlEntities(nextToken);
  }

  return items;
}

export async function listPooledObjects(): Promise<PooledObjectRecord[]> {
  const nodes = loadStoragePoolNodes();
  if (nodes.length === 0) return [];

  const all: PooledObjectRecord[] = [];
  const seenKey = new Set<string>();
  const results = await Promise.allSettled(nodes.map((node) => listNodeObjects(node)));
  for (const res of results) {
    if (res.status !== 'fulfilled') continue;
    for (const item of res.value) {
      const dedupeKey = `${item.node.endpoint}|${item.bucket}|${item.objectKey}`;
      if (seenKey.has(dedupeKey)) continue;
      seenKey.add(dedupeKey);
      all.push(item);
    }
  }

  all.sort((a, b) => b.lastModifiedMs - a.lastModifiedMs);
  return all;
}

export async function deletePooledObject(node: StoragePoolNode, objectKey: string): Promise<boolean> {
  const { url, headers } = buildSignedRequest({
    node,
    method: 'DELETE',
    objectKey,
    payloadHash: EMPTY_SHA256,
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const resp = await fetch(url, { method: 'DELETE', headers, signal: controller.signal });
    if (resp.ok || resp.status === 204 || resp.status === 404) {
      cachedStats = null;
      return true;
    }
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function pruneStoragePoolKeepLatest(keepLatest = 3): Promise<PrunePoolResult> {
  const safeKeep = Math.max(0, Math.min(50, Math.floor(keepLatest)));
  const all = await listPooledObjects();
  const keptRecords = all.slice(0, safeKeep);
  const toDelete = all.slice(safeKeep);

  const deleted: PrunePoolResult['deleted'] = [];
  const errors: string[] = [];
  let freedBytes = 0;

  for (const item of toDelete) {
    try {
      const ok = await deletePooledObject(item.node, item.objectKey);
      if (ok) {
        freedBytes += item.sizeBytes;
        deleted.push({
          storageId: item.storageId,
          objectKey: item.objectKey,
          nodeId: item.nodeId,
          nodeLabel: item.nodeLabel,
          sizeBytes: item.sizeBytes,
          sizeLabel: item.sizeLabel,
          lastModifiedIso: item.lastModifiedIso,
        });
      } else {
        errors.push(`Failed to delete ${item.storageId} from ${item.nodeLabel}.`);
      }
    } catch (err) {
      errors.push(
        `Error deleting ${item.storageId}: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  cachedStats = null;

  return {
    totalFound: all.length,
    kept: keptRecords.map((item) => ({
      storageId: item.storageId,
      objectKey: item.objectKey,
      nodeId: item.nodeId,
      nodeLabel: item.nodeLabel,
      sizeBytes: item.sizeBytes,
      sizeLabel: item.sizeLabel,
      lastModifiedIso: item.lastModifiedIso,
    })),
    deleted,
    freedBytes,
    freedLabel: formatBytes(freedBytes),
    errors,
  };
}

