"use client";

import React from "react";
import Link from "next/link";
import { EyeIcon, EyeSlashIcon, HeartIcon, LockClosedIcon, PencilSquareIcon, StarIcon, TrashIcon, UsersIcon } from "@heroicons/react/24/outline";
import { StarIcon as StarSolidIcon } from "@heroicons/react/24/solid";
import type { Photo } from "@/lib/data/photos";
import { fallbackPhotoTitle, photoOwnTitle } from "@/lib/utils/photoTitle";
import { photoAltText } from "@/lib/utils/photoAlt";
import { usePlaceTable } from "@/lib/hooks/usePlaceTable";
import { readAudience } from "../../lib/utils/audience";
import { photoHref } from "../../lib/utils/photoKind";
import { ROUTES } from "../../lib/routes";
import Thumb from "../components/Thumb";
import { PhotoZoomSource } from "../components/PhotoZoom";
import MoreMenu, { type MoreMenuItem } from "../components/MoreMenu";

/**
 * 写真タイルの読み上げ用の名前。**純関数**（画面を建てずに固定できる）。
 *
 * 🔴 **`alt` 任せにしない。** タイルの中身は `Thumb` だけなので、
 * サムネの読み込みが落ちると `<img>` ごと絵の受け皿に差し替わり、
 * **リンクの名前が消える**（実測で30本とも）。題を持たない写真でも同じ
 * （`alt=""` は「装飾画像」の意味）。
 *
 * **いいねの数も名前に入れる。** 写真の下の数はリンクの中の字で、`aria-label` が中身を
 * 上書きするので、ここに入れないと読み上げから消える。
 */
export function photoCardLabel(title: string, likeCount: number, locale: string): string {
    const en = locale === "en";
    const base = title ? (en ? `Open ${title}` : `${title} を開く`) : (en ? "Open photo" : "写真を開く");
    if (!(likeCount > 0)) return base;
    return en ? `${base} (${likeCount} likes)` : `${base}（いいね ${likeCount}）`;
}

/** 自分の写真の「…」から行う事 */
export type OwnPhotoActions = {
    onTogglePin: (id: string, pin: boolean) => void;
    onTogglePublish: (id: string, published: boolean) => void;
    /** 押しても消えない。確かめる窓（`DeleteConfirmModal`）を必ず挟む */
    onDelete: (photo: Photo) => void;
};

/**
 * 人の頁の写真1枚（板 People_profile / Mypage_own・2026-12-26）。正方形の写真の**上には何も載せない**。
 * - 人の頁: 下に枚数（複数枚のとき）、PC はいいねの数も
 * - 自分の頁（`own` を渡したとき）: 下に今の状態を1つと「…」。状態が重なるときは、だれに見えるかを先にする。
 *   全部の状態は「…」を開いた所に並べる
 * - 「人気」の札（`bare`）: 写真だけ。いいねの数は出さず、読み上げの名前にも入れない（2026-12-31 owner）。`lead` は大きい1枚目
 */
export function PhotoCard({ photo, locale, own, pinned = false, priority = false, bare }: {
    photo: Photo; locale: string; own?: OwnPhotoActions; pinned?: boolean; priority?: boolean; bare?: "lead" | "cell";
}) {
    usePlaceTable();
    const loc = locale === "en" ? "en" : "ja";
    const en = loc === "en";
    // alt と名前は写真の頁と同じ `photoAltText`（題（撮影地）→ 撮影地 → 「写真」）。何も無いときの決まり文句
    // （「写真」）だけは名前に入れず「写真を開く」に任せる
    const altText = photoAltText(photo, loc);
    const title = altText === fallbackPhotoTitle(undefined, loc) ? "" : altText;
    const isHidden = photo.published === false;
    // 公開範囲を絞った写真（持ち主の一覧にだけ来る）。印が無いと「なぜサイトに載らないのか」が分からない
    const audience = readAudience((photo as { audience?: unknown }).audience);
    const audienceLabel = audience === "followers" ? (en ? "Followers only" : "フォロワーのみ")
        : audience === "closeFriends" ? (en ? "Close friends" : "親しい友達") : null;
    const likeCount = !bare && typeof photo.likes === "number" && photo.likes > 0 ? photo.likes : 0;
    // 壊れた要素は数えない（「3枚」と出して開くと2枚、を作らない）
    const extraCount = Array.isArray(photo.extraImages)
        ? photo.extraImages.filter((i) => typeof i?.src === "string" && !!i.src).length : 0;
    const countLabel = extraCount > 0 ? (en ? `${extraCount + 1} photos` : `${extraCount + 1}枚`) : null;

    const icon = "h-3.5 w-3.5 flex-shrink-0";
    const states: { key: string; label: string; short?: string; icon?: React.ReactNode; className?: string }[] = [
        ...(isHidden ? [{ key: "hidden", label: en ? "Private" : "非公開", icon: <LockClosedIcon aria-hidden="true" className={icon} /> }] : []),
        ...(audienceLabel ? [{
            key: "audience", label: audienceLabel, short: audience === "followers" ? (en ? "Followers" : "フォロワー") : undefined,
            icon: <UsersIcon aria-hidden="true" className={icon} />,
        }] : []),
        ...(pinned ? [{ key: "pinned", label: en ? "Pinned" : "固定中", icon: <StarSolidIcon aria-hidden="true" className={icon} />, className: "font-semibold text-accent" }] : []),
        ...(countLabel ? [{ key: "count", label: countLabel }] : []),
    ];
    const first = states[0];
    const name = photoOwnTitle(photo, loc) || (en ? "Photo" : "写真");

    const likes = likeCount > 0 && (
        <span className="hidden items-center gap-1 lg:inline-flex"><HeartIcon aria-hidden="true" className={icon} />{likeCount}</span>
    );
    const image = (
        <span className={`relative block aspect-square overflow-hidden rounded-md bg-surface-4 ${isHidden ? "opacity-40" : ""}`}
              style={photo.dominantColor ? { backgroundColor: photo.dominantColor } : undefined}>
            {/* 押すと、この場所から写真が広がって開く */}
            <PhotoZoomSource photoId={photo.id}>
                <Thumb photo={photo} alt={altText} sizes={bare === "lead" ? "(max-width: 1023px) 66vw, 492px" : "(max-width: 1023px) 33vw, 244px"} cellAspect={1} priority={priority} />
            </PhotoZoomSource>
        </span>
    );
    const link = (children: React.ReactNode) => (
        <Link href={photoHref(photo)} prefetch={false}
              aria-label={`${photoCardLabel(title, likeCount, locale)}${[countLabel, isHidden ? (en ? "Private" : "非公開") : null, audienceLabel].filter(Boolean).map((t) => (en ? ` (${t})` : `（${t}）`)).join("")}`}
              className="block rounded-md no-underline focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
              style={{ touchAction: "manipulation", WebkitTapHighlightColor: "transparent" }}>
            {children}
        </Link>
    );

    if (bare) return link(image);
    if (!own) {
        return link(
            <>
                {image}
                {(countLabel || likes) && (
                    <span className={`mt-1 items-center gap-3 text-xs text-text-2 tabular-nums ${countLabel ? "flex" : "hidden lg:flex"}`}>
                        {countLabel && <span>{countLabel}</span>}
                        {likes}
                    </span>
                )}
            </>,
        );
    }

    const items: MoreMenuItem[] = [
        pinned
            ? { key: "pin", icon: StarSolidIcon, label: en ? "Unpin" : "固定をやめる", onSelect: () => own.onTogglePin(photo.id, false) }
            : { key: "pin", icon: StarIcon, label: en ? "Pin to top" : "先頭に固定する", note: en ? "Up to 3 photos, shown first to everyone" : "3枚まで。だれが見ても先頭に並びます", onSelect: () => own.onTogglePin(photo.id, true) },
        // `publish` の意味で渡す（いま非公開なら公開する）
        isHidden
            ? { key: "publish", icon: EyeIcon, label: en ? "Make public" : "公開する", onSelect: () => own.onTogglePublish(photo.id, true) }
            : { key: "publish", icon: EyeSlashIcon, label: en ? "Make private" : "非公開にする", onSelect: () => own.onTogglePublish(photo.id, false) },
        { key: "edit", icon: PencilSquareIcon, label: en ? "Edit" : "編集する", href: ROUTES.EDIT(photo.id) },
        { key: "delete", icon: TrashIcon, label: en ? "Delete" : "削除する", danger: true, onSelect: () => own.onDelete(photo) },
    ];
    return (
        <>
            {link(image)}
            <div className="flex items-center justify-between pl-1">
                <span className="flex min-w-0 flex-1 items-center text-xs text-text-2 tabular-nums" data-testid="own-photo-state" data-pinned={pinned ? "" : undefined}>
                    {first ? (
                        <span className={`inline-flex min-w-0 items-center gap-1 whitespace-nowrap max-lg:-mr-3 ${first.className ?? ""}`}>
                            {first.icon}
                            {/* スマホの3列には「フォロワーのみ」が入らない。縮めない字は「…」の中に出す */}
                            {first.short
                                ? <><span className="lg:hidden">{first.short}</span><span className="hidden lg:inline">{first.label}</span></>
                                : <span>{first.label}</span>}
                        </span>
                    ) : <span className="min-w-0 truncate">{photoOwnTitle(photo, loc)}</span>}
                </span>
                <span className="flex-shrink-0 text-xs text-text-2 tabular-nums">{likes}</span>
                <MoreMenu
                    label={en ? `Actions for “${name}” (pin, visibility, edit, delete)` : `「${name}」の操作（固定、公開、編集、削除）`}
                    buttonSize={44} locale={loc} items={items} className="flex-shrink-0"
                    header={
                        <>
                            <p className="m-0 text-base font-semibold text-white wrap-anywhere">{name}</p>
                            {states.length > 0 && (
                                <p className="m-0 mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-text-2 tabular-nums">
                                    {states.map((st) => <span key={st.key} className={`inline-flex items-center gap-1 ${st.className ?? ""}`}>{st.icon}{st.label}</span>)}
                                </p>
                            )}
                        </>
                    }
                />
            </div>
        </>
    );
}
