import type { TopicCredit } from "../../lib/data/spotTopics";
import { HIT_44 } from "./chipStyles";

/** 観光スポットの写真の出典の1行（作者、ライセンス、Wikimedia Commons）。リンクの字は 12 のまま、当たりだけ 44 */
export default function TopicCreditLine({ credit, en, className = "" }: { credit: TopicCredit; en: boolean; className?: string }) {
    const photo = en ? "Photo: " : "写真: ";
    const sep = en ? ", " : "、";
    const a = `${HIT_44} rounded text-accent underline underline-offset-[3px] decoration-accent/45 hover:text-accent-strong focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent`;
    return (
        <p className={`m-0 text-text-3 wrap-anywhere ${className}`} style={{ fontSize: "12px", lineHeight: "16px" }} data-testid="topic-credit">
            {/* ライセンス名の無い写真は、求められた表記をそのまま出す */}
            {credit.license || !credit.text ? `${photo}${credit.author}` : credit.text}
            {credit.license && <>{sep}{credit.licenseUrl
                ? <a href={credit.licenseUrl} target="_blank" rel="noopener noreferrer license" className={a}>{credit.license}</a> : credit.license}</>}
            {credit.license && credit.sourceUrl && <>{sep}<a href={credit.sourceUrl} target="_blank" rel="noopener noreferrer" className={a}>Wikimedia Commons</a></>}
        </p>
    );
}
