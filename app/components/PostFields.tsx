"use client";

import React, { useId } from "react";
import { CheckIcon, XMarkIcon } from "@heroicons/react/24/outline";
import { CATEGORY_CHOICES, isChosenCategory, toggleCategory } from "../../lib/utils/categoryChoices";
import { TAG_CHOICES } from "../../lib/utils/tagChoices";
import { dropFragment, hasTag, suggestTags, toggleTag, typingFragment, uniqueTags } from "../../lib/utils/ownValues";
import { CHIP_HIT, CHIP_OFF, CHIP_ON, CHIP_ROW, CHIP_SIZE } from "./chipStyles";
import { FIELD_LABEL_CLASS, SETTINGS_INPUT_CLASS } from "./accountFormStyles";
import ToggleSwitch from "./ToggleSwitch";

/**
 * 写真の投稿（`/user/upload`）と写真の編集（`/user/edit`）で使う欄。
 * 同じ物を書く画面なので、形と言葉をここ1つに置く（板 Upload 6、Mypage 23）
 */

/** 欄（高さ 48、角 12、字 16）。誤りのある欄は `aria-invalid` で枠が赤くなる */
export const POST_FIELD_CLASS = `${SETTINGS_INPUT_CLASS} placeholder:text-text-3 aria-invalid:border-danger`;
export const POST_AREA_CLASS = POST_FIELD_CLASS.replace("h-12", "min-h-[112px] py-3 resize-none break-words");
/** 16px 未満だと iOS が焦点を当てた瞬間に画面を広げる */
export const POST_FIELD_STYLE: React.CSSProperties = { fontSize: "16px", lineHeight: "22px" };
/** 欄の下の注記 */
export const HELP_CLASS = "m-0 mt-1.5 text-xs leading-4 text-text-3 [word-break:auto-phrase] [text-wrap:pretty]";
const HELP_ERROR_CLASS = "m-0 mt-1.5 text-xs leading-4 text-danger whitespace-pre-line [word-break:auto-phrase]";

/** 見出し、右の字数、欄、欄の下の注記 */
export function PostField({ id, label, count, max, help, error, children }: {
    id: string;
    label: string;
    count?: number;
    max?: number;
    help?: React.ReactNode;
    /** 送ると切られる・断られる分があるときの文 */
    error?: string | null;
    children: React.ReactNode;
}) {
    return (
        <div>
            <div className="flex items-end justify-between gap-3">
                <label htmlFor={id} className={FIELD_LABEL_CLASS}>{label}</label>
                {count !== undefined && <span className={`mb-1.5 text-xs leading-4 tabular-nums ${error ? "text-danger" : "text-text-3"}`}>{count}/{max}</span>}
            </div>
            {children}
            {error && <p id={`${id}-error`} role="status" className={HELP_ERROR_CLASS}>{error}</p>}
            {help && !error && <p id={`${id}-help`} className={HELP_CLASS}>{help}</p>}
        </div>
    );
}

/** 欄の右端の「空にする」（当たり 44） */
export function ClearButton({ label, onClick, disabled }: { label: string; onClick: () => void; disabled?: boolean }) {
    return (
        <button type="button" onClick={onClick} disabled={disabled} aria-label={label}
                className="flex-shrink-0 inline-flex items-center justify-center w-11 h-11 rounded-full text-text-3 hover:text-white transition-colors disabled:opacity-50 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                style={{ touchAction: "manipulation" }}>
            <XMarkIcon aria-hidden="true" className="w-5 h-5" />
        </button>
    );
}

/** 切り替えの行。`strong` は札の中（字 15）、無ければ欄の並び（字 13） */
export function SwitchRow({ label, detail, on, onToggle, disabled, strong = false }: {
    label: string;
    detail?: React.ReactNode;
    on: boolean;
    onToggle: () => void;
    disabled?: boolean;
    strong?: boolean;
}) {
    const id = useId();
    const note = detail && <p id={`${id}-note`} className="m-0 text-xs leading-4 text-text-3 [word-break:auto-phrase] [text-wrap:pretty]">{detail}</p>;
    const toggle = <ToggleSwitch on={on} onToggle={onToggle} disabled={disabled} labelledBy={id} describedBy={detail ? `${id}-note` : undefined} />;
    if (strong) return (
        <>
            <div className="flex items-center gap-3">
                <p id={id} className="m-0 flex-1 min-w-0 text-[15px] leading-[22px] font-semibold text-white break-words [word-break:auto-phrase]">{label}</p>
                {toggle}
            </div>
            {note && <div className="mt-1">{note}</div>}
        </>
    );
    return (
        <div className="flex items-center gap-3">
            <div className="flex-1 min-w-0">
                <p id={id} className="m-0 mb-0.5 text-sm leading-[18px] font-semibold text-white">{label}</p>
                {note}
            </div>
            {toggle}
        </div>
    );
}

function Chip({ label, name, on, check, onClick, disabled }: {
    label: string; name: string; on: boolean; check?: boolean; onClick: () => void; disabled?: boolean;
}) {
    return (
        <button type="button" role="switch" aria-checked={on} aria-label={name} onClick={onClick} disabled={disabled}
                className={`${CHIP_HIT} inline-flex items-center justify-center gap-1.5 max-w-full rounded-full transition-colors disabled:opacity-40 ${on ? CHIP_ON : CHIP_OFF}`}
                style={{ ...CHIP_SIZE, touchAction: "manipulation" }}>
            {check && on && <CheckIcon aria-hidden="true" className="flex-shrink-0" style={{ width: 14, height: 14 }} />}
            <span className="min-w-0 truncate">{label}</span>
        </button>
    );
}

/** カテゴリ（1つだけ）。決まった語から選ぶか、下の欄に自分の語を書く */
export function CategoryField({ id, value, onChange, own, maxLength, disabled, locale }: {
    id: string;
    value: string;
    onChange: (next: string) => void;
    /** 前に使った語（書きかけの候補に出す） */
    own: readonly string[];
    maxLength: number;
    disabled?: boolean;
    locale: string;
}) {
    const isJa = locale !== "en";
    return (
        <div>
            <label htmlFor={id} className={FIELD_LABEL_CLASS}>{isJa ? "カテゴリ（1つ）" : "Category (one)"}</label>
            <div className={CHIP_ROW} role="group" aria-label={isJa ? "カテゴリを選ぶ" : "Choose a category"}>
                {CATEGORY_CHOICES.map((c) => (
                    <Chip key={c} label={c} name={isJa ? `カテゴリ: ${c}` : `Category: ${c}`} on={isChosenCategory(value, c)}
                          onClick={() => onChange(toggleCategory(value, c))} disabled={disabled} />
                ))}
            </div>
            <datalist id="own-categories">{own.map((v) => <option key={v} value={v} />)}</datalist>
            <input id={id} type="text" value={value} onChange={(e) => onChange(e.target.value)} maxLength={maxLength} list="own-categories"
                   placeholder={isJa ? "一覧に無い語はここに" : "Or type your own"}
                   className={`${POST_FIELD_CLASS} mt-3`} style={POST_FIELD_STYLE} disabled={disabled} />
        </div>
    );
}

/** 1つ目に当たった、保存で切られる分の知らせ */
function tagLimitError(tags: readonly string[], max: number, lenMax: number, isJa: boolean): string | null {
    if (tags.length > max) {
        const over = tags.length - max;
        return isJa ? `${tags.length}個あります。${over}個外してください。\n${max}個を超えた分は保存されません。`
            : `You have ${tags.length} tags. Remove ${over}.\nAnything past ${max} won't be saved.`;
    }
    const long = tags.find((t) => t.length > lenMax);
    if (!long) return null;
    return isJa ? `「${long.slice(0, 12)}…」は${long.length}字あります。1つ${lenMax}字までです。\n超えた分は保存されません。`
        : `“${long.slice(0, 12)}…” has ${long.length} characters. The limit is ${lenMax} per tag.\nAnything past that won't be saved.`;
}

/**
 * タグ（いくつも）。欄はカンマ区切りのまま。
 *
 * 候補は1列にまとめる: 候補に無い自分の語を頭に選んだ形で足し、決まった語の順は動かさない。
 * 打ちかけの字があるときは候補を絞り、選んだ語はその後ろに残す
 */
export function TagField({ id, value, onChange, max, lenMax, disabled, locale, label, help, saved }: {
    id: string;
    value: string;
    onChange: (next: string) => void;
    max: number;
    lenMax: number;
    disabled?: boolean;
    locale: string;
    /** 画面ごとの言い方（無ければ投稿の文） */
    label?: string;
    help?: React.ReactNode;
    /** もう付いているタグ。欄の最後の語がこれなら打ちかけではないので、候補を絞らない */
    saved?: readonly string[];
}) {
    const isJa = locale !== "en";
    const chosen = uniqueTags(value);
    const typing = typingFragment(TAG_CHOICES, value);
    const fragment = saved?.includes(typing) ? "" : typing;
    const found = suggestTags(TAG_CHOICES, fragment, TAG_CHOICES.length);
    const inChoices = (t: string) => TAG_CHOICES.some((c) => hasTag(c, t));
    const typedOnly = fragment !== "" && found.length > 0;
    const chips = fragment === ""
        ? [...chosen.filter((t) => !inChoices(t)), ...found]
        // 候補に当たっている打ちかけの字は、まだ1つのタグとして見せない（押すと候補の語に置き換わる）
        : [...found, ...chosen.filter((t) => !hasTag(found.join(","), t) && !(typedOnly && hasTag(fragment, t)))];
    const error = tagLimitError(chosen, max, lenMax, isJa);
    return (
        <div>
        <PostField id={id} label={label ?? (isJa ? `タグ（${max}個まで）` : `Tags (up to ${max})`)} error={error}
                   help={help ?? (isJa ? "カンマで区切ります。候補は、もう一度押すと外れます。" : "Separate with commas. Tap a suggestion again to remove it.")}>
            <input id={id} type="text" value={value} onChange={(e) => onChange(e.target.value)}
                   // iPhone が先頭を大文字にし（`Nature`）、自動修正で綴りを変える
                   autoCapitalize="none" autoCorrect="off" spellCheck={false}
                   placeholder={isJa ? "例: 海, 神社" : "e.g. sea, shrine"}
                   aria-invalid={error ? true : undefined}
                   aria-describedby={error ? `${id}-error` : `${id}-help`}
                   className={POST_FIELD_CLASS} style={POST_FIELD_STYLE} disabled={disabled} />
        </PostField>
        <TagChips tags={chips} value={value} found={fragment === "" ? [] : found} onChange={onChange} disabled={disabled} isJa={isJa} />
        </div>
    );
}

function TagChips({ tags, value, found, onChange, disabled, isJa }: {
    tags: readonly string[]; value: string; found: readonly string[]; onChange: (next: string) => void; disabled?: boolean; isJa: boolean;
}) {
    if (tags.length === 0) return null;
    return (
        <div className={`${CHIP_ROW} mt-3`} role="group" aria-label={isJa ? "タグの候補" : "Tag choices"}>
            {tags.map((t) => (
                <Chip key={t} label={t} name={isJa ? `タグ: ${t}` : `Tag: ${t}`} on={hasTag(value, t)} check
                      // 候補を押したときだけ、打ちかけの字を落とす（残すと `sau` が写真のタグになる）
                      onClick={() => onChange(toggleTag(found.includes(t) ? dropFragment(TAG_CHOICES, value) : value, t))}
                      disabled={disabled} />
            ))}
        </div>
    );
}
