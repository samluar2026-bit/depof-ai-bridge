// Runs a test_web render URL in a real cloud browser and returns the page's own
// result JSON plus a screenshot. Browserless is used when BROWSERLESS_TOKEN is set;
// otherwise Microlink (free tier, small daily quota; MICROLINK_API_KEY raises it).

export interface CloudRun { ok: true; engine: string; result: unknown; screenshot: { data: string; mimeType: string } | null }
export interface CloudFail { ok: false; engine: string; error: string }

const env = (name: string): string | undefined => {
  try { return (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.[name] || undefined; } catch { return undefined; }
};

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

async function withTimeout<T>(ms: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try { return await run(ctrl.signal); } finally { clearTimeout(timer); }
}

async function browserless(url: string, token: string, waitMs: number): Promise<CloudRun | CloudFail> {
  const code = `export default async ({ page, context }) => {
    await page.setViewport({ width: 1280, height: 800 });
    await page.goto(context.url, { waitUntil: 'load', timeout: 20000 });
    await page.waitForSelector('html[data-depof-done]', { timeout: context.wait });
    const result = await page.evaluate(() => window.__DEPOF_RESULT || null);
    const shot = await page.screenshot({ type: 'jpeg', quality: 70, encoding: 'base64' });
    return { data: { result, shot }, type: 'application/json' };
  }`;
  try {
    const res = await withTimeout(waitMs + 30000, signal => fetch(`https://production-sfo.browserless.io/function?token=${encodeURIComponent(token)}`, {
      method: 'POST', signal, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, context: { url, wait: waitMs + 20000 } }),
    }));
    if (!res.ok) return { ok: false, engine: 'browserless', error: `Browserless respondió ${res.status}: ${(await res.text()).slice(0, 200)}` };
    const body = await res.json() as { result?: unknown; shot?: string };
    return { ok: true, engine: 'browserless', result: body.result ?? null, screenshot: body.shot ? { data: body.shot, mimeType: 'image/jpeg' } : null };
  } catch (error) {
    return { ok: false, engine: 'browserless', error: error instanceof Error ? error.message : String(error) };
  }
}

async function microlink(url: string, waitMs: number): Promise<CloudRun | CloudFail> {
  const key = env('MICROLINK_API_KEY');
  const params = new URLSearchParams({
    url, screenshot: 'true', meta: 'false', force: 'true', prerender: 'true',
    waitForSelector: 'html[data-depof-done]', 'screenshot.type': 'jpeg',
    'viewport.width': '1280', 'viewport.height': '800', 'viewport.deviceScaleFactor': '1',
    'data.result.selector': '#__depof_result', 'data.result.attr': 'text',
  });
  const base = key ? 'https://pro.microlink.io' : 'https://api.microlink.io';
  try {
    const res = await withTimeout(waitMs + 35000, signal => fetch(`${base}/?${params}`, { signal, headers: key ? { 'x-api-key': key } : {} }));
    const body = await res.json().catch(() => null) as { status?: string; message?: string; data?: { result?: string | null; screenshot?: { url?: string } } } | null;
    if (!res.ok || !body || body.status !== 'success') {
      const msg = res.status === 429 ? 'Se acabó la cuota gratis del navegador en la nube por hoy.' : body?.message ?? `respondió ${res.status}`;
      return { ok: false, engine: 'microlink', error: msg };
    }
    let result: unknown = null;
    try { result = body.data?.result ? JSON.parse(body.data.result) : null; } catch { result = null; }
    let screenshot: CloudRun['screenshot'] = null;
    const shotUrl = body.data?.screenshot?.url;
    if (shotUrl) {
      const img = await withTimeout(15000, signal => fetch(shotUrl, { signal })).catch(() => null);
      if (img?.ok) screenshot = { data: toBase64(await img.arrayBuffer()), mimeType: img.headers.get('content-type')?.split(';')[0] || 'image/jpeg' };
    }
    return { ok: true, engine: 'microlink', result, screenshot };
  } catch (error) {
    return { ok: false, engine: 'microlink', error: error instanceof Error ? error.message : String(error) };
  }
}

export async function runInCloudBrowser(url: string, waitMs: number): Promise<CloudRun | CloudFail> {
  const token = env('BROWSERLESS_TOKEN');
  if (token) {
    const run = await browserless(url, token, waitMs);
    if (run.ok) return run;
  }
  return microlink(url, waitMs);
}
