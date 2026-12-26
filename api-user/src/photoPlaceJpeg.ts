/**
 * 撮影地を探すために受け取った写真（JPEG）の検査と掃除（`photoPlace.ts`・2026-12-26 owner 承認）。
 *
 * **アプリが EXIF を落として送る決まりだが、信じない。** ここで印（マーカー）を1つずつ読み、絵を描くのに要る部分だけで組み直す。
 * 位置、撮影日時、機種（EXIF）、XMP、IPTC、コメント、色の付帯情報、埋め込みの縮小画像、終わりの印の後ろに足された物は全部落ちる。
 * 形が崩れている物、JPEG でない物、大きすぎる物、小さすぎる物は断る（null）。画素は復元しない（描画の道具を足さない）。
 */

import { PHOTO_PLACE_MAX_BYTES, PHOTO_PLACE_MAX_EDGE, PHOTO_PLACE_MIN_EDGE } from "./tripAiConfig";

export type CleanJpeg = { bytes: Uint8Array; width: number; height: number };

const SOI = 0xd8, EOI = 0xd9, SOS = 0xda, DQT = 0xdb, DRI = 0xdd, DHT = 0xc4, APP0 = 0xe0, APP14 = 0xee, APP15 = 0xef, COM = 0xfe;
/** 受け付ける描き方（ふつうの順・拡張・段階的）。ほかの SOF（可逆・算術符号）は断る */
const SOFS = new Set([0xc0, 0xc1, 0xc2]);

/** 残す付帯情報は、色の決め方が変わる Adobe の印（12字）だけ */
const isAdobe = (body: Buffer) => body.length === 12 && body.toString("latin1", 0, 5) === "Adobe";

export function cleanJpeg(raw: Uint8Array): CleanJpeg | null {
    if (raw.length < 4 || raw.length > PHOTO_PLACE_MAX_BYTES) return null;
    const buf = Buffer.from(raw.buffer, raw.byteOffset, raw.length);
    if (buf[0] !== 0xff || buf[1] !== SOI) return null;
    const out: Buffer[] = [buf.subarray(0, 2)];
    let size: { width: number; height: number } | null = null;
    let scans = 0;
    let i = 2;
    while (i + 1 < buf.length) {
        if (buf[i] !== 0xff) return null;
        // 印の前の詰め物（0xFF の続き）は飛ばす
        if (buf[i + 1] === 0xff) { i++; continue; }
        const marker = buf[i + 1];
        if (marker === EOI) {
            if (!size || scans === 0) return null;
            out.push(buf.subarray(i, i + 2));
            // ここで終わる。後ろに足された物（2枚目の画像など）は写さない
            return { bytes: new Uint8Array(Buffer.concat(out)), ...size };
        }
        if (i + 4 > buf.length) return null;
        const len = buf.readUInt16BE(i + 2);
        const end = i + 2 + len;
        if (len < 2 || end > buf.length) return null;
        const segment = buf.subarray(i, end);
        const body = buf.subarray(i + 4, end);
        i = end;

        if (SOFS.has(marker)) {
            if (size || body.length < 6 || body[0] !== 8) return null;
            const height = body.readUInt16BE(1), width = body.readUInt16BE(3), parts = body[5];
            if (parts !== 1 && parts !== 3) return null;
            if (Math.max(width, height) > PHOTO_PLACE_MAX_EDGE || Math.min(width, height) < PHOTO_PLACE_MIN_EDGE) return null;
            size = { width, height };
            out.push(segment);
        } else if (marker === SOS) {
            if (!size) return null;
            scans++;
            // 絵の本体。次の印（0x00・再開の印・詰め物ではない 0xFF）まで
            let j = i;
            for (;;) {
                j = buf.indexOf(0xff, j);
                if (j < 0 || j + 1 >= buf.length) return null;
                const next = buf[j + 1];
                if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) { j += 2; continue; }
                if (next === 0xff) { j++; continue; }
                break;
            }
            out.push(segment, buf.subarray(i, j));
            i = j;
        } else if (marker === DQT || marker === DHT || marker === DRI || (marker === APP14 && isAdobe(body))) {
            out.push(segment);
        } else if (marker === COM || (marker >= APP0 && marker <= APP15)) {
            continue; // EXIF・XMP・IPTC・コメントなど。写さない
        } else {
            return null;
        }
    }
    return null;
}

/** 要求の `image`（base64）を読む。JPEG として使えなければ null */
export function decodeImage(v: unknown): CleanJpeg | null {
    if (typeof v !== "string" || v.length === 0 || v.length > Math.ceil(PHOTO_PLACE_MAX_BYTES / 3) * 4) return null;
    if (v.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(v)) return null;
    return cleanJpeg(Buffer.from(v, "base64"));
}
