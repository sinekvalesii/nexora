// WebRTC STUN/TURN listesi. TURN, doğrudan bağlantının kurulamadığı mobil ve kurumsal ağlarda aramayı aktarır.
// Aktarıcı yalnızca DTLS-SRTP ile şifreli paket görür. Sağlayıcı anahtarı istemciye hiç gönderilmez.
export interface IceServer { urls: string | string[]; username?: string; credential?: string }
export interface TurnConfig { fixed?: IceServer[]; meteredUrl?: string; cloudflare?: { keyId: string; token: string } }
export const STUN: IceServer[] = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }];

export function iceProvider(cfg: TurnConfig, f: typeof fetch = fetch) {
  let cache: { list: IceServer[]; until: number } | null = null, pending: Promise<IceServer[]> | null = null;
  const load = async (): Promise<IceServer[]> => {
    const opt = { signal: AbortSignal.timeout(5000), redirect: 'error' as const };
    if (cfg.meteredUrl) {
      const r = await f(cfg.meteredUrl, opt); if (!r.ok) throw new Error(`metered ${r.status}`);
      const l = await r.json() as IceServer[]; if (!Array.isArray(l) || !l.length) throw new Error('metered boş');
      return l.map(({ urls, username, credential }) => ({ urls, username, credential }));
    }
    const { keyId, token } = cfg.cloudflare!;
    const r = await f(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(keyId)}/credentials/generate-ice-servers`, { ...opt, method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: '{"ttl":86400}' });
    if (!r.ok) throw new Error(`cloudflare ${r.status}`);
    const l = (await r.json() as any).iceServers; return Array.isArray(l) ? l : [l];
  };
  return {
    relay: !!(cfg.fixed?.some((s) => /^turns?:/.test([s.urls].flat()[0])) || cfg.meteredUrl || cfg.cloudflare),
    async get(onError?: (m: string) => void): Promise<IceServer[]> {
      if (cfg.fixed) return cfg.fixed;
      if (!cfg.meteredUrl && !cfg.cloudflare) return STUN;
      if (cache && cache.until > Date.now()) return cache.list;
      pending ??= load().then((l) => { cache = { list: l, until: Date.now() + 6 * 3600_000 }; return l; })
        .catch((e) => { onError?.(String(e?.message ?? e).replace(/apiKey=[^&\s]+/g, 'apiKey=***')); cache = { list: STUN, until: Date.now() + 60_000 }; return STUN; })
        .finally(() => { pending = null; });
      return pending;
    },
  };
}
