import React from "react";
import { ExclamationTriangleIcon } from "@heroicons/react/24/outline";

/** 送れなかった知らせ。**押したボタンのすぐ上**に赤い字で出し、書いた文は消さない（板 Errors_failed の4） */
export default function SendError({ message, testId, className = "" }: { message: string; testId?: string; className?: string }) {
    return (
        <p role="alert" data-testid={testId} className={`m-0 flex items-start gap-2 text-sm text-danger ${className}`}>
            <ExclamationTriangleIcon aria-hidden="true" className="flex-shrink-0 mt-px" style={{ width: 16, height: 16 }} />
            <span className="min-w-0 break-words whitespace-pre-line">{message}</span>
        </p>
    );
}
