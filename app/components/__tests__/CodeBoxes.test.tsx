import React, { useState } from "react";
import { describe, it, expect } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import CodeBoxes from "../CodeBoxes";

/** 断られた6桁が入ったまま。打つと断りは消える（登録とパスワードの再設定の画面と同じ） */
function Refused() {
    const [value, setValue] = useState("123456");
    const [wrong, setWrong] = useState(true);
    return <CodeBoxes aria-label="確認コード" aria-invalid={wrong} value={value} onValue={(v) => { setValue(v); setWrong(false); }} />;
}

describe("確認コードの箱: 日本語入力の変換中", () => {
    it("断られた後に変換を挟んで打っても、その1字から打ち直す", () => {
        render(<Refused />);
        const input = screen.getByLabelText("確認コード") as HTMLInputElement;
        fireEvent.compositionStart(input);
        fireEvent.input(input, { target: { value: "123456７" }, isComposing: true });
        fireEvent.compositionEnd(input);
        expect(input.value).toBe("7");
    });
});
