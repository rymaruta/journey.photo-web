"use client";

/**
 * **名前の横**の設定（デザインの板 `BadgePicker.dc.html`。iOS で先に入れたものを Web に足す・2026-10-11）。
 *
 * - 飾るメダル（`displayBadge`）を1つ選ぶ。押し直すと外れる
 * - Pro の印の形（`proMarkStyle`）: 絞り羽根・PRO の札・外す。**Pro の人にだけ出す**（印は Pro の間しか出ない）
 * - 公式の印（`verifiedMarkOff`）を付ける／外す。**公式の人にだけ出す**（外しても資格は残る。付け直せる）
 * - 初期メンバーの印（`earlyMarkOn`・2026-10-28）を付ける／外す。**初期ユーザー章を持つ人にだけ出す**。
 *   決めていない人（既定）は、名前の横に他の印が何も出ていないときだけ付く（`earlyMarkShown`）
 *
 * 上に「プロフィールでの見え方」の下見、その下は 飾るメダル → 持っている人だけの印の段（板 Badges_nameside_sp・2026-12-26）。
 * 開く人のいちばんの目的はメダルなので先に置く。「保存する」は**変わった項目だけ**送る
 * （`nameSideChanges`・口は `PUT /user/profile`）。
 *
 * 2026-10-11 判断: 「PRO 限定」の段（鍵の付いた Pro のメダルと「Pro で集める」）は置かない。
 * **Web では何も売らない**（`lib/data/badges.ts` の注記）ので、押しても行き先が無い。
 * Pro の印の形の選択肢に「外す」を足したのは iOS と同じ（サーバーの `"none"`）。
 */
import React, { useMemo, useRef, useState } from "react";
import { userFetch, readApiError, sessionErrorMessage } from "../../../lib/utils/api";
import { badgeImage, badgeLabel, ownedBadges } from "../../../lib/data/badges";
import {
    earlyMarkShown, hasEarlyMemberQualification, nameSideChanges, readNameSide,
    type NameSide, type NameSideMarkStyle, type NameSideProfile,
} from "../../../lib/data/badgeShelf";
import EarlyMemberMark from "../../components/EarlyMemberMark";
import { SubmitButton } from "../../components/formParts";
import { MedalName } from "../../components/MedalShelf";
import { ProMark } from "../../components/ProfileNameMarks";
import { CARD } from "../../components/rowStyles";
import SendError from "../../components/SendError";
import SheetFrame from "../../components/SheetFrame";
import VerifiedBadge from "../../components/VerifiedBadge";
import NamePreview from "./NamePreview";

type Locale = "ja" | "en";

// `.eyebrow` は英字を大文字にするので、「Pro」のままにする
const EYEBROW = "m-0 eyebrow eyebrow-line normal-case! text-accent";

/** 1つ選ぶ段（Pro の印の形、公式の印、初期メンバーの印）。眉が上、選択肢は下に横いっぱい */
function Choice<T extends string>({ legend, mark, name, options, value, onChange, note, noteId, testId }: {
    legend: string;
    mark?: React.ReactNode;
    name: string;
    options: readonly { value: T; label: React.ReactNode }[];
    /** null は、まだ決めていない（どれも選ばれていない） */
    value: T | null;
    onChange: (value: T) => void;
    note?: string | null;
    noteId?: string;
    testId: string;
}) {
    return (
        <fieldset className="m-0 mt-4 p-0 border-0 min-w-0" data-testid={testId} aria-describedby={note ? noteId : undefined}>
            <legend className="sr-only">{legend}</legend>
            <p aria-hidden="true" className={`${EYEBROW} flex items-center gap-1.5`}>{mark}{legend}</p>
            <div className="mt-2 flex w-full p-[3px] rounded-full bg-surface-2 ring-1 ring-inset ring-line">
                {options.map((o) => (
                    <label key={o.value} style={{ touchAction: "manipulation" }}
                           className={`flex-1 min-w-0 inline-flex items-center justify-center gap-1.5 min-h-[44px] px-2 rounded-full text-sm font-semibold cursor-pointer transition has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent ${value === o.value ? "bg-[#2c2c2e] text-accent" : "text-text-2 hover:text-white"}`}>
                        <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} className="sr-only" />
                        {o.label}
                    </label>
                ))}
            </div>
            {note && <p id={noteId} data-testid={noteId} className="m-0 mt-1.5 text-xs text-text-3 [word-break:auto-phrase]">{note}</p>}
        </fieldset>
    );
}

export default function NameSideSheet({ profile, locale, onClose, onSaved, restoreRef, showToast }: {
    profile: NameSideProfile;
    locale: Locale;
    onClose: () => void;
    /** 保存できた。サーバーが返した姿（読めなければ送った分を重ねた姿） */
    onSaved: (next: NameSideProfile) => void;
    restoreRef: React.RefObject<HTMLButtonElement | null>;
    showToast: (msg: string, kind: "success" | "error") => void;
}) {
    const en = locale === "en";
    const closeRef = useRef<HTMLButtonElement | null>(null);
    const [draft, setDraft] = useState<NameSide>({
        displayBadge: profile.displayBadge,
        proMarkStyle: profile.proMarkStyle,
        verifiedMarkOff: profile.verifiedMarkOff,
        earlyMarkOn: profile.earlyMarkOn,
    });
    const [saving, setSaving] = useState(false);
    /** 保存できなかった理由。選んだまま閉じず、ボタンの上に残す */
    const [error, setError] = useState<string | null>(null);

    const owned = useMemo(() => ownedBadges(profile.badges), [profile.badges]);
    const chosen = draft.displayBadge ? profile.badges?.[draft.displayBadge] : undefined;
    const early = hasEarlyMemberQualification(profile.badges);
    const earlyShown = earlyMarkShown(profile, draft);

    const save = async () => {
        if (saving) return;
        const body = nameSideChanges(profile, draft, { verified: profile.verified, early });
        // 何も変えていなければ送らない（サーバーは空でも更新時刻を書き直す）
        if (Object.keys(body).length === 0) {
            onClose();
            return;
        }
        const failed = en ? "Couldn't save. Please try again." : "保存できませんでした。\nもう一度お試しください。";
        setSaving(true);
        setError(null);
        try {
            const res = await userFetch("/user/profile", { method: "PUT", body: JSON.stringify(body) });
            if (!res.ok) {
                setError(await readApiError(res, failed));
                return;
            }
            const saved = readNameSide(await res.json().catch(() => null));
            // 返りが読めなければ、送った分を手元で重ねる
            onSaved(saved ? { ...saved, badges: saved.badges ?? profile.badges } : { ...profile, ...body });
            showToast(en ? "Saved." : "保存しました", "success");
            onClose();
        } catch (e) {
            setError(sessionErrorMessage(e) ?? failed);
        } finally {
            setSaving(false);
        }
    };

    const onOff = [
        { value: "on" as const, label: en ? "Show" : "付ける" },
        { value: "off" as const, label: en ? "Hide" : "外す" },
    ];
    const marks: readonly { value: NameSideMarkStyle; label: React.ReactNode }[] = [
        { value: "iris", label: <><ProMark pro style="iris" size={16} locale={locale} />{en ? "Iris" : "絞り羽根"}</> },
        { value: "plate", label: <><ProMark pro style="plate" size={16} locale={locale} /><span className="sr-only">PRO</span></> },
        { value: "none", label: en ? "Off" : "外す" },
    ];

    return (
        <SheetFrame labelledBy="name-side-title" onClose={onClose} closable={!saving} openerRef={restoreRef} initialFocusRef={closeRef}
                    desktopWidth="lg:max-w-[448px]" testId="name-side-sheet">
            <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center h-11 lg:-mt-2">
                <button ref={closeRef} type="button" onClick={onClose} aria-disabled={saving || undefined}
                        className="justify-self-start min-h-[44px] rounded text-lg text-white hover:text-white/80 transition aria-disabled:opacity-50 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent" style={{ touchAction: "manipulation" }}>
                    {en ? "Close" : "閉じる"}
                </button>
                <h2 id="name-side-title" className="m-0 text-lg font-semibold text-white">{en ? "Next to your name" : "名前の横の設定"}</h2>
            </div>

            <div className={`${CARD} mt-2 px-4 py-3`} data-testid="name-side-preview">
                <p className="m-0 mb-1 text-xs text-text-3">{en ? "On your profile" : "プロフィールでの見え方"}</p>
                <NamePreview profile={profile} side={draft} locale={locale} className="text-3xl" />
                <p className="m-0 mt-1 text-xs text-text-2" aria-live="polite">
                    {draft.displayBadge && chosen ? badgeLabel(draft.displayBadge, chosen.tier, locale) : (en ? "No medal" : "メダルなし")}
                </p>
            </div>

            <h3 className={`${EYEBROW} mt-4!`}>{en ? "Medal to show" : "飾るメダル"}</h3>
            {owned.length === 0 ? (
                <p className="m-0 mt-2 text-sm text-text-2" data-testid="name-side-empty">
                    {en ? "No medals yet. Post photos to earn them." : "まだメダルがありません。写真を投稿すると手に入ります。"}
                </p>
            ) : (
                <>
                    <p className="m-0 mt-2 text-sm text-text-2" data-testid="name-side-lead">{en ? "Choose one. Tap it again to remove it." : "1つ選びます。もう一度押すと外れます。"}</p>
                    <div className="mt-3 grid grid-cols-4 gap-x-1 gap-y-2">
                        {owned.map(({ key, tier }) => {
                            const on = draft.displayBadge === key;
                            const src = badgeImage(key, tier, false);
                            const label = badgeLabel(key, tier, locale);
                            return (
                                <button
                                    key={key}
                                    type="button"
                                    aria-pressed={on}
                                    // 名前は段の部分を別の span に分けて組む（`MedalName`）。読み上げの名前は1続きで渡す
                                    aria-label={label}
                                    // 絵の無い年の季節の章は名前の横に出せない（`NameBadge` も出さない）
                                    disabled={!src}
                                    onClick={() => setDraft((d) => ({ ...d, displayBadge: d.displayBadge === key ? null : key }))}
                                    className="flex flex-col items-center gap-2 min-h-[88px] py-1 rounded-xl transition hover:bg-white/5 disabled:opacity-40 disabled:cursor-not-allowed focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                                    style={{ touchAction: "manipulation" }}
                                >
                                    <span className={`block w-14 h-14 shrink-0 rounded-full ${on ? "shadow-[0_0_0_2px_var(--color-surface-5),0_0_0_4px_var(--color-accent)]" : ""}`}>
                                        {src && (
                                            // eslint-disable-next-line @next/next/no-img-element
                                            <img src={src} alt="" width={56} height={56} loading="lazy" className="w-14 h-14" />
                                        )}
                                    </span>
                                    <span className={`text-xs text-center text-balance [word-break:auto-phrase] ${on ? "font-semibold text-white" : "text-text-2"}`}>
                                        <MedalName label={label} />
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                </>
            )}

            {profile.pro && (
                <Choice legend={en ? "Pro mark" : "Pro マークの形"} name="pro-mark-style" options={marks} value={draft.proMarkStyle}
                        onChange={(v) => setDraft((d) => ({ ...d, proMarkStyle: v }))} testId="name-side-pro-mark" noteId="name-side-pro-note"
                        note={en ? "The Pro mark shows only while you're Pro." : "Pro マークは、Pro の間だけ出ます。"} />
            )}
            {profile.verified && (
                <Choice legend={en ? "Official mark" : "公式の印"} mark={<VerifiedBadge verified size={14} locale={locale} />} name="verified-mark" options={onOff}
                        value={draft.verifiedMarkOff ? "off" : "on"} onChange={(v) => setDraft((d) => ({ ...d, verifiedMarkOff: v === "off" }))} testId="name-side-verified" />
            )}
            {early && (
                /* 選ばれている印は**本人が決めた値**（`earlyMarkOn`）だけで付ける。出ているか（`earlyShown`）で付けると、
                   既定で出ている人の「付ける」が最初から選ばれていて押しても何も起きず、決めたつもりで既定のまま残る
                   （あとでメダルを選ぶと印が消える）。決めるまでは下の一行で今の状態を言う（2026-10-28 判断） */
                <Choice legend={en ? "Early member mark" : "初期メンバーの印"} mark={<EarlyMemberMark shown size={14} locale={locale} />} name="early-mark" options={onOff}
                        value={draft.earlyMarkOn === null ? null : draft.earlyMarkOn ? "on" : "off"} onChange={(v) => setDraft((d) => ({ ...d, earlyMarkOn: v === "on" }))}
                        testId="name-side-early" noteId="name-side-early-auto"
                        note={draft.earlyMarkOn !== null ? null : earlyShown
                            ? (en ? "Shown for now: nothing else is next to your name. Choose to keep it or remove it." : "いまは自動で付いています（ほかの印が無いため）。決めておくこともできます。")
                            : (en ? "Hidden for now: something else is next to your name. Choose Show to add it." : "いまは自動で外れています（ほかの印があるため）。「付ける」で並べて出せます。")} />
            )}

            {/* 低い画面では中身だけが動き、「保存する」は下に残る（`DeleteAccountModal` と同じ形） */}
            <form className="sticky -bottom-8 lg:-bottom-6 -mx-5 lg:-mx-6 -mb-8 lg:-mb-6 px-5 lg:px-6 pt-3 pb-8 lg:pb-6 bg-surface-5"
                  onSubmit={(e) => { e.preventDefault(); void save(); }}>
                {error && <SendError message={error} className="mb-3" />}
                <SubmitButton busy={saving}>{en ? "Save" : "保存する"}</SubmitButton>
            </form>
        </SheetFrame>
    );
}
