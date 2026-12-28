"use client";

/**
 * 意見を送る（札 #546・2026-11-11 owner 承認「フォームまかせる」「形式は自由記述」）。
 *
 * **書いて送るだけ**: 開く → 書く → 送る。自由に書く欄1つが主で、👍／👎・種類の選択は置かない。
 * 「写真を添える」「返事が欲しい」は任意で、欄の下に1枚の札の2行として置く（2026-12-26 の板 Static 16）。
 * 返事が欲しいは**ログインしている人だけ**（宛先の無い人に返事を約束しない）。
 *
 * PC は左に題と説明、右に欄（同 14）。**ログインしていなくても開ける**ので `SettingsShell`（ログインの門）は使わない。
 *
 * 圏外で送れなかったときは、書いたものを欄に残して「つながったらもう一度送ってください」と言う（同じ id で送り直す＝二重にならない）。
 * 書きかけは端末に残す（`FEEDBACK_DRAFT_KEY`。読めなくても画面は動く）。
 */

import React, { useEffect, useId, useRef, useState } from "react";
import { ChatBubbleLeftIcon, CheckIcon, PhotoIcon } from "@heroicons/react/24/outline";
import { useAuth } from "../auth/context";
import { useLocale } from "../i18n/context";
import { ROUTES } from "../../lib/routes";
import { userFetch, userPublicFetch } from "../../lib/utils/api";
import { toUploadSafeFile } from "../../lib/utils/image";
import {
    FEEDBACK_PHOTO_MAX_BYTES, FEEDBACK_TEXT_MAX,
    feedbackBody, feedbackDraftKey, screenFrom, sendFeedback, type FeedbackScreen,
} from "../../lib/feedback";
import ToggleSwitch from "../components/ToggleSwitch";
import { BackLink, FORM_AREA, FORM_HELP, FORM_LABEL, SubmitButton } from "../components/formParts";
import SendError from "../components/SendError";
import { EmptyState } from "../components/StateViews";
import { SPOT_FRAME, SPOT_H1 } from "../components/spotListShape";
import { offlineMessage } from "../../lib/utils/networkCopy";

const newId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/x/g, () => Math.floor(Math.random() * 16).toString(16)));

export default function FeedbackPage() {
    const { isAuthenticated, userId, loading } = useAuth();
    const { locale } = useLocale();
    const en = locale === "en";
    const textId = useId();

    const [text, setText] = useState("");
    const [wantsReply, setWantsReply] = useState(false);
    const [photo, setPhoto] = useState<File | null>(null);
    const [preview, setPreview] = useState<string | null>(null);
    const [photoError, setPhotoError] = useState<string | null>(null);
    const [preparing, setPreparing] = useState(false);
    const [sending, setSending] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [done, setDone] = useState(false);
    // 送ると「送る」が消えるので、送れた知らせへ居場所を移す（キーボードと読み上げ）
    const doneRef = useRef<HTMLDivElement>(null);
    useEffect(() => { if (done) doneRef.current?.focus({ preventScroll: true }); }, [done]);
    const [screen, setScreen] = useState<FeedbackScreen>("web");
    // 押し直し・送り直しでも同じ id（サーバーで1件のまま）。送れたら新しくする
    const idRef = useRef<string>("");
    const fileRef = useRef<HTMLInputElement | null>(null);

    useEffect(() => {
        // `?from=` は事前描画では読めないので、描いたあとに読む（URL の問いを読むフックの Suspense を避ける）
        setScreen(screenFrom(new URLSearchParams(window.location.search).get("from")));
    }, []);

    // 書きかけは人ごとの鍵（`feedbackDraftKey`）。ログインの確かめが済んでから、その人の分だけ戻す。
    // **欄にもう文字があれば上書きしない**（確かめの最中に書き始めた文字を消さない・2026-11-11 確かめ役の指摘）
    const draftKey = feedbackDraftKey(isAuthenticated ? userId : null);
    useEffect(() => {
        if (loading) return;
        try {
            const saved = window.localStorage.getItem(draftKey);
            if (saved) setText((current) => (current.trim() ? current : saved.slice(0, FEEDBACK_TEXT_MAX)));
        } catch { /* 端末に残せない環境でも書ける */ }
    }, [draftKey, loading]);

    const keepDraft = (value: string) => {
        try {
            if (value.trim()) window.localStorage.setItem(draftKey, value);
            else window.localStorage.removeItem(draftKey);
        } catch { /* 残せなくても書ける */ }
    };

    // 添えた写真を小さく見せる（違う写真を送る間違いに気づける）
    useEffect(() => {
        if (!photo) return;
        const url = URL.createObjectURL(photo);
        setPreview(url);
        return () => URL.revokeObjectURL(url);
    }, [photo]);

    const pickPhoto = async (file: File | undefined) => {
        if (!file) return;
        setPreparing(true);
        setPhotoError(null);
        try {
            // 位置・撮影情報を落とした1枚だけを送る（投稿と同じ関所）
            const safe = await toUploadSafeFile(file);
            if (safe.size > FEEDBACK_PHOTO_MAX_BYTES) {
                setPhotoError(en ? "The photo is too large (max 10MB).\nChoose another photo." : "写真が大きすぎます（最大10MB）。\n別の写真を選んでください。");
                return;
            }
            setPhoto(safe);
        } catch {
            setPhotoError(en ? "Couldn't use this photo.\nChoose another photo." : "この写真は添えられませんでした。\n別の写真を選んでください。");
        } finally {
            setPreparing(false);
            if (fileRef.current) fileRef.current.value = "";
        }
    };

    const submit = async () => {
        const body = text.trim();
        if (!body || sending || preparing) return;
        setSending(true);
        setError(null);
        if (!idRef.current) idRef.current = newId();
        try {
            const result = await sendFeedback(
                feedbackBody({ id: idRef.current, text: body, screen, wantsReply, signedIn: isAuthenticated, photo }),
                photo,
                { post: isAuthenticated ? userFetch : userPublicFetch, signedIn: isAuthenticated },
            );
            if (result.ok) {
                idRef.current = "";
                keepDraft("");
                setText("");
                setPhoto(null);
                setDone(true);
                return;
            }
            if (!result.offline && result.textDelivered) {
                // 本文はもう届いている。次に送るものは新しい1件（同じ id で直した本文を送ると捨てられる）
                idRef.current = "";
                keepDraft("");
                setText("");
                setPhoto(null);
            }
            setError(result.offline
                ? offlineMessage("written", en)
                    ?? (en ? "Couldn't send. What you wrote is still here. Check your connection and try again."
                        : "送れませんでした。書いた文は残してあります。\n通信を確かめて、もう一度送ってください。")
                : result.message);
        } catch {
            // ログインの確かめが届かなかった（`userFetch` が投げる）など。書いたものは残す
            setError(offlineMessage("written", en)
                ?? (en ? "Couldn't send. What you wrote is still here." : "送れませんでした。書いた文は残してあります。\nしばらくしてから、もう一度送ってください。"));
        } finally {
            setSending(false);
        }
    };

    const photoRules = en ? "1 photo, up to 10MB. Location data is removed" : "1枚、10MB まで。位置情報は取り除きます";
    const reason = sending ? null
        : !text.trim() ? (en ? "Write something to send it" : "何か書くと送れます")
        : preparing ? (en ? "You can send once the photo is ready" : "写真の準備が終わると送れます") : null;
    const rowIcon = "h-5 w-5 shrink-0 text-accent";

    return (
        <main className={SPOT_FRAME} data-testid="feedback-page">
            {/* 設定から来たら設定へ戻す（iOS の「< 設定」と同じ）。ほかはホームへ */}
            <BackLink href={screen === "web-settings" ? ROUTES.SETTINGS : ROUTES.HOME}>
                {screen === "web-settings" ? (en ? "Back to Settings" : "設定に戻る") : (en ? "Back to Home" : "ホームに戻る")}
            </BackLink>
            <div className="pt-2 lg:pt-0 lg:grid lg:grid-cols-[minmax(0,320px)_minmax(0,1fr)] xl:grid-cols-[400px_minmax(0,1fr)] lg:items-start lg:gap-12 xl:gap-16">
                <div>
                    <h1 className={`${SPOT_H1} max-lg:text-3xl`}>{en ? "Send feedback" : "意見を送る"}</h1>
                    {!done && (
                        <>
                            <p className="m-0 mt-2 lg:mt-3 text-sm lg:text-base text-text-2 text-pretty [word-break:auto-phrase]">
                                {en ? "Just write and send. It goes straight to the team." : "書いて送るだけで、運営に届きます。"}
                                {!loading && !isAuthenticated && (en
                                    ? " No login needed. If you log in, you can ask for a reply."
                                    : "ログインは要りません。ログインすると、返事が欲しいかどうかを選べます。")}
                            </p>
                            {/* スマホは写真の行の下に同じことを書くので出さない */}
                            <div className="hidden lg:flex items-start gap-3 mt-8 py-4 border-t border-line" data-testid="feedback-photo-note">
                                <PhotoIcon aria-hidden="true" className={`${rowIcon} mt-px`} />
                                <div>
                                    <p className="m-0 text-base font-semibold text-white">{en ? "When you attach a photo" : "写真を添えるとき"}</p>
                                    <p className="m-0 mt-1 text-sm text-text-2">
                                        {en ? "Location and camera data are removed before sending." : "位置情報と撮影情報は、送る前に取り除きます。"}<br />
                                        {en ? "1 photo, up to 10MB." : "1枚、10MB までです。"}
                                    </p>
                                </div>
                            </div>
                        </>
                    )}
                </div>

                {done ? (
                    <div role="status" data-testid="feedback-done" tabIndex={-1} ref={doneRef} className="outline-hidden lg:rounded-2xl lg:bg-surface lg:ring-1 lg:ring-inset lg:ring-line">
                        <EmptyState icon={CheckIcon} headingLevel={2} lineAction
                                    title={en ? "Received" : "届きました"} message={en ? "Thank you!" : "ありがとうございます。"}
                                    action={{ label: en ? "Send another" : "もう1つ送る", onClick: () => setDone(false) }} />
                    </div>
                ) : (
                    <form className="mt-6 lg:mt-0 lg:rounded-2xl lg:bg-surface lg:ring-1 lg:ring-inset lg:ring-line lg:p-8" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
                        <label className={FORM_LABEL} htmlFor={textId}>{en ? "Your feedback" : "ご意見"}</label>
                        <textarea
                            id={textId}
                            // 開いたらすぐ書ける（押す回数を増やさない）
                            autoFocus
                            rows={6}
                            maxLength={FEEDBACK_TEXT_MAX}
                            value={text}
                            onChange={(e) => { setText(e.target.value); keepDraft(e.target.value); }}
                            disabled={sending}
                            aria-describedby={`${textId}-help`}
                            placeholder={en ? "Anything you noticed, got stuck on, or would like to see"
                                : "使ってみて思ったこと、困ったこと、欲しい機能など、自由に書いてください"}
                            className={FORM_AREA}
                            data-testid="feedback-text"
                        />
                        <p id={`${textId}-help`} className={FORM_HELP}>
                            {en ? `Up to ${FEEDBACK_TEXT_MAX.toLocaleString("en-US")} characters. Your draft stays on this device.`
                                : `${FEEDBACK_TEXT_MAX.toLocaleString("en-US")}字まで。書きかけは、この端末に残ります。`}
                        </p>

                        {/* 任意の2つ。PC は札の中なので、線だけの行にする */}
                        <div className="mt-5 lg:mt-3 divide-y divide-line max-lg:rounded-2xl max-lg:bg-surface max-lg:ring-1 max-lg:ring-inset max-lg:ring-line max-lg:px-4 lg:border-t lg:border-line">
                            {photo ? (
                                <div className="flex items-center gap-3 min-h-[72px] py-2">
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    {preview && <img src={preview} alt={en ? "Attached photo" : "添えた写真"} width={56} height={56} className="h-14 w-14 shrink-0 rounded-lg object-cover bg-surface-2" />}
                                    <span className="flex-1 min-w-0 text-base text-white">{en ? "1 photo attached" : "写真を1枚添えました"}</span>
                                    <button type="button" onClick={() => setPhoto(null)} disabled={sending}
                                            className="inline-flex items-center justify-end min-h-[44px] min-w-[44px] rounded text-sm font-semibold text-accent hover:text-accent-strong transition-colors disabled:opacity-40 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent">
                                        {en ? "Remove" : "外す"}
                                    </button>
                                </div>
                            ) : (
                                <button type="button" onClick={() => fileRef.current?.click()} disabled={sending || preparing} aria-busy={preparing || undefined} data-testid="feedback-photo"
                                        className="flex w-full items-center gap-3 min-h-[56px] py-2 rounded text-left focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent">
                                    <PhotoIcon aria-hidden="true" className={`h-5 w-5 shrink-0 ${preparing ? "text-text-3" : "text-accent"}`} />
                                    <span className="flex-1 min-w-0">
                                        <span className={`block text-base ${preparing ? "text-text-2" : "text-white"}`}>
                                            {preparing ? (en ? "Preparing photo" : "写真を準備しています") : (en ? "Attach a photo" : "写真を添える")}
                                        </span>
                                        <span className="block mt-0.5 text-xs text-text-3">{photoRules}</span>
                                    </span>
                                    {!preparing && <span className="shrink-0 text-sm text-text-3">{en ? "Optional" : "任意"}</span>}
                                </button>
                            )}
                            {isAuthenticated && (
                                <div className="flex items-center gap-3 min-h-[56px] py-2">
                                    <ChatBubbleLeftIcon aria-hidden="true" className={rowIcon} />
                                    <span className="flex-1 min-w-0">
                                        <span className="block text-base text-white">{en ? "I'd like a reply" : "返事が欲しい"}</span>
                                        <span id={`${textId}-reply`} className="block mt-0.5 text-xs text-text-3">{en ? "We'll reply in app notifications or similar" : "アプリのお知らせなどで返します"}</span>
                                    </span>
                                    <span className="shrink-0 text-sm text-text-3">{en ? "Optional" : "任意"}</span>
                                    <ToggleSwitch label={en ? "I'd like a reply" : "返事が欲しい"} describedBy={`${textId}-reply`} on={wantsReply} disabled={sending}
                                            onToggle={() => setWantsReply((v) => !v)} testId="feedback-reply" />
                                </div>
                            )}
                        </div>
                        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" hidden
                               onChange={(e) => void pickPhoto(e.target.files?.[0])} />
                        {photoError && <SendError message={photoError} testId="feedback-photo-error" className="mt-3" />}
                        {error && <SendError message={error} testId="feedback-error" className="mt-5" />}

                        <SubmitButton busy={sending} reason={reason} testId="feedback-send" className={error ? "mt-3" : "mt-6"}>{en ? "Send" : "送信する"}</SubmitButton>
                    </form>
                )}
            </div>
        </main>
    );
}
