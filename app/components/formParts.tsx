"use client";

import React, { useId } from "react";
import Link from "next/link";
import { ArrowPathIcon, ChevronLeftIcon } from "@heroicons/react/24/outline";
import { BTN_FILL } from "./buttonStyles";

/**
 * **設定とその下の頁、意見を送る頁で共通の部品**（板 Settings、Static・2026-12-26）:
 * 戻る道、入り切りのつまみ、欄の字、送るボタン。写真の無い頁なので主ボタンは真鍮
 */

/** 欄の見出し（13・600） */
export const FORM_LABEL = "block mb-1.5 text-sm font-semibold text-text-2";
/** 欄の下の説明（12） */
export const FORM_HELP = "m-0 mt-1.5 text-xs text-text-3";
/**
 * 欄（高さ 48）。誤りのある欄は `aria-invalid` で枠を赤くする。**送っている間は `disabled` でなく `readOnly`**
 * （`disabled` は中のフォーカスを失い、返事のすぐ後に当て直すこともできない）。字はタッチ端末で 16（globals の規則）
 */
const FIELD_FACE = "w-full rounded-field bg-surface-2 border border-line-strong text-[16px] leading-[22px] text-white placeholder:text-text-3 focus:outline-none focus-visible:border-accent focus-visible:ring-1 focus-visible:ring-accent aria-invalid:border-danger transition-colors read-only:opacity-60";
export const FORM_INPUT = `${FIELD_FACE} h-12 px-[14px]`;
export const FORM_AREA = `${FIELD_FACE} block min-h-[168px] px-[14px] py-3 resize-none`;

/** 「（どこ）に戻る」。スマホの段は高さ 48、PC は 64。字 15・当たり 44 */
export function BackLink({ href, children, className = "" }: { href: string; children: React.ReactNode; className?: string }) {
    return (
        <div className={`flex items-center h-[48px] lg:h-[64px] ${className}`}>
            <Link href={href} prefetch={false}
                  className="inline-flex items-center gap-1 -ml-1 min-h-[44px] pr-2 rounded text-[15px] leading-5 text-white no-underline hover:text-white/80 transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                  style={{ touchAction: "manipulation" }}>
                <ChevronLeftIcon aria-hidden="true" className="h-4 w-4 shrink-0" />
                {children}
            </Link>
        </div>
    );
}

/** 入り切りのつまみ（51×31・入は accent-deep に白い玉・当たり 44） */
export function Switch({ label, on, disabled, onToggle, testId, describedBy }: {
    label: string; on: boolean; disabled?: boolean; onToggle: () => void; testId?: string; describedBy?: string;
}) {
    return (
        <button type="button" role="switch" aria-checked={on} aria-label={label} aria-describedby={describedBy} disabled={disabled} onClick={onToggle} data-testid={testId}
                className="shrink-0 flex items-center w-[51px] min-h-[44px] rounded-full disabled:opacity-60 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                style={{ touchAction: "manipulation" }}>
            <span className={`relative block w-[51px] h-[31px] rounded-full transition-colors ${on ? "bg-accent-deep" : "bg-[#39393d]"}`}>
                <span className={`absolute top-[2px] left-[2px] h-[27px] w-[27px] rounded-full bg-white transition-transform ${on ? "translate-x-[20px]" : ""}`} />
            </span>
        </button>
    );
}

/**
 * 送る・変えるの主ボタン（真鍮・50）。押している間も字は替えず、前に回る印を足して薄くする。
 * `reason` は今押せない訳（ボタンの下に出し、読み上げでも結ぶ）。`disabled` にしないのは、訳を聞けるようにし、押した人のフォーカスを失わないため。
 * **押せない間も submit は届く**ので、送る側でも確かめる
 */
export function SubmitButton({ children, busy = false, disabled = false, reason, testId, className = "" }: {
    children: React.ReactNode; busy?: boolean; disabled?: boolean; reason?: string | null; testId?: string; className?: string;
}) {
    const id = useId();
    return (
        <>
            <button type="submit" data-testid={testId} aria-disabled={busy || disabled || !!reason || undefined} aria-busy={busy || undefined} aria-describedby={reason ? id : undefined}
                    className={`${BTN_FILL} flex w-full items-center justify-center gap-2 bg-accent-fill text-ink transition hover:brightness-110 active:scale-[0.98] aria-disabled:opacity-50 aria-disabled:cursor-default aria-disabled:hover:brightness-100 aria-disabled:active:scale-100 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg ${className}`}>
                {busy && <ArrowPathIcon aria-hidden="true" className="h-5 w-5 motion-safe:animate-spin" />}
                {children}
            </button>
            {reason && <p id={id} className="m-0 mt-2 text-center text-sm text-text-3">{reason}</p>}
        </>
    );
}
