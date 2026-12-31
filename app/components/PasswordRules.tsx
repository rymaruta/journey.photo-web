import React from "react";
import { CheckIcon } from "@heroicons/react/24/outline";
import { passwordChecks } from "../../lib/auth/passwordRule";

/**
 * **パスワードの決まりの一覧**（iOS `PasswordRuleList`）。打つたびに、満たした物が灰の丸から真鍮のチェックに変わる。
 * 登録、再設定、パスワードを変える画面で同じ物を使う。`id` は欄の `aria-describedby` から指す
 */
export default function PasswordRules({ id, password, en = false, className = "" }: { id: string; password: string; en?: boolean; className?: string }) {
    return (
        <ul id={id} className={`m-0 p-0 list-none flex flex-wrap gap-x-3.5 gap-y-1 text-[13px] leading-[18px] ${className}`}>
            {passwordChecks(password).map(({ key, ja, en: enLabel, met }) => (
                <li key={key} data-met={met} className={`inline-flex items-center gap-1.5 whitespace-nowrap ${met ? "text-text-2" : "text-text-3"}`}>
                    {met
                        ? <CheckIcon aria-hidden="true" className="text-accent" strokeWidth={2.5} style={{ width: 12, height: 12 }} />
                        : <span aria-hidden="true" className="h-3 w-3 rounded-full border border-current" />}
                    {en ? enLabel : ja}
                    <span className="sr-only">{met ? (en ? ", met " : "、満たしています。") : (en ? ", not yet " : "、まだです。")}</span>
                </li>
            ))}
        </ul>
    );
}
