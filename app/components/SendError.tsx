import React from "react";
import { ExclamationTriangleIcon } from "@heroicons/react/24/outline";

/**
 * 送れなかった知らせと、欄の誤り。**押したボタンのすぐ上**か**直す欄のすぐ下**に赤い字で出し、書いた物は消さない
 * （板 Errors_failed の4、Auth_login_sp_error）。`note` は次にする事（灰の字）
 */
export default function SendError({ message, note, id, testId, className = "" }: {
    message: string;
    note?: string;
    /** 欄の `aria-describedby` から指す名前 */
    id?: string;
    testId?: string;
    className?: string;
}) {
    return (
        <div role="alert" id={id} data-testid={testId} className={`text-sm leading-5 [word-break:auto-phrase] [text-wrap:pretty] ${className}`}>
            <p className="m-0 flex items-start gap-2 text-danger">
                <ExclamationTriangleIcon aria-hidden="true" className="flex-shrink-0 mt-0.5" style={{ width: 16, height: 16 }} />
                <span className="min-w-0 break-words whitespace-pre-line">{message}</span>
            </p>
            {note && <p className="m-0 mt-1 ml-6 text-text-2 whitespace-pre-line">{note}</p>}
        </div>
    );
}
