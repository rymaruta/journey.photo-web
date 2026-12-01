"use client";

import React, { useCallback, useState } from "react";
import { UserCircleIcon } from "@heroicons/react/24/outline";
import { publicImageUrl } from "@/lib/utils/seo";
import { FACE_INITIAL_SIZE_RATIO, faceInitial } from "@/lib/utils/faceInitial";

const CLOUDFRONT_URL = process.env.NEXT_PUBLIC_CLOUDFRONT_URL ?? "";

type Props = {
    userId: string;
    /** 外枠のサイズ・形状クラス（例: "w-10 h-10"）。rounded-full は内蔵 */
    className?: string;
    /** フォールバックアイコンのサイズクラス（例: "w-6 h-6"） */
    iconClassName?: string;
    /** CloudFront のキャッシュを避けたいときに付与するクエリ値 */
    cacheBust?: string | number;
    /**
     * 表示名と @ユーザー名（**サーバーの欄のまま**。画面の言い換え「ユーザー」などは渡さない）。
     * 顔写真が無いときに頭文字にする（`faceInitial`）。**退会した人には渡さない**（人型のまま）
     */
    name?: string | null;
    username?: string | null;
};

/**
 * CloudFront 上のプロフィール画像を表示する共通アバター。
 *
 * 2026-12-01 判断（owner「推奨でお願い」・案の頁の案A、アプリの `FaceImage` と同じ）: 画像が未設定、読込失敗のときは
 * **名前の頭文字**（見出しの明朝で白、地は今のまま）。名前を知らない人と退会した人は人型アイコン。
 * - 頭文字を出すのは、画像を出せないと決まったときだけ。**読み込み中は何も置かない**（地の色だけ）——
 *   写真のある人に頭文字を一瞬出してから写真に替えると、ちらつくため
 * - 字の大きさは丸の幅の 42%（`cqw`）。文字の大きさの設定で丸からはみ出さない
 * - 真鍮は使わない（未読の点、ストーリーの輪の合図と紛れる）。読み上げからは外す（今の人型と同じ飾り）
 */
export default function UserAvatar({ userId, className = "w-10 h-10", iconClassName = "w-6 h-6", cacheBust, name, username }: Props) {
    const [error, setError] = useState(false);
    // userId が空なら組み立てない。**空を弾かないと `/profiles/` を取りに行く**
    // ——退会した人のコメント（CommentSection が userId="" で呼ぶ）1件につき
    // 403 が1本飛び、アイコンに落ちるまでちらつく。テストでは
    // NEXT_PUBLIC_CLOUDFRONT_URL が未設定なので url が空になり、見えない。
    /**
     * 🔴 **React より先に失敗が終わっていた画像を、`onError` は拾えない。**
     *
     * このアバターは**静的HTMLに焼かれる**（実ビルドで **31ページ**——
     * 写真ページ30枚とプロフィール）。`<img>` はパースの時点で要求され、
     * **アバターを設定していない人**なら CloudFront が数十msで断る
     * ——React が付くのは早くても数百ms後（実測では Fast 3G + CPU 4倍で
     * 5.7秒）なので、`error` は**誰も聞いていないうちに終わっている**。
     * 結果、人型アイコンに落ちず**ブラウザの破損表示が残り続ける**
     * （`alt=""` でも Chromium は描く）。
     *
     * 同じ形は `Thumb` と写真ページ本体で一度直してある（`fa640312`）のに、
     * **アバターだけ置いてきていた**——台帳がいちばん多く記録している
     * 「入口が2つあるのに片方だけ」。
     *
     * **控えは捨てない**（`Thumb` は `dropCachedPhoto` を呼ぶ）。
     * `profiles/<uid>` は Service Worker が**そもそも控えない**側
     * （固定キーで中身が差し替わるため）なので、捨てるものが無い。
     */
    const attach = useCallback((img: HTMLImageElement | null) => {
        if (!img) return;
        if (img.complete && img.naturalWidth === 0) setError(true);
    }, []);

    const url = CLOUDFRONT_URL && userId
        ? publicImageUrl(`${CLOUDFRONT_URL}/profiles/${encodeURIComponent(userId)}${cacheBust !== undefined ? `?v=${cacheBust}` : ""}`)
        : "";

    const initial = faceInitial(name, username);
    // 頭文字を出すときは、地の丸の内側に 1px の縁（白 12%・アプリの `FaceInitialMark` と同じ）
    const showsInitial = !!initial && !(url && !error);

    return (
        <div
            className={`${className} rounded-full overflow-hidden bg-white/10 flex items-center justify-center flex-shrink-0${showsInitial ? ` ${FACE_INITIAL_RIM}` : ""}`}
            // 頭文字の大きさを丸の幅から決める（`cqw`）。外枠の大きさはクラスで決まっているので、中身で変わらない
            style={initial ? { containerType: "size" } : undefined}
        >
            {url && !error ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                    ref={attach}
                    src={url}
                    alt=""
                    className="w-full h-full object-cover"
                    onError={() => setError(true)}
                />
            ) : initial ? (
                <FaceInitialMark initial={initial} />
            ) : (
                <UserCircleIcon className={`${iconClassName} text-white/40`} />
            )}
        </div>
    );
}

/** 頭文字の地の丸の内側の縁（白 12%・1px。アプリの `FaceInitialMark.rimOpacity` と同じ） */
export const FACE_INITIAL_RIM = "ring-1 ring-inset ring-white/12";

/**
 * 頭文字の字（顔の丸の中に置く）。**外枠に `containerType: "size"` を付けて使う**（字の大きさを丸の幅から決める `cqw`）。
 * 顔の部品と、プロフィールの編集の顔（`app/user/profile/page.tsx`）で同じものを使う。
 * 字は `::before` で描く（ページの字としては持たない。読み上げ、ページ内検索、画面の試験の字探しに
 * 1字の頭文字が紛れない。今の人型と同じ飾り）
 */
export function FaceInitialMark({ initial }: { initial: string }) {
    return (
        <span
            aria-hidden="true"
            data-face-initial={initial}
            className="font-serif font-bold text-white leading-none select-none whitespace-nowrap before:content-[attr(data-face-initial)]"
            style={{ fontSize: `${FACE_INITIAL_SIZE_RATIO * 100}cqw` }}
        />
    );
}
