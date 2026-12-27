"use client";

/**
 * 撮影情報。写真の頁（`ExifCard`）と写真のモーダル（`ExifSpecs`）で、項目の組み立て（`buildExifSpecs`・
 * `exifSettingsCells`）を1つにする。どちらも項目ごとに名前と値を出す
 * （owner の指示「昔みたいに各項目ごとに書かれてる丁寧で綺麗な方が好き」。中黒でつないだ1行にしない）。
 * 機種のリンク（機材の一覧へ）は写真の頁だけ。
 */

import React from "react";
import Link from "next/link";
import { dedupeCameraName } from "../../lib/utils/cameraName";
import { formatStoredDateTime } from "../../lib/utils/photoDate";
import { displayWhiteBalance, exifSettingsCells } from "../../lib/utils/exifDisplay";
import { CARD } from "./rowStyles";

export type ExifSpec = { label: string; value: string; wide?: boolean; href?: string };

type ExifLike = {
    camera?: string;
    lens?: string;
    aperture?: string;
    exposure?: string;
    iso?: number | string;
    focalLength?: string;
    whiteBalance?: string;
    imageSize?: string;
    dateTimeOriginal?: string;
} | undefined;

/** 升の地が札の縁（内側の 1px）を隠すので、縁だけを上に重ねて描く */
const EDGE = "relative after:pointer-events-none after:absolute after:inset-0 after:rounded-2xl after:ring-1 after:ring-inset after:ring-line";
/** 撮影の4つの値の名前（`exifSettingsCells` と同じ字）。モーダルの並びの順 */
const SETTING_LABELS = {
    ja: ["絞り", "シャッター速度", "ISO感度", "焦点距離"],
    en: ["Aperture", "Shutter speed", "ISO", "Focal length"],
} as const;

/**
 * 表示する項目を組む。**空の値は入れない**（`0` は値として残す）。
 *
 * @param cameraHref 機種名に付ける行き先。**保存済みの値から作ること**
 *   ——端末で抽出した値から作ると、集約ページに自分が居ない／
 *   そもそもページが無い（`dynamicParams = false`）。理由は
 *   `PhotoPageClient` の呼び出し側に書いてある
 */
export function buildExifSpecs(exif: ExifLike, locale: string, cameraHref?: string): ExifSpec[] {
    if (!exif) return [];
    const specs: ExifSpec[] = [];
    const add = (label: string, value: string | number | undefined | null, wide = false, href?: string) => {
        if (value !== undefined && value !== null && `${value}`.trim() !== "") specs.push({ label, value: `${value}`, wide, href });
    };
    const en = locale === "en";
    // 保存済みの値には二重のメーカー名が混じる（実データに
    // "Hasselblad Hasselblad X2D II 100C" が実在）。表示だけ直す
    add(en ? "Camera" : "カメラ", dedupeCameraName(exif.camera), false, cameraHref);
    add(en ? "Lens" : "レンズ", exif.lens);
    // 撮影の4つの値は、写真の頁の升と同じ書き方にする（「1/125秒」「f/8」）
    const cells = exifSettingsCells(exif, en ? "en" : "ja");
    for (const label of SETTING_LABELS[en ? "en" : "ja"]) add(label, cells.find((c) => c.label === label)?.value);
    // **保存済みの値は英語のまま。表示のときだけ日本語にする**
    // （`/admin/edit` の入力欄に当てると、保存の差分の比較先が変わって
    //  「利用者が書き換えた」と読まれる——`dedupeCameraName` と同じ判断）
    add(en ? "White Balance" : "ホワイトバランス", displayWhiteBalance(exif.whiteBalance, en ? "en" : "ja"));
    add(en ? "Image Size" : "画像サイズ", exif.imageSize);
    // 撮影日時は**保存されている通り**に出す。`toLocaleString` を描画中に
    // 呼んでいた頃は、ビルド(UTC)と閲覧者のゾーンで文字列が食い違って
    // ハイドレーション不一致になり、しかも日付だけの値（"2024-10-12"）が
    // UTC 0時として読まれるためニューヨークからは前日と表示されていた
    const shotAt = formatStoredDateTime(exif.dateTimeOriginal, en ? "en" : "ja");
    if (shotAt) add(en ? "Date Taken" : "撮影日時", shotAt, true);
    return specs;
}

/**
 * 写真のモーダルの撮影情報（板 Home_modal_pc / sp）: 眉の見出しの下に、名前と値の2列。
 * 項目が1つも無ければ何も描かない
 */
export default function ExifSpecs({ exif, locale }: { exif: ExifLike; locale: string }) {
    const specs = buildExifSpecs(exif, locale);
    if (specs.length === 0) return null;
    return (
        <section data-testid="modal-exif">
            <h3 className="m-0 eyebrow eyebrow-line text-accent">{locale === "en" ? "Camera settings" : "撮影情報"}</h3>
            <dl className={`m-0 mt-3 grid grid-cols-2 gap-px ${CARD} !bg-line ${EDGE}`}>
                {specs.map((s, i) => {
                    // 端数の1つは横いっぱいに（右に空の升を作らない）
                    const wide = s.wide || (i === specs.length - 1 && i % 2 === 0) || (i % 2 === 0 && specs[i + 1]?.wide);
                    return (
                        <div key={s.label} className={`min-w-0 bg-surface px-4 py-2.5 lg:py-1.5 ${wide ? "col-span-2" : ""}`}>
                            <dt className="text-xs text-text-3">{s.label}</dt>
                            <dd className="m-0 mt-0.5 text-sm text-white break-words tabular-nums">{s.value}</dd>
                        </div>
                    );
                })}
            </dl>
        </section>
    );
}

/**
 * 写真の頁の撮影情報（板 Photo_detail の5・2026-12-26）。**初めから開いている**——以前は閉じた1行で、開いても
 * 4つの値がスマホでは切れていた。4つの値は2列2段、残りは名前と値の行。機種は機材の一覧への真鍮のリンク
 *
 * @param cameraHref 行き先は**保存済みの値から作ること**（理由は `PhotoPageClient` の呼び出し側）
 */
export function ExifCard({ exif, locale, cameraHref }: { exif: ExifLike; locale: "ja" | "en"; cameraHref?: string }) {
    const cells = exifSettingsCells(exif, locale);
    const rows = buildExifSpecs(exif, locale, cameraHref).filter((s) => !cells.some((c) => c.label === s.label));
    if (cells.length === 0 && rows.length === 0) return null;
    // 値が3つのときは最後の1つを横いっぱいに（右下に空の升を作らない）
    const lone = cells.length % 2 === 1;
    return (
        <section data-testid="photo-exif">
            <p className="m-0 eyebrow eyebrow-line text-accent">{locale === "en" ? "Camera settings" : "撮影情報"}</p>
            <div className={`mt-3 ${CARD} ${EDGE}`}>
                {cells.length > 0 && (
                    <dl className="m-0 grid grid-cols-2 gap-px bg-line" data-testid="photo-exif-cells">
                        {cells.map((c, i) => (
                            <div key={c.label} className={`min-w-0 bg-surface px-4 py-[14px] ${lone && i === cells.length - 1 ? "col-span-2" : ""}`}>
                                <dt className="text-xs text-text-3">{c.label}</dt>
                                <dd className="m-0 mt-0.5 text-xl font-semibold text-white tabular-nums break-words">{c.value}</dd>
                            </div>
                        ))}
                    </dl>
                )}
                {rows.length > 0 && (
                    <dl className={`m-0 px-4 divide-y divide-line ${cells.length > 0 ? "border-t border-line" : ""}`}>
                        {rows.map((s) => (
                            <div key={s.label} className="flex min-h-[48px] items-center gap-3">
                                <dt className="flex-shrink-0 text-sm text-text-2">{s.label}</dt>
                                <dd className="m-0 min-w-0 flex-1 py-2 text-right text-base text-white break-words text-balance tabular-nums">
                                    {s.href
                                        ? <Link href={s.href} prefetch={false} className="-my-2 flex min-h-[48px] items-center justify-end text-accent hover:text-accent-strong focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent rounded-sm">{s.value}</Link>
                                        : s.value}
                                </dd>
                            </div>
                        ))}
                    </dl>
                )}
            </div>
        </section>
    );
}
