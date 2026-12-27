import React from "react";
import { breakable } from "./SpotList";

/** 場所の名前。長くて折れるときは、かっこの中で切らずに、かっこの前で折る（「高屋神社 本宮 / （天空の鳥居）」・板 Saved_spots_pc） */
export default function PlaceName({ name }: { name: string }) {
    const at = name.indexOf("（");
    if (at <= 0) return <>{breakable(name)}</>;
    return <>{breakable(name.slice(0, at))}<span className="inline-block">{name.slice(at)}</span></>;
}
