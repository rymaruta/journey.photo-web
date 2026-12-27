import { useEffect, useState } from "react";
import type { SpotBody } from "../data/spotBody";
import { spotBodyUrl } from "../utils/spotUpload";

export type SpotCover = NonNullable<SpotBody["cover"]>;

/** 1度取ったものは頁を離れるまで持つ（同じピンを押し直すたびに取りに行かない）。失敗は控えない */
const cache = new Map<string, SpotCover | null>();

/**
 * 観光スポットの代表写真を**その1件だけ**取りに行く（`/app/data/spots/<slug>.json`）。地図の HTML に全部の写真と出典を
 * 載せると、7,500件ぶん重くなるため。届くまでと届かないときは `null`（写真の無い形）
 */
export function useSpotCover(slug: string): SpotCover | null {
    const [got, setGot] = useState<{ slug: string; cover: SpotCover | null } | null>(null);
    useEffect(() => {
        if (cache.has(slug)) return;
        let alive = true;
        fetch(spotBodyUrl(slug))
            .then((r) => (r.ok ? r.json() : null))
            .then((body: SpotBody | null) => {
                if (!body || body.slug !== slug) return;
                const c = body.cover;
                const cover = c && c.src && c.width > 0 && c.height > 0 ? c : null;
                cache.set(slug, cover);
                if (alive) setGot({ slug, cover });
            })
            .catch(() => { /* 写真の無い形のまま */ });
        return () => { alive = false; };
    }, [slug]);
    return got?.slug === slug ? got.cover : cache.get(slug) ?? null;
}
