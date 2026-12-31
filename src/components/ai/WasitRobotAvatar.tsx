import React, { useId, useState } from "react";

export interface WasitRobotAvatarProps {
  /**
   * "cutout" = background-free 3D-styled white/navy/gold WASIT robot (for floating launcher)
   * "badge"  = circular navy/teal medallion with gold ring (for header button, drawer & chat)
   */
  variant?: "cutout" | "badge";
  /** Enable subtle eye-blink animation (respects prefers-reduced-motion) */
  animated?: boolean;
  /** Visual expression mood for interactive states */
  mood?: "idle" | "hover" | "dragging" | "danger" | "greeting" | "alert";
  /** Which hand raises for alert badge alignment ("left" in RTL, "right" in LTR) */
  alertArmSide?: "left" | "right";
  /** Highlights SLA overdue pressure */
  hasOverdue?: boolean;
  /** Optional custom image URL — automatically falls back to inline SVG on any load/offline error */
  customSrc?: string;
  alt?: string;
  className?: string;
}

/**
 * Self-contained, 100% offline-proof WASIT Smart Assistant Robot Avatar.
 * Renders a crisp 3D-styled white/navy/gold inline SVG matching the official WASIT robot logo
 * with zero external network dependencies. If a custom image URL is ever supplied, an onError
 * fallback immediately swaps to the embedded vector robot so a broken image icon can never appear.
 */
export const WasitRobotAvatar: React.FC<WasitRobotAvatarProps> = ({
  variant = "badge",
  animated,
  mood = "idle",
  alertArmSide = "left",
  hasOverdue = false,
  customSrc,
  alt = "مساعد وسيط الذكي",
  className = "w-8 h-8",
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const rawId = useId();
  const uid = rawId.replace(/[^a-zA-Z0-9_-]/g, "");
  const shouldAnimateEyes = animated ?? variant === "cutout";
  const isDanger = mood === "danger";
  const isGreeting = mood === "greeting";
  const isAlert = mood === "alert";
  const isActiveMood = mood === "hover" || mood === "dragging" || isGreeting || isAlert;
  const raiseLeft = isAlert && alertArmSide === "left";
  const raiseRight = isAlert && alertArmSide === "right";

  if (customSrc && !imgFailed) {
    return (
      <img
        src={customSrc}
        alt={alt}
        draggable={false}
        onError={() => setImgFailed(true)}
        className={className}
      />
    );
  }

  const isBadge = variant === "badge";

  return (
    <svg
      viewBox={isBadge ? "0 0 120 120" : "0 0 120 128"}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={alt}
      className={className}
    >
      <defs>
        {/* Circular medallion background gradient (badge variant) */}
        <linearGradient id={`${uid}-medallion`} x1="14" y1="16" x2="108" y2="108" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#132238" />
          <stop offset="52%" stopColor="#17384F" />
          <stop offset="100%" stopColor="#167D83" />
        </linearGradient>

        {/* Gold accent ring & chest W emblem gradient */}
        <linearGradient id={`${uid}-gold`} x1="42" y1="74" x2="78" y2="104" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F5D37D" />
          <stop offset="45%" stopColor="#D69A36" />
          <stop offset="100%" stopColor="#9A6816" />
        </linearGradient>

        {/* Glossy 3D pearl-white ceramic shell gradient (head & torso) */}
        <radialGradient id={`${uid}-shell`} cx="38%" cy="22%" r="74%" fx="34%" fy="18%">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="55%" stopColor="#F3F6FA" />
          <stop offset="84%" stopColor="#D7DFE8" />
          <stop offset="100%" stopColor="#AEB9C6" />
        </radialGradient>

        {/* Lower torso shading for 3D spherical volume */}
        <radialGradient id={`${uid}-torso`} cx="44%" cy="26%" r="72%">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="58%" stopColor="#ECEFF4" />
          <stop offset="86%" stopColor="#C8D2DE" />
          <stop offset="100%" stopColor="#93A0B0" />
        </radialGradient>

        {/* Brushed metallic silver joints (neck, ear bezels, shoulder sockets) */}
        <linearGradient id={`${uid}-metal`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#E2E8F0" />
          <stop offset="45%" stopColor="#94A3B8" />
          <stop offset="100%" stopColor="#475569" />
        </linearGradient>

        {/* Glossy deep navy-teal obsidian screen visor */}
        <linearGradient id={`${uid}-visor`} x1="28" y1="22" x2="92" y2="66" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#122B3E" />
          <stop offset="38%" stopColor="#0A192A" />
          <stop offset="100%" stopColor="#050B14" />
        </linearGradient>

        {/* Visor curved glass reflection */}
        <linearGradient id={`${uid}-glass`} x1="60" y1="22" x2="88" y2="46" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.34" />
          <stop offset="65%" stopColor="#FFFFFF" stopOpacity="0.06" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>

        {/* Glowing cyan eyes & smile gradient (shifts to warm gold/coral under SLA overdue pressure) */}
        <linearGradient id={`${uid}-cyan`} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor={isDanger ? "#FECACA" : hasOverdue && isAlert ? "#FDE68A" : isActiveMood ? "#E0FBFF" : "#C8F7FF"} />
          <stop offset="55%" stopColor={isDanger ? "#FCA5A5" : hasOverdue && isAlert ? "#F59E0B" : isActiveMood ? "#8EF0FF" : "#7CEBFF"} />
          <stop offset="100%" stopColor={isDanger ? "#F87171" : hasOverdue && isAlert ? "#D97706" : "#35D2F5"} />
        </linearGradient>

        {/* Soft glow filter for robot face expressions */}
        <filter id={`${uid}-glow`} x="-35%" y="-35%" width="170%" height="170%">
          <feGaussianBlur stdDeviation="2.1" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>

        {/* Arm shading */}
        <linearGradient id={`${uid}-arm`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="55%" stopColor="#E2E8F0" />
          <stop offset="100%" stopColor="#94A3B8" />
        </linearGradient>
      </defs>

      {isBadge && (
        <g>
          {/* Outer frosted teal rim */}
          <circle cx="60" cy="60" r="58.5" fill="#D4E8E8" />
          {/* Deep teal border */}
          <circle cx="60" cy="60" r="55.5" fill="#167D83" />
          {/* Navy-to-teal inner medallion */}
          <circle cx="60" cy="60" r="52" fill={`url(#${uid}-medallion)`} />
          {/* Crisp gold inner ring */}
          <circle
            cx="60"
            cy="60"
            r="52"
            stroke={`url(#${uid}-gold)`}
            strokeWidth="1.8"
            fill="none"
          />
        </g>
      )}

      {/* Robot Figure — gently scaled inside circular badge, full bleed in cutout */}
      <g transform={isBadge ? "translate(10.5, 7.5) scale(0.825)" : "translate(0, 2)"}>
        {/* Shoulder sockets */}
        <ellipse cx="29" cy="81" rx="6.5" ry="9" fill={`url(#${uid}-metal)`} />
        <ellipse cx="91" cy="81" rx="6.5" ry="9" fill={`url(#${uid}-metal)`} />

        {/* Left Arm (greets, raises for alert badge, waves on alert, or gently waves continuously) */}
        <g
          className={
            raiseLeft
              ? "wasit-arm-raised-bob-left"
              : raiseRight
                ? "wasit-arm-wave-alert-left"
                : isGreeting
                  ? "wasit-arm-greet-left"
                  : shouldAnimateEyes && !isDanger
                    ? "wasit-arm-idle-left"
                    : undefined
          }
        >
          <g transform={raiseLeft ? "rotate(128 29 81)" : undefined}>
            <path
              d="M27.5 73 C18 76, 8.5 96, 8 110 C7.6 116.5, 13.5 119.5, 18.5 115.5 C25 110, 30 93, 30.5 79 Z"
              fill={`url(#${uid}-arm)`}
              stroke="#94A3B8"
              strokeWidth="0.7"
            />
            <path
              d="M23.5 78 C17.5 84, 13 96, 12.2 106.5"
              stroke="#FFFFFF"
              strokeWidth="2.4"
              strokeLinecap="round"
              opacity="0.75"
            />
          </g>
        </g>

        {/* Right Arm (greets, raises for alert badge, waves on alert, or gently waves continuously) */}
        <g
          className={
            raiseRight
              ? "wasit-arm-raised-bob-right"
              : raiseLeft
                ? "wasit-arm-wave-alert-right"
                : isGreeting
                  ? "wasit-arm-greet-right"
                  : shouldAnimateEyes && !isDanger
                    ? "wasit-arm-idle-right"
                    : undefined
          }
        >
          <g transform={raiseRight ? "rotate(-128 91 81)" : undefined}>
            <path
              d="M92.5 73 C102 76, 111.5 96, 112 110 C112.4 116.5, 106.5 119.5, 101.5 115.5 C95 110, 90 93, 89.5 79 Z"
              fill={`url(#${uid}-arm)`}
              stroke="#94A3B8"
              strokeWidth="0.7"
            />
            <path
              d="M96.5 78 C102.5 84, 107 96, 107.8 106.5"
              stroke="#FFFFFF"
              strokeWidth="2.4"
              strokeLinecap="round"
              opacity="0.75"
            />
          </g>
        </g>

        {/* Torso Body */}
        <path
          d="M60 66 C81 66, 91.5 77, 91 93 C90.4 111, 77 123, 60 123 C43 123, 29.6 111, 29 93 C28.5 77, 39 66, 60 66 Z"
          fill={`url(#${uid}-torso)`}
          stroke="#B4C0CE"
          strokeWidth="0.8"
        />

        {/* Metallic Waist Panel Seam */}
        <path
          d="M30 98.5 L44.5 102 C45.5 102.3, 46 103.1, 46.3 104.6 C46.8 106.5, 48 107.2, 50.2 107.2 L69.8 107.2 C72 107.2, 73.2 106.5, 73.7 104.6 C74 103.1, 74.5 102.3, 75.5 102 L90 98.5"
          stroke="#7C8A9B"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
        <path
          d="M30.5 100 L44.5 103.4 C45.4 103.7, 45.8 104.4, 46.1 105.7 C46.6 107.5, 47.9 108.3, 50.2 108.3 L69.8 108.3 C72.1 108.3, 73.4 107.5, 73.9 105.7 C74.2 104.4, 74.6 103.7, 75.5 103.4 L89.5 100"
          stroke="#FFFFFF"
          strokeWidth="0.9"
          strokeLinecap="round"
          opacity="0.7"
          fill="none"
        />

        {/* Specular highlight on chest */}
        <ellipse cx="44" cy="79" rx="7" ry="11" transform="rotate(-16 44 79)" fill="#FFFFFF" opacity="0.48" />

        {/* Gold Serif "W" WASIT Emblem on Chest */}
        <path
          d="M44.2 80.5 H52.4 L51.4 81.9 L56.1 95.8 L60.3 84.5 L58.4 81.9 L57.4 80.5 H64.8 L63.8 81.9 L68.1 95.8 L72.6 81.9 L71.2 80.5 H76.8 L75.2 82.1 L68.6 101.6 H66.1 L61.4 87.9 L56.5 101.6 H54.1 L46.2 82.1 Z"
          fill={`url(#${uid}-gold)`}
          stroke="#8C5D12"
          strokeWidth="0.45"
          strokeLinejoin="round"
        />

        {/* Metallic Neck Joint */}
        <path
          d="M46.5 63.5 C48.5 72.5, 71.5 72.5, 73.5 63.5 L71 59.5 L49 59.5 Z"
          fill={`url(#${uid}-metal)`}
        />
        <ellipse cx="60" cy="63" rx="12" ry="3.2" fill="#334155" opacity="0.5" />

        {/* Top Head Cap */}
        <path
          d="M47 12.5 C47 9.5, 73 9.5, 73 12.5 L72 15.5 L48 15.5 Z"
          fill={`url(#${uid}-metal)`}
        />
        <ellipse cx="60" cy="11.2" rx="10.5" ry="1.8" fill="#F8FAFC" opacity="0.85" />

        {/* Left & Right Ear Pods with subtle cyan glow edge */}
        <rect x="13" y="29" width="9" height="22" rx="4.5" fill={`url(#${uid}-shell)`} stroke="#94A3B8" strokeWidth="0.8" />
        <path d="M14.2 33.5 C13.2 37, 13.2 43, 14.2 46.5" stroke="#7CEBFF" strokeWidth="1.6" strokeLinecap="round" opacity="0.85" />
        <rect x="18.5" y="28.5" width="3.5" height="23" rx="1.75" fill={`url(#${uid}-metal)`} />

        <rect x="98" y="29" width="9" height="22" rx="4.5" fill={`url(#${uid}-shell)`} stroke="#94A3B8" strokeWidth="0.8" />
        <path d="M105.8 33.5 C106.8 37, 106.8 43, 105.8 46.5" stroke="#7CEBFF" strokeWidth="1.6" strokeLinecap="round" opacity="0.85" />
        <rect x="98" y="28.5" width="3.5" height="23" rx="1.75" fill={`url(#${uid}-metal)`} />

        {/* Head Capsule Shell */}
        <rect
          x="19.5"
          y="13"
          width="81"
          height="52.5"
          rx="25"
          fill={`url(#${uid}-shell)`}
          stroke="#B8C4D1"
          strokeWidth="0.9"
        />

        {/* Top-left glossy ceramic highlight on head */}
        <path
          d="M32 19 C43 15.2, 68 15.2, 84 19.2"
          stroke="#FFFFFF"
          strokeWidth="3.2"
          strokeLinecap="round"
          opacity="0.85"
        />

        {/* Visor Metallic Bezel with subtle deep-teal inner rim */}
        <rect
          x="24.5"
          y="20.5"
          width="71"
          height="39"
          rx="18.5"
          fill="#16293B"
          stroke="#CBD5E1"
          strokeWidth="1.2"
        />

        {/* Dark Navy / Deep Teal Visor Screen */}
        <rect
          x="26.2"
          y="22"
          width="67.6"
          height="36"
          rx="17"
          fill={`url(#${uid}-visor)`}
          stroke={isDanger ? "#EF4444" : "#167D83"}
          strokeOpacity={isDanger ? "0.65" : "0.45"}
          strokeWidth="0.9"
        />

        {/* Subtle curved glass sheen on upper right of visor */}
        <path
          d="M52 23.2 H78 C86 23.2, 92 28.5, 92.2 35.8 C82 37.5, 68 33.5, 52 23.2 Z"
          fill={`url(#${uid}-glass)`}
        />

        {/* Glowing Friendly Cyan Eyes (Blinking) & Smile */}
        <g filter={`url(#${uid}-glow)`}>
          {/* Left Happy Eye */}
          <path
            className={shouldAnimateEyes ? "wasit-robot-eye" : undefined}
            d="M38.8 41.2 C38.8 35.2, 49.4 35.2, 49.4 41.2 C49.4 42.3, 48.2 42.6, 46.8 42.2 C45 41.7, 43.2 41.7, 41.4 42.2 C40 42.6, 38.8 42.3, 38.8 41.2 Z"
            fill={`url(#${uid}-cyan)`}
          />
          {/* Right Happy Eye */}
          <path
            className={shouldAnimateEyes ? "wasit-robot-eye" : undefined}
            d="M70.6 41.2 C70.6 35.2, 81.2 35.2, 81.2 41.2 C81.2 42.3, 80 42.6, 78.6 42.2 C76.8 41.7, 75 41.7, 73.2 42.2 C71.8 42.6, 70.6 42.3, 70.6 41.2 Z"
            fill={`url(#${uid}-cyan)`}
          />
          {/* Friendly Glowing Smile (or subtle neutral expression on trash danger) */}
          {isDanger ? (
            <path
              d="M55 49.5 C57.5 47.6, 62.5 47.6, 65 49.5"
              stroke={`url(#${uid}-cyan)`}
              strokeWidth="2.4"
              strokeLinecap="round"
              fill="none"
            />
          ) : (
            <path
              d="M54.6 46.8 C54.6 46.1, 55.3 45.8, 56.4 46 C58.8 46.4, 61.2 46.4, 63.6 46 C64.7 45.8, 65.4 46.1, 65.4 46.8 C65.4 50.6, 63 52.8, 60 52.8 C57 52.8, 54.6 50.6, 54.6 46.8 Z"
              fill={`url(#${uid}-cyan)`}
            />
          )}
        </g>
      </g>
    </svg>
  );
};
