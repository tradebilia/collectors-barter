import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { enrichListingPageImages, listingPageImageFallbackLimits, listingPageImageReaderLimits } from './listingPageImageFallback';
import { extractReaderListingImages, safePublicHttpsUrl, safeReaderListingUrl } from './listingPageImageReader';

// Analogous public-page structure only. No live sale records or encoded CDN tokens.
const title = '1991 Example Baseball Rookie Card PSA 9';
const weekly = 'https://www.fanaticscollect.com/weekly/example-sale/example-baseball-card';
const buyNow = 'https://www.fanaticscollect.com/buy-now/example-offer/example-baseball-card';
const front = 'https://dilxwvfkfup17.cloudfront.net/synthetic/front%2Bimage.jpg?size=large&side=front';
const back = 'https://dilxwvfkfup17.cloudfront.net/synthetic/back%2Fimage.jpg?side=back&size=large';
const thumb = 'https://dilxwvfkfup17.cloudfront.net/synthetic/thumb.jpg';
const vaultFront = 'https://cdn-vault.fanaticscollect.com/synthetic/front-medium.jpg?width=705';
const vaultBack = 'https://cdn-vault.fanaticscollect.com/synthetic/back-medium.jpg?width=705';
const image = (alt: string, url: string) => `![${alt}](${url})`;
const document = (url = weekly, body = `${image(`Image 2: ${title} 1`, front)}\n\n${image(`Image 3: ${title} 2`, back)}\n\n${image('Image 4: thumbnail 1', thumb)}\n\n# ${title}\n\n## Details\nGrade PSA 9`) => `Title: ${title} on Fanatics Collect\n\nURL Source: ${url}\n\nMarkdown Content:\n${body}\n\n## Similar listings\n${image(`Image 9: ${title}`, 'https://cdn-vault.fanaticscollect.com/synthetic/recommendation.jpg')}\n\nImages:\n- ${image('Image 1: Fanatics Logo', 'https://cdn-vault.fanaticscollect.com/synthetic/logo.jpg')}`;
const readerResponse = (body = document()) => new Response(body, { headers: { 'content-type': 'text/plain; charset=utf-8' } });
const htmlResponse = (body = '<p>No metadata</p>') => new Response(body, { headers: { 'content-type': 'text/html' } });
const jpegResponse = () => new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 8, 1, 2, 3, 4]), { headers: { 'content-type': 'image/jpeg' } });
const unavailable = () => new Response('Blocked', { status: 403 });
const isReader = (input: unknown) => String(input).startsWith('https://r.jina.ai/');
const readerCalls = () => vi.mocked(fetch).mock.calls.filter(([url]) => isReader(url));
const recovery = (row: object) => (row as { imageRetrieval: Record<string, unknown> }).imageRetrieval;

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
beforeEach(() => {
  // Never DNS, proxy, network, provider/model or DB access: every fetch is owned here.
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Unexpected offline request')));
});

describe('source-bound reader gallery extraction', () => {
  it('prefers primary photos over thumbnails and ignores recommendations and appended summaries', () => {
    expect(extractReaderListingImages(document(), weekly)).toEqual([front, back]);
  });

  it('retains exact medium gallery URLs when Fanatics only labels its actual photos as thumbnails', () => {
    const body = [image('Image 1: thumbnail 1', vaultFront), image('Image 2: thumbnail 2', vaultBack), image('Image 3: thumbnail 1', vaultFront), image('Image 4: thumbnail 2', vaultBack), `# ${title}`, '## $12,345', 'Sales History on Fanatics Collect'].join('\n\n');
    expect(extractReaderListingImages(document(buyNow, body), buyNow)).toEqual([vaultFront, vaultBack]);
  });

  it.each([
    document().replace(`URL Source: ${weekly}`, 'URL Source: https://www.fanaticscollect.com/weekly/different/example-baseball-card'),
    document().replace('URL Source:', 'Unverified URL:'),
    document().replace('Markdown Content:', 'Body:'),
    `URL Source: ${weekly}\n${document()}`,
    document(weekly, `# ${title}\n## Similar listings\n${image(`Image 2: ${title}`, front)}`),
    document(weekly, `${image('Image 1: Fanatics Logo', front)}\n# ${title}`),
    document(weekly, `${image(`Image 2: ${title}`, 'https://untrusted.example/card.jpg')}\n# ${title}`),
    document(weekly, `${image('Image 2: unrelated card photo', front)}\n# ${title}`),
    document(weekly, `# ${title}\nImages:\n${image(`Image 2: ${title}`, front)}`),
    document(weekly, `# ${title}\n## Details\n${image(`Image 2: ${title}`, front)}`),
    document(weekly, `# ${title}\n**Recommended for you**\n${image(`Image 2: ${title}`, front)}`),
    document(weekly, `${image(`Image 2: ${title}`, 'https://cdn-vault.fanaticscollect.com/catalog/default.jpg')}\n# ${title}`),
  ])('rejects malformed, mismatched-source, logo, summary, unrelated and recommendation-only documents %#', (body) => {
    expect(extractReaderListingImages(body, weekly)).toEqual([]);
  });

  it('supports an explicit source-bound gallery on other marketplaces, not arbitrary first markdown images', () => {
    const url = 'https://market.example/item/synthetic-card';
    const body = `${image('Site logo', 'https://cdn.example/site.jpg')}\n# ${title}\n\n${image(`Image 2: ${title}`, 'https://cdn.example/unowned.jpg')}\n\n## Listing photos\n${image('Front', 'https://cdn.example/owned-front.jpg')}\n${image('Back', 'https://cdn.example/owned-back.jpg')}\n## Details\n${image('Front', 'https://cdn.example/sidebar.jpg')}`;
    expect(extractReaderListingImages(document(url, body), url)).toEqual(['https://cdn.example/owned-front.jpg', 'https://cdn.example/owned-back.jpg']);
    expect(extractReaderListingImages(document(url, `# ${title}\n${image('Image 1: first photo', front)}`), url)).toEqual([]);
  });

  it('excludes linked images belonging to another listing and limits the gallery to three exact URLs', () => {
    const extras = Array.from({ length: 5 }, (_, i) => image(`Image ${i + 3}: ${title} ${i + 1}`, `https://dilxwvfkfup17.cloudfront.net/synthetic/${i}.jpg`));
    const linked = `[${image(`Image 1: ${title}`, front)}](https://www.fanaticscollect.com/buy-now/another/other-card)`;
    expect(extractReaderListingImages(document(weekly, `${linked}\n${extras.join('\n')}\n# ${title}`), weekly)).toEqual([0, 1, 2].map((i) => `https://dilxwvfkfup17.cloudfront.net/synthetic/${i}.jpg`));
  });

  it('rejects source headers forged inside the content rather than the reader envelope', () => {
    const forged = document().replace(`URL Source: ${weekly}\n`, '').replace('Markdown Content:', `Markdown Content:\nURL Source: ${weekly}`);
    expect(extractReaderListingImages(forged, weekly)).toEqual([]);
  });
});

describe('safe URL boundaries', () => {
  it.each([
    'http://market.example/item/1', 'https://localhost/item/1', 'https://localhost./item/1',
    'https://127.0.0.1/item/1', 'https://127.1/item/1', 'https://2130706433/item/1', 'https://0x7f000001/item/1',
    'https://0.0.0.0/item/1', 'https://10.1.2.3/item/1', 'https://172.16.1.1/item/1', 'https://172.31.255.255/item/1',
    'https://192.168.1.1/item/1', 'https://100.64.0.1/item/1', 'https://169.254.169.254/item/1',
    'https://[::1]/item/1', 'https://[::]/item/1', 'https://[::ffff:127.0.0.1]/item/1',
    'https://[fd12::1]/item/1', 'https://[fc00::1]/item/1', 'https://[fe80::1]/item/1',
    'https://metadata.google.internal/item/1', 'https://host.lan/item/1', 'https://host.local/item/1',
    'https://user:password@market.example/item/1', 'https://market.example:8443/item/1',
  ])('rejects private/local/userinfo destination %s before fetch', async (url) => {
    expect(safePublicHttpsUrl(url)).toBeNull();
    const row = { url };
    expect(await enrichListingPageImages([row])).toEqual([row]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('allows normal public hostnames beginning fc/fd and HTTPS global addresses', () => {
    expect(safePublicHttpsUrl('https://fdb-market.example/item/1')).toBe('https://fdb-market.example/item/1');
    expect(safePublicHttpsUrl('https://[2606:4700:4700::1111]/image.jpg')).toBeTruthy();
  });

  it.each([
    `${weekly}?api_key=private`, `${weekly}?token=private`, `${weekly}?X-Amz-Signature=private`,
    `${weekly}?sessionId=private`, `${weekly}?Authorization=private`, `${weekly}#private`,
    `${weekly}?sig=private`, `${weekly}?Policy=private`, `${weekly}?code=private`, `${weekly}?key=private`,
    'https://market.example/item/token/private', 'https://market.example/item/eyJhbGciOiJIUzI1NiJ9.abcdefghij.abcdefghij',
    `${weekly}?redirect=${encodeURIComponent('https://user:PRIVATE_PASSWORD@example.com/private')}`,
    `${weekly}?redirect=${encodeURIComponent('https://example.com/item/1?token=PRIVATE_TOKEN')}`,
    `${weekly}?redirect=${encodeURIComponent(encodeURIComponent('https://user:PRIVATE_PASSWORD@example.com/private'))}`,
    `${weekly}?redirect=${Array.from({ length: 5 }).reduce<string>((value) => encodeURIComponent(value), 'https://user:PRIVATE_PASSWORD@example.com/private')}`,
    `${weekly}?next=${encodeURIComponent('token=PRIVATE_TOKEN')}`,
  ])('does not disclose sensitive source URLs to the reader %s', async (url) => {
    expect(safeReaderListingUrl(url)).toBeNull();
    vi.mocked(fetch).mockImplementation(async () => unavailable());
    const result = await enrichListingPageImages([{ url }]);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(readerCalls()).toHaveLength(0);
    expect(recovery(result[0]).reason).toContain('contains sensitive fields');
  });

  it('retains ordinary public listing parameters without rewriting gallery URLs', () => {
    const url = `${weekly}?grade=10&player=Ken%20Griffey&view=front`;
    expect(safeReaderListingUrl(url)).toBe(url);
    expect(extractReaderListingImages(document(url), url)).toEqual([front, back]);
  });
});

describe('bounded reader fallback end to end', () => {
  it.each(['http403', 'timeout', 'no_metadata'] as const)('recovers a validated primary gallery after direct %s without modifying any original evidence', async (failure) => {
    const original = Object.freeze({ id: 'synthetic', url: weekly, price: 1234, currency: 'USD', metadataMatchScore: 17, metadataMatchRank: 27, occurrence: 'distinct-original', raw: Object.freeze({ image: null, price: 1234 }), imageAvailability: 'unavailable', imageRetrieval: { method: 'historical_provider_failure' } });
    const snapshot = JSON.stringify(original);
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    vi.mocked(fetch).mockImplementation(async (input) => {
      if (isReader(input)) return readerResponse();
      if (String(input) === weekly) {
        if (failure === 'timeout') throw new DOMException('private diagnostics', 'TimeoutError');
        return failure === 'http403' ? unavailable() : htmlResponse();
      }
      if ([front, back].includes(String(input))) return jpegResponse();
      throw new Error('No substitute image allowed');
    });
    const [row] = await enrichListingPageImages([original]);
    expect(row).toMatchObject({ ...original, imageAvailability: 'available', imageUrl: front, imageUrls: [front, back], imageRetrieval: { method: 'listing_reader_fallback', listingUrl: weekly, imageUrl: front, imageUrls: [front, back] } });
    expect(recovery(row).directReason).toContain(failure === 'http403' ? 'HTTP 403' : failure === 'timeout' ? 'timed out' : 'no supported image metadata');
    expect(JSON.stringify(original)).toBe(snapshot);
    expect(row.raw).toBe(original.raw);
    for (const field of ['match', 'status', 'visualMatchStatus', 'valuationEligible', 'score']) expect(row).not.toHaveProperty(field);
    expect(timeout.mock.calls.map(([ms]) => ms)).toEqual([5000, 12000]);
    const [, request] = readerCalls()[0];
    expect(request).toMatchObject({ method: 'GET', headers: { Accept: 'text/plain', 'X-With-Images-Summary': 'true' }, credentials: 'omit', redirect: 'manual', referrerPolicy: 'no-referrer' });
    expect(Object.keys(request?.headers ?? {}).sort()).toEqual(['Accept', 'X-With-Images-Summary']);
    expect(fetch).toHaveBeenCalledTimes(4);
    const cdnCalls = vi.mocked(fetch).mock.calls.filter(([url]) => [front, back].includes(String(url)));
    expect(cdnCalls).toHaveLength(2);
    expect(cdnCalls.every(([, init]) => init?.method === 'GET' && init.signal === request?.signal)).toBe(true);
  });

  it('prefers a safely resolved final URL for a showme.cards redirect while retaining the original receipt', async () => {
    const short = 'https://showme.cards/synthetic-offer';
    const body = `${image('Image 1: thumbnail 1', vaultFront)}\n${image('Image 2: thumbnail 2', vaultBack)}\n# ${title}`;
    vi.mocked(fetch).mockImplementation(async (input) => {
      if (String(input) === short) return new Response(null, { status: 302, headers: { location: buyNow } });
      if (String(input) === buyNow) return unavailable();
      if (isReader(input)) return readerResponse(document(buyNow, body));
      return jpegResponse();
    });
    const [row] = await enrichListingPageImages([{ url: short }]);
    expect(readerCalls()[0][0]).toBe(`https://r.jina.ai/${buyNow}`);
    expect(row).toMatchObject({ imageUrl: vaultFront, imageUrls: [vaultFront, vaultBack], imageRetrieval: { listingUrl: short, resolvedListingUrl: buyNow, method: 'listing_reader_fallback' } });
  });

  it('does not send an unresolved known shortlink to the reader after direct failure', async () => {
    vi.mocked(fetch).mockImplementation(async () => unavailable());
    const [row] = await enrichListingPageImages([{ url: 'https://showme.cards/synthetic-offer' }]);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(readerCalls()).toHaveLength(0);
    expect(recovery(row).reason).toContain('shortlink final URL unresolved');
  });

  it.each(['https://127.0.0.1/private', 'https://[::ffff:127.0.0.1]/private', 'http://market.example/private', 'https://user:private@market.example/item/1'])('does not follow or send unsafe redirect %s to the reader', async (location) => {
    vi.mocked(fetch).mockImplementation(async () => new Response(null, { status: 302, headers: { location } }));
    const [row] = await enrichListingPageImages([{ url: weekly }]);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(row).not.toHaveProperty('imageUrl');
    expect(recovery(row).reason).toContain('unsafe');
  });

  it('rejects an unverified implicit final response URL and excessive redirects', async () => {
    vi.mocked(fetch).mockImplementation(async () => {
      const response = htmlResponse(`<meta property="og:image" content="${front}">`);
      Object.defineProperty(response, 'url', { value: 'https://127.0.0.1/private' });
      return response;
    });
    expect((await enrichListingPageImages([{ url: weekly }]))[0]).not.toHaveProperty('imageUrl');
    expect(fetch).toHaveBeenCalledTimes(1);
    vi.mocked(fetch).mockClear().mockImplementation(async () => new Response(null, { status: 302, headers: { location: weekly } }));
    expect((await enrichListingPageImages([{ url: weekly }]))[0]).not.toHaveProperty('imageUrl');
    expect(fetch).toHaveBeenCalledTimes(listingPageImageReaderLimits.maxRedirects + 1);
  });

  it('rejects an implicit reader transport redirect even when the text claims the expected source', async () => {
    vi.mocked(fetch).mockImplementation(async (input) => {
      if (!isReader(input)) return unavailable();
      const response = readerResponse();
      Object.defineProperty(response, 'url', { value: 'https://malicious.example/reader' });
      return response;
    });
    const [row] = await enrichListingPageImages([{ url: weekly }]);
    expect(row).not.toHaveProperty('imageUrl');
    expect(recovery(row).reason).toContain('unverified redirect');
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it.each(['429', '403', 'redirect', 'malformed', 'oversize', 'wrong_type', 'timeout', 'secret_error', 'mismatched_source'] as const)('fails closed for reader %s with a bounded non-sensitive receipt', async (failure) => {
    vi.mocked(fetch).mockImplementation(async (input) => {
      if (!isReader(input)) return unavailable();
      switch (failure) {
        case '429': case '403': return new Response('private server error', { status: Number(failure) });
        case 'redirect': return new Response(null, { status: 302, headers: { location: 'https://127.0.0.1/private' } });
        case 'malformed': return readerResponse('This is not reader listing output');
        case 'oversize': return readerResponse(' '.repeat(listingPageImageReaderLimits.maxBytes + 1));
        case 'wrong_type': return htmlResponse();
        case 'timeout': throw new DOMException('private secret diagnostics', 'TimeoutError');
        case 'secret_error': throw new Error('private secret diagnostics');
        case 'mismatched_source': return readerResponse(document(buyNow));
      }
    });
    const [row] = await enrichListingPageImages([{ url: weekly, metadataMatchScore: 100 }]);
    expect(row).not.toHaveProperty('imageUrl');
    expect(row).not.toHaveProperty('imageUrls');
    expect(row).not.toHaveProperty('match');
    expect(row.metadataMatchScore).toBe(100);
    expect(recovery(row)).toMatchObject({ method: 'unavailable', listingUrl: weekly });
    expect(String(recovery(row).reason).length).toBeLessThan(250);
    expect(JSON.stringify(row)).not.toContain('private secret');
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it.each(['http403', 'http429', 'html', 'fake_magic', 'unsupported_svg', 'oversize', 'timeout', 'private_redirect'] as const)('rejects reader gallery CDN %s instead of substituting catalog/recommended images', async (failure) => {
    vi.mocked(fetch).mockImplementation(async (input) => {
      if (String(input) === weekly) return unavailable();
      if (isReader(input)) return readerResponse();
      switch (failure) {
        case 'http403': return new Response('Forbidden', { status: 403 });
        case 'http429': return new Response('Throttled', { status: 429 });
        case 'html': return htmlResponse('<html>Error</html>');
        case 'fake_magic': return new Response('<html>Access denied</html>', { headers: { 'content-type': 'image/jpeg' } });
        case 'unsupported_svg': return new Response('<svg/>', { headers: { 'content-type': 'image/svg+xml' } });
        case 'oversize': return new Response(new Uint8Array([0xff, 0xd8, 0xff]), { headers: { 'content-type': 'image/jpeg', 'content-length': String(listingPageImageReaderLimits.maxImageBytes + 1) } });
        case 'timeout': throw new DOMException('private diagnostics', 'TimeoutError');
        case 'private_redirect': return new Response(null, { status: 302, headers: { location: 'https://169.254.169.254/private' } });
      }
    });
    const [row] = await enrichListingPageImages([{ url: weekly }]);
    expect(row).not.toHaveProperty('imageUrl');
    expect(recovery(row).reason).toContain('could not be validated');
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(vi.mocked(fetch).mock.calls.some(([url]) => /recommendation|169\.254/.test(String(url)))).toBe(false);
  });

  it('accepts supported PNG, GIF and WebP signatures and only retains images that validate', async () => {
    const urls = [0, 1, 2].map((i) => `https://dilxwvfkfup17.cloudfront.net/synthetic/${i}.image`);
    const png = new Uint8Array(24); png.set([137, 80, 78, 71, 13, 10, 26, 10]); png.set(new TextEncoder().encode('IHDR'), 12);
    const bytes = [png, new TextEncoder().encode('GIF89a1234'), new TextEncoder().encode('RIFF1234WEBPVP8L1234')];
    const types = ['image/png', 'image/gif', 'image/webp'];
    vi.mocked(fetch).mockImplementation(async (input) => {
      if (String(input) === weekly) return unavailable();
      if (isReader(input)) return readerResponse(document(weekly, `${urls.map((url) => image(title, url)).join('\n')}\n# ${title}`));
      const index = urls.indexOf(String(input));
      return new Response(bytes[index], { headers: { 'content-type': types[index] } });
    });
    expect((await enrichListingPageImages([{ url: weekly }]))[0]).toMatchObject({ imageUrls: urls });
  });

  it('preserves provider fast paths and direct-success method without any reader or CDN calls', async () => {
    vi.mocked(fetch).mockImplementation(async () => htmlResponse(`<meta property="og:image" content="${front}">`));
    const provider = { url: weekly, imageUrl: 'https://cdn.example/provider.jpg', imageUrls: ['https://cdn.example/second.jpg'], imageRetrieval: { method: 'provider_field' } };
    const result = await enrichListingPageImages([provider, { url: buyNow }]);
    expect(result[0]).toEqual(provider);
    expect(result[1]).toMatchObject({ imageUrl: front, imageRetrieval: { method: 'listing_page_fallback' } });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(readerCalls()).toHaveLength(0);
    expect(listingPageImageFallbackLimits).toEqual({ timeoutMs: 5000, maxBytes: 1_000_000, maxCandidates: 32, concurrency: 4 });
    expect(listingPageImageReaderLimits).toMatchObject({ maxAttempts: 8, timeoutMs: 12000, admissionDeadlineMs: 30000, maxImages: 3 });
  });

  it('caps each invocation at eight reader attempts within the original first 32 scope and four workers', async () => {
    let active = 0;
    let peak = 0;
    vi.mocked(fetch).mockImplementation(async (input) => {
      active++; peak = Math.max(peak, active);
      await new Promise<void>((resolve) => setTimeout(resolve, 1));
      active--;
      if (isReader(input)) return readerResponse(document(String(input).slice('https://r.jina.ai/'.length)));
      if (String(input).includes('cloudfront.net/')) return jpegResponse();
      return unavailable();
    });
    const rows = Array.from({ length: 45 }, (_, i) => ({ id: `original-${i}`, url: weekly.replace('example-sale', `example-${i}`), metadataMatchScore: i, price: 1000 + i }));
    const result = await enrichListingPageImages(rows);
    expect(readerCalls()).toHaveLength(8);
    expect(result.filter((row) => 'imageUrl' in row)).toHaveLength(8);
    expect(peak).toBe(4);
    expect(active).toBe(0);
    expect(vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes('/weekly/')).filter(([url]) => !isReader(url))).toHaveLength(32);
    expect(recovery(result[31]).reason).toContain('budget exhausted');
    result.slice(32).forEach((row, i) => expect(row).toEqual(rows[i + 32]));
    result.forEach((row, i) => { expect(row.metadataMatchScore).toBe(i); expect(row.price).toBe(1000 + i); });
    expect(rows.every((row) => !('imageUrl' in row))).toBe(true);
    await enrichListingPageImages([{ url: weekly }]);
    expect(readerCalls()).toHaveLength(9); // Budget belongs to this invocation, not process state.
  });

  it('does not admit new reader work after the aggregate admission deadline', async () => {
    let now = 100;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    vi.mocked(fetch).mockImplementation(async (input) => {
      if (isReader(input)) return readerResponse();
      now = 100 + listingPageImageReaderLimits.admissionDeadlineMs;
      return unavailable();
    });
    const [row] = await enrichListingPageImages([{ url: weekly }]);
    expect(readerCalls()).toHaveLength(0);
    expect(recovery(row).reason).toContain('deadline reached');
  });
});
