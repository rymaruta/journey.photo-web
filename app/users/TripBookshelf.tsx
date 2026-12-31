"use client";

import React from "react";
import Link from "next/link";
import Thumb from "../components/Thumb";
import { ROUTES } from "../../lib/routes";
import { EmptyState } from "../components/StateViews";
import { coverOf, photoCountLabel, tripBookPath, tripDays, type Trip } from "../../lib/utils/tripBook";
import { kanjiMonth, MONTH_COLORS, shelfYears, spineHeight, spineName, spineTitle, spineWidth, tripYearMonth } from "../../lib/utils/tripSpine";
import css from "./TripBookshelf.module.css";

/**
 * **本棚**（iOS の `TripBookshelf`）。マイページの札「本棚」の中身で、本人にだけ出す。
 *
 * 年ごとに木の棚を1つ置き、旅を1冊の背で立てる。背は県か国の名前と月、厚みは枚数、高さは日数。
 * 押すとその旅の一冊（`/users/trip`）が開く。題と日付と枚数の全部は、読み上げの名前に入れる
 */
function Book({ trip, userId, isJa }: { trip: Trip; userId: string; isJa: boolean }) {
    const { year, month } = tripYearMonth(trip);
    const name = spineName(trip, isJa);
    const title = spineTitle(name);
    const cover = coverOf(trip);
    const width = spineWidth(trip.photos.length);
    const height = spineHeight(tripDays(trip));
    const count = photoCountLabel(trip.photos.length, isJa);
    return (
        <li className={css.slot}>
            <Link
                href={tripBookPath(userId, trip)} prefetch={false} data-testid="shelf-book"
                aria-label={isJa ? `旅、${name}、${year}年${month}月、${count}` : `Trip, ${name}, ${year}/${month}, ${count}`}
                className={`${css.book} rounded-sm no-underline focus:outline-hidden focus-visible:ring-2 focus-visible:ring-white`}
                style={{ width, touchAction: "manipulation", "--spine": MONTH_COLORS[month - 1], "--title-end": `${20 + [...title].length * 19.5}px` } as React.CSSProperties}
            >
                <span className={css.head} />
                <span className={css.spine} style={{ height }}>
                    {cover && <Thumb photo={cover} alt="" sizes="220px" cellAspect={width / height} />}
                    <span className={css.shade} />
                    <span className={`${css.title} font-serif font-bold`}>{title}</span>
                    <span className={`${css.month} font-serif`}>{isJa ? kanjiMonth(month) : month}</span>
                </span>
            </Link>
        </li>
    );
}

export default function TripBookshelf({ trips, userId, isJa }: { trips: Trip[]; userId: string; isJa: boolean }) {
    if (trips.length === 0) {
        return (
            <div data-testid="trip-bookshelf">
                <div className={css.case} aria-hidden="true">
                    <div className={css.row}><span className={css.slot}><span className={css.ghost} /></span></div>
                </div>
                <EmptyState
                    title={isJa ? "まだ旅はありません" : "No trips yet"}
                    message={isJa ? "同じ旅で撮った公開写真を2枚以上載せると、\n旅の記録が一冊できます。" : "Post two or more public photos from the same trip to make a book."}
                    action={{ label: isJa ? "写真を投稿する" : "Add a photo", href: ROUTES.UPLOAD }}
                />
            </div>
        );
    }
    return (
        <div data-testid="trip-bookshelf">
            {shelfYears(trips).map(({ year, trips: list }) => (
                <section key={year} aria-labelledby={`shelf-${year}`} className="mt-4 first:mt-0">
                    <div className="mb-2 flex items-baseline justify-between gap-3">
                        <h2 id={`shelf-${year}`} className="m-0 text-sm font-semibold text-text-2 tabular-nums">{year}</h2>
                        <span className="text-xs text-text-3 tabular-nums">{isJa ? `${list.length}冊` : `${list.length} ${list.length === 1 ? "book" : "books"}`}</span>
                    </div>
                    <div className={css.case}>
                        <ul className={css.row}>{list.map((t) => <Book key={t.id} trip={t} userId={userId} isJa={isJa} />)}</ul>
                    </div>
                </section>
            ))}
            <p className="m-0 mt-6 text-center text-xs text-text-3 [word-break:auto-phrase]">
                {isJa ? "同じ旅で撮った公開写真が2枚以上になると、一冊として棚に並びます" : "Two or more public photos from the same trip become a book"}
            </p>
        </div>
    );
}
