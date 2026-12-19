'use strict';
/**
 * 소소햄이 추천하는 가격비교 — '이 상품 찾아줘요' 접수 API (Vercel Node.js Serverless Function)
 *
 *  POST /api/request   { name, url?, anon_key?, notify_agreed? }
 *   - 상품명 또는 모델명(name) 필수(2~80자), 참고 링크(url) 선택(http/https, 500자),
 *     anon_key(선택, 앱인토스 전환 대비), notify_agreed(boolean, 선택)
 *   - 이름·연락처 같은 개인정보는 받지 않는다.
 *   - 같은 정규화 상품명(name_norm)이 이미 received/checking 이면 새 행 대신
 *     duplicate_count + 1 로 합치고 기존 접수번호(code)를 돌려준다.
 *   - 같은 ip_hash(IP를 sha256 해시)에서 1분에 3회를 넘는 제출은 429.
 *
 *  GET /api/request?code=PCP-XXXXXXXX
 *   - 해당 접수번호 1건의 상태(received|checking|done)만 돌려준다. 목록 API 없음.
 *     응답에 상품명·URL 등 요청 내용을 담지 않아 타인 요청이 노출되지 않는다.
 *
 *  저장소: Neon Postgres HTTPS SQL 엔드포인트(https://<host>/sql, 443)
 *   - 환경변수 DATABASE_URL (postgresql://...@<host>.neon.tech/<db>?sslmode=require)
 *   - 의존성 없음: Node 내장 fetch/AbortSignal/URL/crypto 만 사용
 *   - pcp_requests · pcp_request_hits 테이블은 CREATE TABLE IF NOT EXISTS 로 자동 생성
 *   - 연결 문자열·쿼리 결과는 어떤 응답에도 담지 않는다.
 */

const crypto = require('crypto');
const { URL } = require('url');

const CODE_PREFIX = 'PCP-';
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 0/O/1/I 제외 (32자 → 편향 없음)
const CODE_LEN = 8;
const CODE_RE = /^PCP-[A-HJ-NP-Z2-9]{8}$/;
const NAME_MAX = 80;
const URL_MAX = 500;
const ANON_MAX = 128;
const BODY_MAX_BYTES = 8192;
const RATE_WINDOW_SEC = 60;
const RATE_MAX_SUBMITS = 3;
const IP_SALT = 'sosotem-pcp-ip-v1';
const SQL_TIMEOUT_MS = 12000;

const STATUS_LABELS = {
  received: '접수됨',
  checking: '확인 중',
  done: '반영 완료'
};

const DDL = [
  'CREATE TABLE IF NOT EXISTS pcp_requests (' +
    "code text PRIMARY KEY, " +
    "name text NOT NULL, " +
    "name_norm text NOT NULL, " +
    "url text NOT NULL DEFAULT '', " +
    "anon_key text NOT NULL DEFAULT '', " +
    'notify_agreed boolean NOT NULL DEFAULT false, ' +
    "status text NOT NULL DEFAULT 'received', " +
    'duplicate_count integer NOT NULL DEFAULT 1, ' +
    "ip_hash text NOT NULL DEFAULT '', " +
    'created_at timestamptz NOT NULL DEFAULT now(), ' +
    'updated_at timestamptz NOT NULL DEFAULT now())',
  'CREATE INDEX IF NOT EXISTS pcp_requests_name_norm_idx ON pcp_requests (name_norm)',
  'CREATE INDEX IF NOT EXISTS pcp_requests_status_idx ON pcp_requests (status, created_at)',
  'CREATE TABLE IF NOT EXISTS pcp_request_hits (' +
    'id bigserial PRIMARY KEY, ' +
    'ip_hash text NOT NULL, ' +
    'created_at timestamptz NOT NULL DEFAULT now())',
  'CREATE INDEX IF NOT EXISTS pcp_request_hits_ip_idx ON pcp_request_hits (ip_hash, created_at)',
  'CREATE INDEX IF NOT EXISTS pcp_request_hits_created_idx ON pcp_request_hits (created_at)'
];

let schemaPromise = null;

function getDbConfig() {
  const conn = (process.env.DATABASE_URL || '').trim();
  if (!conn) return null;
  let host = '';
  try { host = new URL(conn).hostname || ''; } catch (e) { return null; }
  if (!/\.neon\.tech$/i.test(host)) return null;
  return { conn: conn, endpoint: 'https://' + host + '/sql' };
}

async function neonSql(cfg, query, params) {
  let res;
  try {
    res = await fetch(cfg.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Neon-Connection-String': cfg.conn,
        'Neon-Raw-Text-Output': 'true'
      },
      body: JSON.stringify({ query: query, params: params || [] }),
      signal: AbortSignal.timeout(SQL_TIMEOUT_MS)
    });
  } catch (e) {
    const err = new Error('db_unreachable');
    err.code = 'db_unreachable';
    throw err;
  }
  if (!res.ok) {
    let detail = '';
    try { detail = (await res.text()).slice(0, 300); } catch (e) { /* ignore */ }
    const err = new Error('db_http_' + res.status);
    err.code = 'db_error';
    err.detail = detail;
    throw err;
  }
  try {
    return await res.json();
  } catch (e) {
    const err = new Error('db_bad_json');
    err.code = 'db_error';
    throw err;
  }
}

function ensureSchema(cfg) {
  if (!schemaPromise) {
    schemaPromise = (async function () {
      for (let i = 0; i < DDL.length; i++) {
        await neonSql(cfg, DDL[i]);
      }
    })().catch(function (e) { schemaPromise = null; throw e; });
  }
  return schemaPromise;
}

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

function allowOrigin(origin) {
  if (!origin) return null;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin;
  return null;
}

function applyCors(req, res) {
  const origin = req.headers && req.headers.origin;
  const allowed = allowOrigin(origin);
  if (allowed) {
    res.setHeader('Access-Control-Allow-Origin', allowed);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Accept, Content-Type');
    res.setHeader('Access-Control-Max-Age', '600');
  }
}

function clientIp(req) {
  const xff = req.headers && req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) return xff.split(',')[0].trim();
  const real = req.headers && req.headers['x-real-ip'];
  if (typeof real === 'string' && real.trim()) return real.trim();
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

function hashIp(ip) {
  return crypto.createHash('sha256').update(IP_SALT + '|' + String(ip || 'unknown')).digest('hex').slice(0, 32);
}

function cleanText(raw, max) {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function normalizeName(name) {
  try {
    return name.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  } catch (e) {
    return name.toLowerCase().replace(/[^0-9a-z가-힣]+/g, '');
  }
}

let codeCounter = 0;

function makeCode() {
  /* 무작위 바이트에 현재 시각·프로세스·호출 순번을 섞어 콜드스타트 스냅샷 복원 시에도
     같은 코드가 반복될 수 있는 경우를 줄인다. */
  codeCounter++;
  const src = Buffer.concat([
    crypto.randomBytes(16),
    Buffer.from(Date.now() + ':' + process.pid + ':' + codeCounter)
  ]);
  const digest = crypto.createHash('sha256').update(src).digest();
  let out = '';
  for (let i = 0; i < CODE_LEN; i++) out += CODE_ALPHABET[digest[i] % CODE_ALPHABET.length];
  return CODE_PREFIX + out;
}

function toIso(ms) {
  const n = Number(ms);
  if (!isFinite(n)) return null;
  try { return new Date(n).toISOString(); } catch (e) { return null; }
}

function readBody(req) {
  return new Promise(function (resolve, reject) {
    if (req.body !== undefined && req.body !== null) {
      if (typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return resolve(req.body);
      if (Buffer.isBuffer(req.body) || typeof req.body === 'string') {
        const text = String(req.body);
        if (text.length > BODY_MAX_BYTES) return reject(Object.assign(new Error('too_large'), { code: 'too_large' }));
        try { return resolve(text ? JSON.parse(text) : {}); } catch (e) {
          return reject(Object.assign(new Error('bad_json'), { code: 'bad_json' }));
        }
      }
    }
    let size = 0;
    const chunks = [];
    req.on('data', function (chunk) {
      size += chunk.length;
      if (size > BODY_MAX_BYTES) {
        reject(Object.assign(new Error('too_large'), { code: 'too_large' }));
        try { req.destroy(); } catch (e) { /* ignore */ }
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', function () {
      const text = Buffer.concat(chunks).toString('utf8');
      if (!text) return resolve({});
      try { resolve(JSON.parse(text)); } catch (e) {
        reject(Object.assign(new Error('bad_json'), { code: 'bad_json' }));
      }
    });
    req.on('error', function () { reject(Object.assign(new Error('read_error'), { code: 'bad_json' })); });
  });
}

async function handlePost(req, res) {
  const cfg = getDbConfig();
  if (!cfg) {
    console.error('[api/request] DATABASE_URL is not set');
    return send(res, 503, { ok: false, error: 'not_configured', message: '접수 저장소가 아직 준비되지 않았어요. 잠시 후 다시 시도해 주세요.' });
  }

  let body;
  try {
    body = await readBody(req);
  } catch (e) {
    const status = e && e.code === 'too_large' ? 413 : 400;
    return send(res, status, { ok: false, error: 'invalid_body', message: '요청 형식을 확인해 주세요.' });
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return send(res, 400, { ok: false, error: 'invalid_body', message: '요청 형식을 확인해 주세요.' });
  }

  const nameRaw = typeof body.name === 'string' ? body.name : '';
  const name = cleanText(nameRaw, NAME_MAX + 1);
  if (!name || name.length > NAME_MAX) {
    return send(res, 400, { ok: false, error: 'invalid_name', message: '상품명 또는 모델명을 2~80자로 적어 주세요.' });
  }
  const nameNorm = normalizeName(name);
  if (nameNorm.length < 2) {
    return send(res, 400, { ok: false, error: 'invalid_name', message: '상품명 또는 모델명을 조금 더 자세히 적어 주세요.' });
  }

  const url = cleanText(typeof body.url === 'string' ? body.url : '', URL_MAX + 1);
  if (url && (url.length > URL_MAX || !/^https?:\/\/\S+$/i.test(url))) {
    return send(res, 400, { ok: false, error: 'invalid_url', message: '참고 링크는 http:// 또는 https://로 시작하는 주소를 넣어 주세요.' });
  }

  const anonKey = cleanText(typeof body.anon_key === 'string' ? body.anon_key : '', ANON_MAX);
  const notifyAgreed = body.notify_agreed === true || body.notify_agreed === 'true';

  await ensureSchema(cfg);

  // 같은 IP에서 1분에 3회 초과 제출 제한
  const ipHash = hashIp(clientIp(req));
  const cnt = await neonSql(
    cfg,
    "SELECT count(*)::int AS n FROM pcp_request_hits WHERE ip_hash = $1 AND created_at > now() - interval '" + RATE_WINDOW_SEC + " seconds'",
    [ipHash]
  );
  const hits = Number((cnt.rows && cnt.rows[0] && cnt.rows[0].n) || 0);
  if (hits >= RATE_MAX_SUBMITS) {
    res.setHeader('Retry-After', String(RATE_WINDOW_SEC));
    return send(res, 429, {
      ok: false,
      error: 'rate_limited',
      retry_after: RATE_WINDOW_SEC,
      message: '요청이 잠깐 사이에 많이 들어왔어요. 1분 뒤에 다시 시도해 주세요.'
    });
  }
  await neonSql(cfg, 'INSERT INTO pcp_request_hits (ip_hash) VALUES ($1)', [ipHash]);
  if (Math.random() < 0.05) {
    neonSql(cfg, "DELETE FROM pcp_request_hits WHERE created_at < now() - interval '1 day'").catch(function () {});
  }

  // 같은 정규화 상품명이 이미 접수됨/확인 중이면 합친다.
  const dup = await neonSql(
    cfg,
    "SELECT code, status, duplicate_count FROM pcp_requests WHERE name_norm = $1 AND status IN ('received', 'checking') ORDER BY created_at ASC LIMIT 1",
    [nameNorm]
  );
  if (dup.rows && dup.rows.length) {
    const row = dup.rows[0];
    const upd = await neonSql(
      cfg,
      'UPDATE pcp_requests SET duplicate_count = duplicate_count + 1, updated_at = now() WHERE code = $1 RETURNING duplicate_count',
      [row.code]
    );
    const count = Number((upd.rows && upd.rows[0] && upd.rows[0].duplicate_count) || (Number(row.duplicate_count) + 1));
    return send(res, 200, {
      ok: true,
      code: row.code,
      status: row.status,
      status_label: STATUS_LABELS[row.status] || row.status,
      duplicate: true,
      duplicate_count: count
    });
  }

  for (let attempt = 0; attempt < 3; attempt++) {
    const code = makeCode();
    try {
      const ins = await neonSql(
        cfg,
        'INSERT INTO pcp_requests (code, name, name_norm, url, anon_key, notify_agreed, status, ip_hash) ' +
        "VALUES ($1, $2, $3, $4, $5, $6, 'received', $7) " +
        'RETURNING (extract(epoch from created_at) * 1000)::bigint AS created_ms',
        [code, name, nameNorm, url, anonKey, notifyAgreed, ipHash]
      );
      const created = ins.rows && ins.rows[0] ? ins.rows[0].created_ms : null;
      return send(res, 201, {
        ok: true,
        code: code,
        status: 'received',
        status_label: STATUS_LABELS.received,
        duplicate: false,
        duplicate_count: 1,
        received_at: toIso(created)
      });
    } catch (e) {
      const text = String((e && e.detail) || '') + ' ' + String((e && e.message) || '');
      if (attempt < 2 && /duplicate key|unique constraint/i.test(text)) continue;
      throw e;
    }
  }
  return send(res, 500, { ok: false, error: 'server_error', message: '접수하지 못했어요. 잠시 후 다시 시도해 주세요.' });
}

async function handleGet(req, res) {
  let code = '';
  try {
    const url = new URL(req.url, 'https://localhost');
    code = String(url.searchParams.get('code') || '').trim().toUpperCase();
  } catch (e) {
    code = '';
  }
  if (!CODE_RE.test(code)) {
    return send(res, 400, { ok: false, error: 'invalid_code', message: '접수번호는 PCP-로 시작하는 8자리 코드예요.' });
  }

  const cfg = getDbConfig();
  if (!cfg) {
    console.error('[api/request] DATABASE_URL is not set');
    return send(res, 503, { ok: false, error: 'not_configured' });
  }

  await ensureSchema(cfg);
  const r = await neonSql(
    cfg,
    'SELECT code, status, duplicate_count, ' +
      '(extract(epoch from created_at) * 1000)::bigint AS created_ms, ' +
      '(extract(epoch from updated_at) * 1000)::bigint AS updated_ms ' +
      'FROM pcp_requests WHERE code = $1',
    [code]
  );
  if (!r.rows || !r.rows.length) {
    return send(res, 404, { ok: false, error: 'not_found', message: '해당 접수번호를 찾을 수 없어요.' });
  }
  const row = r.rows[0];
  return send(res, 200, {
    ok: true,
    code: row.code,
    status: row.status,
    status_label: STATUS_LABELS[row.status] || row.status,
    duplicate_count: Number(row.duplicate_count) || 1,
    received_at: toIso(row.created_ms),
    updated_at: toIso(row.updated_ms)
  });
}

module.exports = async function handler(req, res) {
  applyCors(req, res);
  try {
    if (req.method === 'OPTIONS') {
      res.statusCode = 204;
      res.end();
      return;
    }
    if (req.method === 'POST') return await handlePost(req, res);
    if (req.method === 'GET' || req.method === 'HEAD') return await handleGet(req, res);
    res.setHeader('Allow', 'GET, POST, OPTIONS');
    return send(res, 405, { ok: false, error: 'method_not_allowed' });
  } catch (e) {
    const code = (e && e.code) || 'error';
    console.error('[api/request] failed:', code, e && e.message ? String(e.message).slice(0, 80) : '');
    if (code === 'db_unreachable') {
      return send(res, 504, { ok: false, error: 'db_timeout', message: '저장소 응답이 늦어졌어요. 잠시 후 다시 시도해 주세요.' });
    }
    return send(res, 500, { ok: false, error: 'server_error', message: '처리하지 못했어요. 잠시 후 다시 시도해 주세요.' });
  }
};
