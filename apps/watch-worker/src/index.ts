import type {
  CreateShortLinkRequest,
  CreateShortLinkResponse,
  UpdateShortLinkRequest,
} from '@youcap/shared';
import {
  generateManageSecret,
  generateShortId,
  hashSecret,
  validatePublicHttpsUrl,
  verifyHlsManifestUrl,
  verifySecretHash,
} from './security';
import { renderLandingPage, renderPrivacyPage, renderWatchPage } from './watch-page';

interface VideoRow {
  short_id: string;
  manifest_url: string;
  thumbnail_url: string | null;
  title: string;
  duration_sec: number;
  width: number | null;
  height: number | null;
  manage_secret_hash: string;
  created_at: string;
}

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...CORS_HEADERS,
    },
  });
}

function html(body: string, status = 200, cacheControl = 'public, max-age=60'): Response {
  return new Response(body, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': cacheControl,
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

function extractBearerToken(request: Request): string | null {
  const auth = request.headers.get('Authorization');
  if (!auth?.startsWith('Bearer ')) return null;
  return auth.slice(7).trim() || null;
}

export default {
  async fetch(request: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    if (request.method === 'OPTIONS' && pathname.startsWith('/api/')) {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    try {
      if (request.method === 'GET' && pathname === '/') {
        return html(renderLandingPage(), 200, 'public, max-age=300');
      }

      if (request.method === 'GET' && pathname === '/privacy') {
        return html(renderPrivacyPage(), 200, 'public, max-age=3600');
      }

      if (request.method === 'GET' && pathname === '/health') {
        return json({ ok: true, service: 'youcap-watch' });
      }

      // POST /api/videos — register a short link pointing to the user's R2/S3 HLS manifest
      if (request.method === 'POST' && pathname === '/api/videos') {
        const contentLength = Number(request.headers.get('content-length') ?? '0');
        if (contentLength > 16_384) {
          return json({ error: 'Payload too large' }, 413);
        }

        const payload = (await request.json().catch(() => null)) as CreateShortLinkRequest | null;
        if (!payload || typeof payload.manifestUrl !== 'string' || typeof payload.title !== 'string') {
          return json({ error: 'manifestUrl and title are required' }, 400);
        }

        const manifestUrl = validatePublicHttpsUrl(payload.manifestUrl);
        if (!manifestUrl) {
          return json({ error: 'manifestUrl must be a valid public HTTPS URL' }, 400);
        }

        const isHls = await verifyHlsManifestUrl(manifestUrl);
        if (!isHls) {
          return json({ error: 'manifestUrl is not reachable or is not a valid #EXTM3U HLS playlist' }, 422);
        }

        let thumbnailUrl: string | null = null;
        if (payload.thumbnailUrl) {
          const parsedThumb = validatePublicHttpsUrl(payload.thumbnailUrl);
          if (!parsedThumb) {
            return json({ error: 'thumbnailUrl must be a valid public HTTPS URL' }, 400);
          }
          thumbnailUrl = parsedThumb.toString();
        }

        const shortId = generateShortId(8);
        const manageSecret = generateManageSecret();
        const manageSecretHash = await hashSecret(manageSecret);
        const cleanTitle = payload.title.trim().slice(0, 140) || 'Untitled Recording';
        const durationSec = Number.isFinite(payload.durationSec) ? Math.max(0, payload.durationSec) : 0;

        await env.DB.prepare(
          `INSERT INTO videos (short_id, manifest_url, thumbnail_url, title, duration_sec, width, height, manage_secret_hash)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
          .bind(
            shortId,
            manifestUrl.toString(),
            thumbnailUrl,
            cleanTitle,
            durationSec,
            payload.width ?? null,
            payload.height ?? null,
            manageSecretHash
          )
          .run();

        const shareUrl = `${url.origin}/v/${shortId}`;
        console.log(JSON.stringify({ event: 'video_registered', shortId, host: manifestUrl.host }));

        const responseBody: CreateShortLinkResponse = {
          shortId,
          shareUrl,
          manageSecret,
        };
        return json(responseBody, 201);
      }

      // API video routes: GET / PATCH / DELETE /api/videos/:id
      const apiMatch = /^\/api\/videos\/([A-Za-z0-9]{4,32})$/.exec(pathname);
      if (apiMatch) {
        const shortId = apiMatch[1]!;
        const row = await env.DB.prepare('SELECT * FROM videos WHERE short_id = ?')
          .bind(shortId)
          .first<VideoRow>();

        if (!row) {
          return json({ error: 'Not found' }, 404);
        }

        if (request.method === 'GET') {
          return json({
            shortId: row.short_id,
            title: row.title,
            manifestUrl: row.manifest_url,
            thumbnailUrl: row.thumbnail_url,
            durationSec: row.duration_sec,
            width: row.width,
            height: row.height,
            createdAt: row.created_at,
          });
        }

        const token = extractBearerToken(request);
        if (!token || !(await verifySecretHash(token, row.manage_secret_hash))) {
          return json({ error: 'Unauthorized' }, 401);
        }

        if (request.method === 'PATCH') {
          const patch = (await request.json().catch(() => null)) as UpdateShortLinkRequest | null;
          const nextTitle = patch?.title?.trim().slice(0, 140);
          if (!nextTitle) {
            return json({ error: 'title is required' }, 400);
          }
          await env.DB.prepare('UPDATE videos SET title = ? WHERE short_id = ?')
            .bind(nextTitle, shortId)
            .run();
          return json({ ok: true, shortId, title: nextTitle });
        }

        if (request.method === 'DELETE') {
          await env.DB.prepare('DELETE FROM videos WHERE short_id = ?').bind(shortId).run();
          console.log(JSON.stringify({ event: 'video_deleted', shortId }));
          return json({ ok: true, shortId });
        }
      }

      // Watch Page: GET /v/:id
      const watchMatch = /^\/v\/([A-Za-z0-9]{4,32})$/.exec(pathname);
      if (request.method === 'GET' && watchMatch) {
        const shortId = watchMatch[1]!;
        const row = await env.DB.prepare('SELECT * FROM videos WHERE short_id = ?')
          .bind(shortId)
          .first<VideoRow>();

        if (!row) {
          return html('<h1>404 — Recording not found</h1>', 404, 'no-store');
        }

        return html(
          renderWatchPage({
            shortId: row.short_id,
            title: row.title,
            manifestUrl: row.manifest_url,
            thumbnailUrl: row.thumbnail_url,
            durationSec: row.duration_sec,
            createdAt: row.created_at,
            canonicalUrl: `${url.origin}/v/${row.short_id}`,
          }),
          200,
          'public, max-age=60'
        );
      }

      return json({ error: 'Not found' }, 404);
    } catch (err) {
      console.error(
        JSON.stringify({
          event: 'unhandled_error',
          pathname,
          message: err instanceof Error ? err.message : String(err),
        })
      );
      return json({ error: 'Internal server error' }, 500);
    }
  },
} satisfies ExportedHandler<Env>;
