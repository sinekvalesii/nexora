// Sunucu API istemcisi. Oturum HttpOnly çerezde; durum değiştiren isteklerde CSRF başlığı gönderilir.
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public data?: any) { super(message); }
}

export interface Transport {
  base: string;                                   // '' = aynı origin
  fetch: typeof fetch;
  openSocket: (url: string) => WebSocket;
}

export const browserTransport = (): Transport => ({
  base: '',
  fetch: (input, init) => fetch(input, { ...init, credentials: 'same-origin' }),
  openSocket: (url) => new WebSocket(url),
});

export class Api {
  csrf = '';
  constructor(public t: Transport) {}

  async req<T = any>(method: string, path: string, body?: unknown, opts: { raw?: BodyInit; contentType?: string; binary?: boolean } = {}): Promise<T> {
    const headers: Record<string, string> = {};
    if (this.csrf) headers['x-csrf-token'] = this.csrf;
    let payload: BodyInit | undefined;
    if (opts.raw !== undefined) { payload = opts.raw; headers['content-type'] = opts.contentType ?? 'application/octet-stream'; }
    else if (body !== undefined) { payload = JSON.stringify(body); headers['content-type'] = 'application/json'; }
    let res: Response;
    try { res = await this.t.fetch(this.t.base + path, { method, headers, body: payload }); }
    catch { throw new ApiError(0, 'network', 'Sunucuya ulaşılamıyor'); }
    if (res.status === 204) return undefined as T;
    if (opts.binary && res.ok) return (await res.arrayBuffer()) as T;
    let data: any = null;
    try { data = await res.json(); } catch { /* boş */ }
    if (!res.ok) throw new ApiError(res.status, data?.error ?? 'error', data?.message ?? `Hata (${res.status})`, data);
    if (data?.csrf) this.csrf = data.csrf;
    return data as T;
  }
  get = <T = any>(p: string) => this.req<T>('GET', p);
  post = <T = any>(p: string, b?: unknown) => this.req<T>('POST', p, b ?? {});
  put = <T = any>(p: string, b?: unknown) => this.req<T>('PUT', p, b ?? {});
  patch = <T = any>(p: string, b?: unknown) => this.req<T>('PATCH', p, b ?? {});
  del = <T = any>(p: string, b?: unknown) => this.req<T>('DELETE', p, b);

  wsUrl(): string {
    if (this.t.base) return this.t.base.replace(/^http/, 'ws') + '/v1/ws';
    return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/v1/ws`;
  }
}
