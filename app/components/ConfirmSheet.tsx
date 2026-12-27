"use client";

import { useRef, useState, type ReactNode } from "react";
import { ArrowPathIcon } from "@heroicons/react/24/outline";
import SheetFrame, { SheetTitle } from "./SheetFrame";
import SendError from "./SendError";
import { BTN_FILL, BTN_LINE } from "./buttonStyles";

/** 線の副ボタンの、消す側の色 */
const LINE_DANGER = BTN_LINE.replace("text-white", "text-danger");

type Props = {
    open: boolean;
    title: string;
    message?: ReactNode;
    /** 戻せない側 */
    confirmLabel: string;
    /** 安全な側。開いたときの最初のフォーカスはこちら */
    cancelLabel: string;
    onConfirm: () => void;
    onCancel: () => void;
    /**
     * `delete` 消す（赤い塗りが主・下に線の「やめる」）
     * `leave` 保存せずに離れる（安全な「編集を続ける」が主・下に赤い字）
     */
    tone?: "delete" | "leave";
    /** もう1つの消し方（ストーリーから作った写真の「ストーリーも一緒に削除する」）。多く消える側なので塗りにしない */
    also?: { label: string; onClick: () => void };
    /** 消せなかった理由。窓を開いたまま、消すボタンの上に残す */
    error?: string | null;
    /** 消している間。どれも押せず、閉じない。言葉は替えず、押した側に印を足す */
    busy?: boolean;
    openerRef?: React.RefObject<HTMLElement | null>;
    /** 置いた所に描く（全画面のストーリーの中。外へ出すと後ろに隠れる） */
    inline?: boolean;
};

const BTN = "w-full lg:w-auto inline-flex items-center justify-center gap-2 transition aria-disabled:opacity-50 aria-disabled:cursor-default focus:outline-none focus-visible:ring-2";
/** PC の札の中のボタンは高さ 44 にそろえる */
const FILL = `${BTN} ${BTN_FILL} lg:min-h-[44px] lg:px-[20px] lg:text-[15px]`;

/**
 * **進む前に一度だけ聞くシート**（スマホは下から、PC は中央の札・板 Common_confirm）。
 *
 * コメントや写真を消すとき、編集や旅行プランの日程を離れるときに、同じ形で聞く。
 * 暗い所を押す、Escape、安全な側のボタンは、どれも `onCancel`
 */
export default function ConfirmSheet(props: Props) {
    if (!props.open || typeof document === "undefined") return null;
    return <Sheet {...props} />;
}

function Sheet({ title, message, confirmLabel, cancelLabel, onConfirm, onCancel, tone = "delete", also, error, busy = false, openerRef, inline }: Props) {
    const cancelRef = useRef<HTMLButtonElement | null>(null);
    // 押した側にだけ印を出す（どちらを消しているかが分かる）
    const [pressed, setPressed] = useState<"confirm" | "also">("confirm");
    const guard = (which: "confirm" | "also", fn: () => void) => () => { if (busy) return; setPressed(which); fn(); };
    const spin = (which: "confirm" | "also") => busy && pressed === which
        && <ArrowPathIcon aria-hidden="true" className="motion-safe:animate-spin" style={{ width: 16, height: 16 }} />;
    const off = busy || undefined;
    const touch = { touchAction: "manipulation" } as const;

    const cancel = (cls: string) => (
        <button ref={cancelRef} type="button" onClick={busy ? undefined : onCancel} aria-disabled={off} className={cls} style={touch}>
            {cancelLabel}
        </button>
    );
    return (
        <SheetFrame inline={inline} label={title} onClose={onCancel} closable={!busy} openerRef={openerRef} initialFocusRef={cancelRef}>
            <SheetTitle>{title}</SheetTitle>
            {message && <p className="m-0 mt-2 text-sm text-text-2 break-words whitespace-pre-line [word-break:auto-phrase]">{message}</p>}
            {error && !busy && <SendError message={error} className="mt-4" />}
            {/* 主を先に置き、PC では右端に来るように並びを返す（3つあるときは幅に入らないので縦のまま） */}
            <div className={`${error && !busy ? "mt-3" : "mt-6"} flex flex-col items-stretch ${tone === "leave" ? "gap-1" : "gap-3"} ${also ? "" : "lg:flex-row-reverse lg:justify-start lg:items-center lg:gap-3"}`}>
                {tone === "leave" ? (
                    <>
                        {cancel(`${FILL} bg-accent-fill text-ink hover:brightness-110 focus-visible:ring-white`)}
                        <button type="button" onClick={guard("confirm", onConfirm)} aria-disabled={off}
                                className="self-center min-h-[44px] px-4 rounded-full text-[15px] leading-5 font-semibold text-danger hover:bg-white/5 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-accent" style={touch}>
                            {confirmLabel}
                        </button>
                    </>
                ) : (
                    <>
                        <button type="button" onClick={guard("confirm", onConfirm)} aria-disabled={off}
                                className={`${FILL} ${also ? "lg:w-full" : ""} bg-danger-fill text-white hover:brightness-110 focus-visible:ring-white`} style={touch}>
                            {spin("confirm")}{confirmLabel}
                        </button>
                        {also && (
                            <button type="button" onClick={guard("also", also.onClick)} aria-disabled={off}
                                    className={`${BTN} lg:w-full ${LINE_DANGER} hover:bg-white/5 focus-visible:ring-accent`} style={touch}>
                                {spin("also")}{also.label}
                            </button>
                        )}
                        {cancel(`${BTN} ${also ? "lg:w-full" : ""} ${BTN_LINE} hover:bg-white/5 focus-visible:ring-accent`)}
                    </>
                )}
            </div>
        </SheetFrame>
    );
}
