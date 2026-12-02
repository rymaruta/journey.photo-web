/**
 * 回線のまとまり。IPv4 はそのまま、**IPv6 は先頭の /64 にまとめる**（2026-11-11 確かめ役の指摘 B3）。
 * IPv6 は1つの回線（家・携帯の1台）に /64 がまるごと配られ、下の 64 ビットは端末が自由に替えられる——
 * そのまま数えると、アドレスを替えるだけで回線の上限を越えられる
 */
export function ipBucket(ip: string): string {
    const v = ip.trim().toLowerCase();
    if (!v.includes(":")) return v;
    // "::ffff:1.2.3.4"（IPv4 を IPv6 で書いた形）は IPv4 として数える
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v);
    if (mapped) return mapped[1];
    const [head, tail = ""] = v.split("::");
    const left = head ? head.split(":") : [];
    const right = tail ? tail.split(":") : [];
    const fill = v.includes("::") ? Array(Math.max(0, 8 - left.length - right.length)).fill("0") : [];
    const groups = [...left, ...fill, ...right].map((g) => (parseInt(g || "0", 16) || 0).toString(16));
    return `${groups.slice(0, 4).join(":")}::/64`;
}
