import React, { useState } from "react";

export type WasitBrandLogoSize = "sm" | "md" | "lg" | "hero";

export interface WasitBrandLogoProps {
  size?: WasitBrandLogoSize;
  variant?: "dark" | "light" | "monogram";
  animated?: boolean;
  interactive?: boolean;
  showSubtitle?: boolean;
  subtitleAr?: string;
  subtitleEn?: string;
  title?: string;
  logoUrl?: string | null;
  className?: string;
  onClick?: () => void;
}

const SIZE_MAP: Record<WasitBrandLogoSize, { box: string; text: string; img: string; sub: string }> = {
  sm: { box: "w-10 h-10 rounded-xl", text: "text-lg", img: "h-9", sub: "text-[10px]" },
  md: { box: "w-12 h-12 rounded-xl", text: "text-xl", img: "h-12", sub: "text-[11px]" },
  lg: { box: "w-16 h-16 rounded-2xl", text: "text-2xl", img: "h-16", sub: "text-xs" },
  hero: { box: "w-20 h-20 rounded-2xl", text: "text-3xl", img: "h-20 sm:h-24", sub: "text-xs sm:text-sm" },
};

export function WasitBrandLogo({
  size = "md",
  variant = "dark",
  animated = true,
  interactive = true,
  showSubtitle = false,
  subtitleAr = "وسيط التعاون للاستقدام",
  subtitleEn = "WASIT Al-Taawun Recruitment",
  title = "وسيط التعاون",
  logoUrl,
  className = "",
  onClick,
}: WasitBrandLogoProps) {
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 });
  const dims = SIZE_MAP[size];

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!interactive) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / Math.max(1, rect.width) - 0.5;
    const py = (e.clientY - rect.top) / Math.max(1, rect.height) - 0.5;
    setTilt({ rx: Math.round(-py * 10), ry: Math.round(px * 10) });
  };

  const resetTilt = () => {
    if (tilt.rx !== 0 || tilt.ry !== 0) setTilt({ rx: 0, ry: 0 });
  };

  const customOrLightSrc =
    logoUrl ||
    (variant === "light" ? "/brand/wasit/wasit-logo-light.png" : "/brand/wasit/wasit-logo-dark.png");

  return (
    <div
      onMouseMove={handleMouseMove}
      onMouseLeave={resetTilt}
      onClick={onClick}
      style={
        interactive
          ? {
              transform: `perspective(600px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
              transition: "transform 180ms cubic-bezier(0.16, 1, 0.3, 1)",
            }
          : undefined
      }
      className={`inline-flex flex-col items-center justify-center select-none ${
        interactive ? "cursor-pointer active:scale-95" : ""
      } ${className}`}
    >
      {variant === "monogram" ? (
        <div
          className={`relative overflow-hidden ${dims.box} bg-gradient-to-br from-[#0F2933] via-[#0F766E]/35 to-[#C9A227]/25 border border-[#C9A227]/55 flex items-center justify-center shadow-md ${
            animated ? "wasit-logo-shimmer" : ""
          }`}
          aria-label={title}
        >
          <span
            className={`${dims.text} font-black tracking-tight text-[#C9A227] leading-none font-[var(--font-latin)] drop-shadow-sm`}
          >
            W
          </span>
        </div>
      ) : (
        <div
          className={`relative overflow-hidden rounded-xl px-2 py-1 ${
            animated ? "wasit-logo-shimmer" : ""
          }`}
        >
          {variant === "light" && !logoUrl ? (
            <>
              <img
                src="/brand/wasit/wasit-logo-light.png"
                alt={title}
                className={`${dims.img} w-auto object-contain mx-auto drop-shadow-sm dark:hidden`}
              />
              <img
                src="/brand/wasit/wasit-logo-dark.png"
                alt={title}
                className={`${dims.img} w-auto object-contain mx-auto drop-shadow-sm hidden dark:block`}
              />
            </>
          ) : (
            <img
              src={customOrLightSrc}
              alt={title}
              className={`${dims.img} w-auto object-contain mx-auto drop-shadow-sm`}
            />
          )}
        </div>
      )}

      {showSubtitle && (
        <div className="mt-1.5 text-center leading-tight">
          <div
            className={`${dims.sub} font-extrabold ${
              variant === "light" ? "text-[#0F2933]" : "text-slate-100"
            }`}
          >
            {subtitleAr}
          </div>
          <div
            className="text-[10px] font-semibold tracking-wider text-[#C9A227] uppercase"
            dir="ltr"
          >
            {subtitleEn}
          </div>
        </div>
      )}
    </div>
  );
}

