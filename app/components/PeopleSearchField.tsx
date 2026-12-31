import React from "react";
import { MagnifyingGlassIcon } from "@heroicons/react/24/outline";
import type { UserRow } from "../../lib/utils/userRows";
import { FORM_INPUT } from "./formParts";

/** 人の一覧の「名前で探す」（iOS `PeopleSearchField`）。親しい友達と、フォローの一覧で使う */
export default function PeopleSearchField({ query, onQuery, en, className = "" }: { query: string; onQuery: (v: string) => void; en: boolean; className?: string }) {
    const label = en ? "Search by name" : "名前で探す";
    return (
        <div className={`relative ${className}`}>
            <MagnifyingGlassIcon aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-text-3" />
            <input type="search" value={query} onChange={(e) => onQuery(e.target.value)} aria-label={label} placeholder={label} className={`${FORM_INPUT} pl-[42px]!`} />
        </div>
    );
}

/** 名前か @ユーザー名の一部に当たる人。空なら全員 */
export function filterPeople<T extends Pick<UserRow, "name" | "username">>(rows: T[], query: string): T[] {
    const q = query.normalize("NFKC").trim().toLowerCase().replace(/^@/, "");
    return q ? rows.filter((r) => `${r.name ?? ""}\n${r.username ?? ""}`.normalize("NFKC").toLowerCase().includes(q)) : rows;
}
