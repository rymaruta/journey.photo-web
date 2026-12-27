"use client";

import React, { useState } from "react";
import { LockClosedIcon } from "@heroicons/react/24/outline";
import { BTN_LINE } from "../../components/buttonStyles";
import { useToast } from "../../../lib/hooks/useToast";
import { sessionErrorMessage } from "../../../lib/utils/api";
import { SPOT_AUTO_OFF } from "../../../lib/utils/spotAutoLink";

/**
 * **自動の結びの知らせと「外す」**（撮った本人にだけ・2026-10-31 判断・journey.photo-ios#425）。
 *
 * 板（https://claude.ai/artifact/NHrF23fezgz9sAE6qvS6xW の PhotoWeb の 4）のとおり:
 *   眉「あなたにだけ表示」（真鍮・黒地の札の上）→「撮影スポット『◯◯』に結びました」→ 説明 →「違う場所なので外す」
 * 外したあとは「自動の結びつけを外しています」と「元に戻す」（`spotAuto: null` で行から印を消す）。
 *
 * 書くのは `PUT /photos/{id}` の `spotAuto`（`api-user/src/photoUpdate.ts`）。静的な頁は作り直しで
 * 変わるので、ここでは押した結果だけを先に見せ、反映まで数分かかると伝える。
 * 距離は出さない（写真の位置を細かく言わない・他の画面と同じ）
 */
export default function SpotAutoNotice({ photoId, spotName, off, onChange, locale }: {
    photoId: string;
    spotName: string;
    /** いま外してあるか */
    off: boolean;
    /** 保存できたら呼ぶ（親が撮影スポットの札を出し入れする） */
    onChange: (off: boolean) => void;
    locale: string;
}) {
    const isJa = locale !== "en";
    const { showToast } = useToast();
    const [saving, setSaving] = useState(false);

    const save = async (nextOff: boolean) => {
        setSaving(true);
        try {
            const { userFetch, readApiError } = await import("../../../lib/utils/api");
            const res = await userFetch(`/photos/${encodeURIComponent(photoId)}`, {
                method: "PUT",
                body: JSON.stringify({ spotAuto: nextOff ? SPOT_AUTO_OFF : null }),
            });
            if (!res.ok) {
                showToast(await readApiError(res, isJa ? "保存できませんでした" : "Could not save"), "error");
                return;
            }
            onChange(nextOff);
            showToast(nextOff ? (isJa ? "外しました" : "Removed") : (isJa ? "元に戻しました" : "Restored"), "success",
                undefined, undefined, undefined, isJa ? "反映まで少し時間がかかります。" : "It may take a little while to update.");
        } catch (e) {
            showToast(sessionErrorMessage(e)
                ?? (isJa ? "通信に失敗しました。時間をおいてもう一度お試しください" : "Network error. Please try again."), "error");
        } finally {
            setSaving(false);
        }
    };

    return (
        <section className="rounded-2xl bg-surface ring-1 ring-inset ring-line p-4"
                 aria-labelledby="photo-spot-auto" data-testid="spot-auto-notice">
            <p className="m-0 eyebrow flex items-center gap-1.5 text-accent">
                <LockClosedIcon aria-hidden="true" style={{ width: 14, height: 14 }} />
                {isJa ? "あなたにだけ表示" : "Only you can see this"}
            </p>
            <h2 id="photo-spot-auto" className="m-0 mt-2 text-base font-semibold text-white text-balance [word-break:auto-phrase]">
                {off
                    ? (isJa ? `観光スポット「${spotName}」のページから外しています` : `Removed from the “${spotName}” spot page`)
                    : (isJa ? `観光スポット「${spotName}」のページに並んでいます` : `Shown on the “${spotName}” spot page`)}
            </h2>
            <p className="m-0 mt-1 text-sm text-text-2">
                {off
                    ? (isJa ? "観光スポットのページには並びません。同じ場所なら元に戻せます。" : "It won’t appear on the spot page. Restore it if this is the same place.")
                    : (isJa ? "撮影地の名前と写真の位置から、自動で選びました。違う場所なら外してください。"
                        : "Linked automatically by place name and location. Remove it if this is a different place.")}
            </p>
            <button type="button" onClick={() => save(!off)} disabled={saving}
                    className={`mt-3 inline-flex items-center justify-center ${BTN_LINE} hover:bg-white/5 disabled:opacity-60 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent`}
                    style={{ touchAction: "manipulation" }}>
                {off ? (isJa ? "元に戻す" : "Restore") : (isJa ? "違う場所なので外す" : "Different place, remove")}
            </button>
        </section>
    );
}
