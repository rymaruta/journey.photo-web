import React from "react";

/** 入り切りの切り替え（板 `.toggle`: 51x31、入りは真鍮の深い塗り）。押せる所は高さ 44 */
export default function ToggleSwitch({ on, label, labelledBy, describedBy, disabled, onToggle, testId }: {
    on: boolean;
    label?: string;
    labelledBy?: string;
    describedBy?: string;
    disabled?: boolean;
    onToggle: () => void;
    testId?: string;
}) {
    return (
        <button
            type="button"
            role="switch"
            aria-checked={on}
            aria-label={label}
            aria-labelledby={labelledBy}
            aria-describedby={describedBy}
            disabled={disabled}
            onClick={onToggle}
            data-testid={testId}
            className="flex-shrink-0 flex items-center rounded-full disabled:opacity-60 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
            style={{ width: "51px", minHeight: "44px", touchAction: "manipulation" }}
        >
            <span aria-hidden="true" className={`relative block rounded-full transition-colors ${on ? "bg-accent-deep" : "bg-white/20"}`} style={{ width: "51px", height: "31px" }}>
                <span
                    className="absolute rounded-full bg-white transition-transform"
                    style={{
                        width: "27px", height: "27px", top: "2px", left: "2px",
                        boxShadow: "0 1px 3px rgba(0,0,0,0.4)",
                        transform: on ? "translateX(20px)" : "translateX(0)",
                    }}
                />
            </span>
        </button>
    );
}
