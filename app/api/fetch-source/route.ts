/**
 * Source Fetcher API
 *
 * POST: Fetches a URL and returns its text content (HTML stripped to plain text).
 * Used by the SourcePanel to ground course generation in external content.
 * Handles: articles, docs, Wikipedia, GitHub READMEs, etc.
 */

import { NextRequest, NextResponse } from 'next/server';
import { apiError, apiSuccess } from '@/lib/server/api-response';
import { createLogger } from '@/lib/logger';

const log = createLogger('FetchSource');

const MAX_CONTENT_CHARS = 60_000;
const FETCH_TIMEOUT_MS = 10_000;

interface FetchSourceRequest {
  url: string;
}

interface FetchSourceResponse extends Record<string, unknown> {
  title: string;
  text: string;
  charCount: number;
  url: string;
}

/**
 * Strip HTML tags and normalize whitespace to extract plain text.
 */
function htmlToText(html: string): string {
  // Remove <script> and <style> blocks entirely
  let text = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ')
    // Convert block elements to newlines
    .replace(/<\/?(p|div|br|h[1-6]|li|tr|td|th|blockquote|pre|section|article|header|footer)[^>]*>/gi, '\n')
    // Strip all other tags
    .replace(/<[^>]+>/g, ' ')
    // Decode common HTML entities
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&[a-z]+;/gi, ' ')
    // Collapse whitespace
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return text;
}

/**
 * Extract title from HTML — tries og:title, then <title> tag.
 */
function extractTitle(html: string, url: string): string {
  const ogTitle = html.match(/<meta\s+(?:property="og:title"|name="og:title")\s+content="([^"]+)"/i)?.[1];
  if (ogTitle) return decodeHtmlEntities(ogTitle).slice(0, 120);
  const titleTag = html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1];
  if (titleTag) return decodeHtmlEntities(titleTag).trim().slice(0, 120);
  try {
    return new URL(url).hostname;
  } catch {
    return url.slice(0, 60);
  }
}

/**
 * Extract description from meta tags (og:description or name="description").
 */
function extractDescription(html: string): string {
  const og = html.match(/<meta\s+property="og:description"\s+content="([^"]+)"/i)?.[1];
  if (og) return decodeHtmlEntities(og).trim();
  const meta = html.match(/<meta\s+name="description"\s+content="([^"]+)"/i)?.[1];
  if (meta) return decodeHtmlEntities(meta).trim();
  return '';
}

function decodeHtmlEntities(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

/** Detect YouTube watch or shorts URLs */
function isYouTubeUrl(url: string): boolean {
  return /(?:youtube\.com\/(?:watch|shorts)|youtu\.be\/)/.test(url);
}

/** Extract 11-char video ID from YouTube URL */
function extractYouTubeId(url: string): string | null {
  return url.match(/(?:[?&]v=|youtu\.be\/|\/shorts\/)([a-zA-Z0-9_-]{11})/)?.[1] ?? null;
}

/**
 * Fetch a YouTube video's title + description via oEmbed + page meta.
 * Returns a structured text block the AI can reason over.
 */
async function fetchYouTubeSource(url: string): Promise<NextResponse> {
  const videoId = extractYouTubeId(url);

  // oEmbed gives us the official title without auth
  let title = url;
  let author = '';
  try {
    const oembedRes = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`,
      { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; OpenMAIC/1.0)' } },
    );
    if (oembedRes.ok) {
      const oembed = (await oembedRes.json()) as { title?: string; author_name?: string };
      if (oembed.title) title = oembed.title;
      if (oembed.author_name) author = oembed.author_name;
    }
  } catch { /* ignore */ }

  // Fetch the page for og:description (YouTube serves this in the initial HTML)
  let description = '';
  try {
    const pageRes = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; OpenMAIC/1.0)',
        Accept: 'text/html',
      },
    });
    if (pageRes.ok) {
      const html = await pageRes.text();
      description = extractDescription(html);
    }
  } catch { /* ignore */ }

  const lines = [
    `YouTube Video: ${title}`,
    author ? `Channel: ${author}` : '',
    videoId ? `Video ID: ${videoId}` : '',
    `URL: ${url}`,
    description ? `\nDescription:\n${description}` : '',
    '\n[Tip: For best results, paste the video transcript using the "Paste Text" source option alongside this URL source.]',
  ].filter(Boolean);

  const text = lines.join('\n');
  log.info(`[FetchSource] YouTube: "${title}" — ${text.length} chars`);

  return apiSuccess<FetchSourceResponse>({
    title: `▶ ${title}`,
    text,
    charCount: text.length,
    url,
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as FetchSourceRequest;
    const { url } = body;

    if (!url || typeof url !== 'string') {
      return apiError('MISSING_REQUIRED_FIELD', 400, 'url is required');
    }

    // Validate URL
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(url);
    } catch {
      return apiError('INVALID_URL', 400, 'Invalid URL format');
    }

    // Only allow http/https
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      return apiError('INVALID_URL', 400, 'Only http/https URLs are supported');
    }

    // YouTube: special handling via oEmbed + meta
    if (isYouTubeUrl(url)) {
      return await fetchYouTubeSource(url);
    }

    log.info(`[FetchSource] Fetching: ${url}`);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    let html: string;
    try {
      const response = await fetch(url, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; OpenMAIC/1.0; +https://github.com/THU-MAIC/OpenMAIC)',
          Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        return apiError('UPSTREAM_ERROR', 502, `Failed to fetch URL: HTTP ${response.status}`);
      }

      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('text/plain')) {
        html = await response.text();
        const text = html.slice(0, MAX_CONTENT_CHARS);
        return apiSuccess<FetchSourceResponse>({
          title: parsedUrl.hostname,
          text,
          charCount: text.length,
          url,
        });
      }

      html = await response.text();
    } catch (err) {
      clearTimeout(timeoutId);
      if (err instanceof Error && err.name === 'AbortError') {
        return apiError('UPSTREAM_ERROR', 504, 'URL fetch timed out after 10 seconds');
      }
      throw err;
    }

    const title = extractTitle(html, url);
    const description = extractDescription(html);
    const rawText = htmlToText(html);

    // Prepend the meta description when body text is thin (e.g. JS-heavy SPAs)
    const bodyText = rawText.length < 500 && description
      ? `${description}\n\n${rawText}`
      : rawText;

    const text = bodyText.slice(0, MAX_CONTENT_CHARS);

    log.info(`[FetchSource] Success: "${title}" — ${text.length} chars`);

    return apiSuccess<FetchSourceResponse>({
      title,
      text,
      charCount: text.length,
      url,
    });
  } catch (error) {
    log.error('[FetchSource] Error:', error);
    return apiError(
      'INTERNAL_ERROR',
      500,
      error instanceof Error ? error.message : 'Failed to fetch source',
    );
  }
}
