"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { ArrowTopRightOnSquareIcon, EllipsisHorizontalIcon } from "@heroicons/react/24/outline";
import SheetFrame from "./SheetFrame";
import { BTN_LINE } from "./buttonStyles";

export type MoreMenuItem = {
    key: string;
    label: string;
    /** 押したときの動き。`href` を持つ項目は無くてよい（行き先へ移るだけ） */
    onSelect?: () => void;
    /**
     * 行き先（2026-10-31 束 1）。持つ項目はリンクで描く——押す前に行き先が見え、新しいタブでも開ける。
     * `external` なら別のタブで開く（外のサイト）。サイトの中は先読みしない `<Link>`。
     * `onSelect` の項目に付けたときは、外へ出る印だけを出す（X・LINE は共有の窓を自分で開く）
     */
    href?: string;
    external?: boolean;
    /** 行の頭の印（スマホのシートだけ） */
    icon?: React.ComponentType<React.SVGProps<SVGSVGElement>>;
    /** 行の2行目の小さい字（スマホのシートだけ） */
    note?: string;
    /** 取り返しの付かない／目立たせたい項目（通報・ブロック）は赤で */
    danger?: boolean;
};

type Props = {
    items: MoreMenuItem[];
    /** ボタンの読み上げ名（「その他」など） */
    label: string;
    /** 押した要素へフォーカスを戻すために親が握る ref（通報ダイアログの `openerRef` と共用） */
    buttonRef?: React.RefObject<HTMLButtonElement | null>;
    className?: string;
    /** ボタンの見た目を差し替える（既定は黒地の上の素の「⋯」・40px） */
    buttonClassName?: string;
    buttonSize?: number;
    locale?: "ja" | "en";
    /** 項目の上に置く頭（写真の題と、今の状態）。読むだけで押せない */
    header?: React.ReactNode;
    /** 全画面の重なりの中で使う（ストーリー）。シートを置いた所に描く——外へ出すと重なりの後ろに隠れる */
    inline?: boolean;
    /** 開いた、閉じたを親へ知らせる（ストーリーは開いている間、先へ進めない） */
    onOpenChange?: (open: boolean) => void;
};

/** スマホか（PC の境目 `lg` より狭いか）。開く瞬間に見る */
function isPhone(): boolean {
    return typeof window !== "undefined" && !!window.matchMedia && !window.matchMedia("(min-width: 64rem)").matches;
}

/**
 * 「⋯」メニュー（写真の頁・観光スポットの頁で共通）。
 *
 * - PC は押したすぐ下に小さな一覧。Escape・外側のタップ・項目を選ぶ、で閉じる
 * - **スマホは下から出るシート**（2026-12-26・板 Photo_detail_sp_menu）。行が親指の届く所に来て、
 *   行の頭に印、外へ出る行に外へ出る印、いちばん下に「閉じる」
 * - **項目は `items` で全部渡す**（画面ごとに何を出すかは呼ぶ側が決める）。
 *   中身が無ければボタンごと出さない（押しても何も無いボタンを置かない）
 * - 一覧は `role="menu"`／`menuitem`。矢印キーで移動、Escape で戻る
 */
export default function MoreMenu({ items, label, buttonRef, className = "", buttonClassName, buttonSize = 40, locale = "ja", header, inline = false, onOpenChange }: Props) {
    const [open, setOpen] = useState<"list" | "sheet" | null>(null);
    const rootRef = useRef<HTMLDivElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    const innerBtnRef = useRef<HTMLButtonElement>(null);
    const btnRef = buttonRef ?? innerBtnRef;
    const menuId = useId();
    const isOpen = open !== null;
    const notifyRef = useRef(onOpenChange);
    notifyRef.current = onOpenChange;
    useEffect(() => {
        if (!isOpen) return;
        notifyRef.current?.(true);
        return () => notifyRef.current?.(false);
    }, [isOpen]);

    useEffect(() => {
        if (open !== "list") return;
        const onDown = (e: PointerEvent) => {
            if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(null);
        };
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") { setOpen(null); btnRef.current?.focus(); }
        };
        document.addEventListener("pointerdown", onDown);
        document.addEventListener("keydown", onKey);
        return () => { document.removeEventListener("pointerdown", onDown); document.removeEventListener("keydown", onKey); };
    }, [open, btnRef]);

    // 端末を横にして PC の幅になったら閉じる（シートと一覧が食い違ったまま残らない）
    useEffect(() => {
        if (!open || !window.matchMedia) return;
        const mq = window.matchMedia("(min-width: 64rem)");
        const close = () => setOpen(null);
        mq.addEventListener?.("change", close);
        return () => mq.removeEventListener?.("change", close);
    }, [open]);

    useEffect(() => {
        if (open !== "list") return;
        menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    }, [open]);

    if (items.length === 0) return null;

    const onMenuKey = (e: React.KeyboardEvent) => {
        if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
        e.preventDefault();
        const els = Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
        const i = els.indexOf(document.activeElement as HTMLElement);
        const next = e.key === "ArrowDown" ? (i + 1) % els.length : (i - 1 + els.length) % els.length;
        els[next]?.focus();
    };

    const renderItem = (it: MoreMenuItem, sheet: boolean) => {
        const Icon = it.icon;
        const color = it.danger ? "text-danger" : "text-white";
        const cls = sheet
            ? `flex w-full min-h-[52px] items-center gap-3 py-1.5 text-left no-underline focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent ${color}`
            : `block w-full text-left px-4 py-2.5 text-sm no-underline hover:bg-white/10 transition-colors ${color}`;
        const style = { touchAction: "manipulation", ...(sheet ? {} : { minHeight: "44px" }) } as const;
        const body = sheet ? (
            <>
                {Icon && <Icon aria-hidden="true" className={`flex-shrink-0 ${it.danger ? "" : "text-text-2"}`} style={{ width: 20, height: 20 }} />}
                <span className="min-w-0 flex-1">
                    <span className="block text-base">{it.label}</span>
                    {it.note && <span className="block text-xs text-text-3">{it.note}</span>}
                </span>
                {it.external && <ArrowTopRightOnSquareIcon aria-hidden="true" className="flex-shrink-0 text-text-3" style={{ width: 16, height: 16 }} />}
            </>
        ) : it.label;
        if (it.href && it.external) {
            return (
                <a key={it.key} role="menuitem" href={it.href} target="_blank" rel="noopener noreferrer"
                   onClick={() => setOpen(null)} className={cls} style={style}>{body}</a>
            );
        }
        if (it.href) {
            return (
                <Link key={it.key} role="menuitem" href={it.href} prefetch={false}
                      onClick={() => setOpen(null)} className={cls} style={style}>{body}</Link>
            );
        }
        return (
            <button key={it.key} type="button" role="menuitem"
                    // PC の一覧は項目ごと消えるので、先にボタンへ戻す（項目が窓を開くなら、窓はここを戻り先として覚える）
                    onClick={() => { if (!sheet) btnRef.current?.focus({ preventScroll: true }); setOpen(null); it.onSelect?.(); }} className={cls} style={style}>
                {body}
            </button>
        );
    };

    return (
        <div ref={rootRef} className={`relative ${className}`}>
            <button
                ref={btnRef}
                type="button"
                onClick={() => setOpen((v) => (v ? null : isPhone() ? "sheet" : "list"))}
                aria-haspopup="menu"
                aria-expanded={open !== null}
                aria-controls={open ? menuId : undefined}
                aria-label={label}
                className={buttonClassName ?? "inline-flex items-center justify-center rounded-full text-white/85 hover:text-white hover:bg-white/10 transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"}
                style={{ width: `${buttonSize}px`, height: `${buttonSize}px`, touchAction: "manipulation", WebkitTapHighlightColor: "transparent" }}
            >
                <EllipsisHorizontalIcon aria-hidden="true" style={{ width: "24px", height: "24px" }} />
            </button>
            {open === "list" && (
                <div
                    ref={menuRef}
                    id={menuId}
                    role="menu"
                    aria-label={label}
                    onKeyDown={onMenuKey}
                    className="absolute right-0 top-full mt-1 z-30 min-w-[180px] whitespace-nowrap rounded-xl bg-surface-2 ring-1 ring-line shadow-lg shadow-black/40 py-1"
                >
                    {header && <div role="presentation" className="border-b border-line px-4 pt-1.5 pb-2.5 mb-1 whitespace-normal max-w-[260px]">{header}</div>}
                    {items.map((it) => renderItem(it, false))}
                </div>
            )}
            {open === "sheet" && (
                <SheetFrame inline={inline} label={label} onClose={() => setOpen(null)} openerRef={btnRef} testId="more-menu-sheet">
                    {header && <div className="pb-3">{header}</div>}
                    <div ref={menuRef} id={menuId} role="menu" aria-label={label} onKeyDown={onMenuKey} className="divide-y divide-line">
                        {items.map((it) => renderItem(it, true))}
                    </div>
                    <button type="button" onClick={() => setOpen(null)}
                            className={`mt-3 flex w-full items-center justify-center hover:bg-white/5 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent ${BTN_LINE}`}
                            style={{ minHeight: "50px", touchAction: "manipulation" }}>
                        {locale === "en" ? "Close" : "閉じる"}
                    </button>
                </SheetFrame>
            )}
        </div>
    );
}
