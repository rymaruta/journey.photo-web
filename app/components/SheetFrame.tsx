"use client";

import React, { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useEscapeKey } from "../../lib/hooks/useEscapeKey";
import { useSheetHeight } from "../../lib/hooks/useBottomBarHeight";
import { useFocusTrap } from "../../lib/hooks/useFocusTrap";
import { lockBodyScroll, unlockBodyScroll } from "../../lib/utils/scrollLock";

/**
 * **聞く、誘う、知らせてもらうシートの入れ物**（板 Common_confirm / Common_follow_login / Common_report・2026-12-26）。
 *
 * スマホは画面の下から出る幅いっぱいのシート（上の角 24・つまみ）、PC（`lg`）は中央の札（角 24）。
 * 後ろを暗くする、背景を止める、Tab を閉じ込める、Escape と暗い所で閉じる、をここ1つに置く。
 * `body` の直下に出すので、置いた所の重なりの順や `transform` に左右されない。
 */
export default function SheetFrame({ label, labelledBy, onClose, closable = true, openerRef, initialFocusRef, inline = false, desktopWidth = "lg:max-w-[400px]", testId, children }: {
    label?: string;
    labelledBy?: string;
    onClose: () => void;
    /** 送っている間、消している間は閉じない（閉じても続くので、「やめた」つもりの操作がそのまま通る） */
    closable?: boolean;
    openerRef?: React.RefObject<HTMLElement | null>;
    /** 開いたときに最初に当てる物。渡さなければ先頭 */
    initialFocusRef?: React.RefObject<HTMLElement | null>;
    /** 置いた所にそのまま描く（ストーリーの中の通報。外へ出すと、ストーリーの後ろに隠れる） */
    inline?: boolean;
    /** PC の札の幅（クラス） */
    desktopWidth?: string;
    testId?: string;
    children: React.ReactNode;
}) {
    const panelRef = useRef<HTMLDivElement | null>(null);
    useFocusTrap(true, panelRef, openerRef, initialFocusRef);
    useEscapeKey(closable, onClose);
    useSheetHeight(panelRef);
    useEffect(() => {
        lockBodyScroll();
        return () => unlockBodyScroll();
    }, []);

    const sheet = (
        // ポータルの中のクリックも React の親へ伝わるので、置いた所の操作に触れさせない
        <div className="fixed inset-0 z-[60] flex items-end lg:items-center justify-center lg:p-6" role="presentation" onClick={(e) => e.stopPropagation()}>
            <div className="absolute inset-0 bg-black/60" aria-hidden="true" onClick={closable ? onClose : undefined}
                 data-testid={testId ? `${testId}-backdrop` : undefined} />
            <div
                ref={panelRef}
                role="dialog"
                aria-modal="true"
                aria-label={label}
                aria-labelledby={labelledBy}
                data-testid={testId}
                // safe-area は**クラスで**足す（インライン style だと `lg:` の余白が効かなくなる）
                className={`relative w-full ${desktopWidth} max-h-[90dvh] overflow-y-auto overscroll-contain bg-surface-5 text-white rounded-t-3xl lg:rounded-3xl px-5 pt-2 pb-[max(32px,calc(env(safe-area-inset-bottom,0px)+12px))] lg:p-6 lg:ring-1 lg:ring-inset lg:ring-line lg:shadow-[0_24px_64px_rgb(0_0_0/0.6)] story-media-in`}
            >
                <div aria-hidden="true" className="lg:hidden w-9 h-[5px] rounded-full bg-white/30 mx-auto mb-3" />
                {children}
            </div>
        </div>
    );
    return inline ? sheet : createPortal(sheet, document.body);
}

/** シートの題（17・600） */
export function SheetTitle({ id, children }: { id?: string; children: React.ReactNode }) {
    return <h2 id={id} className="m-0 mt-3 lg:mt-0 text-lg font-semibold text-white">{children}</h2>;
}
