import React from "react";
import Link from "next/link";
import { publicImageUrl } from "../../../lib/utils/seo";

/** アルバムの中身の見せ方（iOS の `AlbumPhotosContent`）。招待の頁（`/j`）と自分のアルバムで同じ */

export type AlbumPhoto = { id: string; src: string; thumbSrc?: string };

/**
 * スマホの上の組み絵（左に大きい1枚、右に2枚）。飾りなので読み上げない。写真は下の格子で見る。
 * iOS は下を黒へぼかして題を重ねるが、写真の上に字を載せないので、題はこの下に置く。
 * 画像は格子と同じ URL（新しい取得を増やさない）
 */
export function AlbumMosaic({ photos }: { photos: readonly AlbumPhoto[] }) {
    if (photos.length === 0) return null;
    const tile = (p: AlbumPhoto) => (
        <div key={p.id} className="min-h-0 min-w-0 flex-1 bg-surface-4">
            <img src={publicImageUrl(p.thumbSrc || p.src)} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
        </div>
    );
    return (
        <div aria-hidden="true" data-testid="album-mosaic" className="-mx-4 flex h-[300px] gap-0.5 overflow-hidden sm:-mx-6">
            {tile(photos[0])}
            {photos.length > 1 && <div className="flex w-[33%] flex-none flex-col gap-0.5">{photos.slice(1, 3).map(tile)}</div>}
        </div>
    );
}

/** 4列の格子。`href` を渡すと写真の頁へ開く */
export function AlbumGrid({ photos, en, wideCols = "lg:grid-cols-4", href }: {
    photos: readonly AlbumPhoto[]; en: boolean; wideCols?: string; href?: (id: string) => string;
}) {
    return (
        <ul className={`m-0 list-none grid grid-cols-4 gap-0.5 overflow-hidden rounded-field p-0 lg:gap-1 ${wideCols}`}>
            {photos.map((p, i) => {
                const img = <img src={publicImageUrl(p.thumbSrc || p.src)} alt={en ? `Album photo ${i + 1}` : `アルバムの写真 ${i + 1}枚目`} loading="lazy" decoding="async" className="h-full w-full object-cover" />;
                return (
                    <li key={p.id} className="aspect-square overflow-hidden bg-surface-4">
                        {href
                            ? <Link href={href(p.id)} prefetch={false} className="block h-full w-full focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent" style={{ touchAction: "manipulation" }}>{img}</Link>
                            : img}
                    </li>
                );
            })}
        </ul>
    );
}

/** 人数（英語は1人なら単数） */
export const membersText = (n: number, en: boolean) => (en ? `${n} ${n === 1 ? "member" : "members"}` : `${n}人`);
