import React, { useEffect, useRef } from "react";

interface SmartOtpInputProps {
  value: string;
  onChange: (value: string) => void;
  onComplete?: (code: string) => void;
  disabled?: boolean;
  autoFocus?: boolean;
  hasError?: boolean;
}

export function normalizeOtpDigitsClient(raw: string): string {
  return String(raw || "")
    .replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (c) => String(c.charCodeAt(0) - 0x06f0))
    .replace(/\D/g, "");
}

export function SmartOtpInput({
  value,
  onChange,
  onComplete,
  disabled = false,
  autoFocus = true,
  hasError = false,
}: SmartOtpInputProps) {
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const lastCompletedRef = useRef<string>("");
  const digits = normalizeOtpDigitsClient(value).slice(0, 6);

  useEffect(() => {
    if (autoFocus && !disabled) {
      const timer = window.setTimeout(() => {
        const focusIdx = Math.min(digits.length, 5);
        inputRefs.current[focusIdx]?.focus();
      }, 40);
      return () => window.clearTimeout(timer);
    }
  }, [autoFocus, disabled]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (digits.length < 6) {
      lastCompletedRef.current = "";
    }
  }, [digits]);

  const commitDigits = (nextRaw: string, focusIndex?: number) => {
    const clean = normalizeOtpDigitsClient(nextRaw).slice(0, 6);
    onChange(clean);
    if (typeof focusIndex === "number") {
      const clamped = Math.max(0, Math.min(5, focusIndex));
      inputRefs.current[clamped]?.focus();
    }
    if (clean.length === 6 && onComplete && lastCompletedRef.current !== clean) {
      lastCompletedRef.current = clean;
      onComplete(clean);
    }
  };

  const handleBoxChange = (idx: number, rawChar: string) => {
    if (disabled) return;
    const clean = normalizeOtpDigitsClient(rawChar);
    if (!clean) {
      // Deletion / clearing
      const arr = digits.split("");
      arr[idx] = "";
      commitDigits(arr.join(""));
      return;
    }

    // Handle multi-digit paste / mobile SMS autofill inside onChange
    if (clean.length > 1) {
      const combined = (digits.slice(0, idx) + clean).slice(0, 6);
      commitDigits(combined, Math.min(5, combined.length));
      return;
    }

    const arr = Array.from({ length: 6 }, (_, i) => digits[i] || "");
    arr[idx] = clean[0];
    const nextStr = arr.join("").slice(0, 6);
    commitDigits(nextStr, idx < 5 ? idx + 1 : 5);
  };

  const handleBoxKeyDown = (idx: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (disabled) return;
    if (e.key === "Backspace") {
      e.preventDefault();
      const arr = Array.from({ length: 6 }, (_, i) => digits[i] || "");
      if (arr[idx]) {
        arr[idx] = "";
        commitDigits(arr.join(""), idx);
      } else if (idx > 0) {
        arr[idx - 1] = "";
        commitDigits(arr.join(""), idx - 1);
      }
      return;
    }
    if (e.key === "ArrowLeft" && idx > 0) {
      e.preventDefault();
      inputRefs.current[idx - 1]?.focus();
      return;
    }
    if (e.key === "ArrowRight" && idx < 5) {
      e.preventDefault();
      inputRefs.current[idx + 1]?.focus();
      return;
    }
  };

  const handlePaste = (idx: number, e: React.ClipboardEvent<HTMLInputElement>) => {
    if (disabled) return;
    const text = e.clipboardData?.getData("text") || "";
    const pastedDigits = normalizeOtpDigitsClient(text);
    if (!pastedDigits) return;
    e.preventDefault();
    const targetDigits =
      pastedDigits.length >= 6
        ? pastedDigits.slice(0, 6)
        : (digits.slice(0, idx) + pastedDigits).slice(0, 6);
    commitDigits(targetDigits, Math.min(5, targetDigits.length - 1));
  };

  return (
    <div dir="ltr" className="grid grid-cols-6 gap-2 sm:gap-2.5 max-w-[340px] mx-auto">
      {Array.from({ length: 6 }, (_, idx) => {
        const char = digits[idx] || "";
        return (
          <input
            key={idx}
            ref={(el) => {
              inputRefs.current[idx] = el;
            }}
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete={idx === 0 ? "one-time-code" : "off"}
            maxLength={6}
            disabled={disabled}
            value={char}
            aria-label={`OTP digit ${idx + 1}`}
            onChange={(e) => handleBoxChange(idx, e.target.value)}
            onKeyDown={(e) => handleBoxKeyDown(idx, e)}
            onPaste={(e) => handlePaste(idx, e)}
            onFocus={(e) => e.currentTarget.select()}
            className={`h-12 sm:h-13 w-full text-center font-mono text-xl font-bold rounded-xl border-2 transition-all outline-none select-all ${
              disabled
                ? "bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed"
                : hasError
                  ? "bg-rose-50/40 text-rose-900 border-rose-400 focus:border-rose-500 focus:ring-4 focus:ring-rose-500/15"
                  : char
                    ? "bg-[#F0F8F8] text-[#0F2933] border-[#167D83] focus:ring-4 focus:ring-[#167D83]/15"
                    : "bg-white text-[#17243A] border-slate-200 hover:border-slate-300 focus:border-[#167D83] focus:ring-4 focus:ring-[#167D83]/15"
            }`}
          />
        );
      })}
    </div>
  );
}
