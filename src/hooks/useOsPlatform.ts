import { useEffect, useState } from "react";

export type OsPlatform = "mac" | "windows" | "linux" | "mobile";

export function detectOsPlatform(): OsPlatform {
  if (typeof navigator === "undefined" || typeof window === "undefined") {
    return "windows";
  }
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const ua = (navigator.userAgent || "").toLowerCase();
  const platform = (nav.userAgentData?.platform || navigator.platform || "").toLowerCase();
  const isTouchOnly =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(pointer: coarse)").matches &&
    window.innerWidth < 768;

  if (isTouchOnly || /android|iphone|ipad|ipod|mobile/.test(ua)) {
    return "mobile";
  }
  if (/mac|darwin/.test(platform) || /macintosh|mac os x/.test(ua)) {
    return "mac";
  }
  if (/linux|x11/.test(platform) || /linux/.test(ua)) {
    return "linux";
  }
  return "windows";
}

export function formatShortcutHint(index1Based: number, platform: OsPlatform): string {
  if (platform === "mobile") return "";
  if (platform === "mac") return `⌥${index1Based}`;
  return `Alt+${index1Based}`;
}

export function useOsPlatform(): {
  platform: OsPlatform;
  isMac: boolean;
  isMobile: boolean;
  formatShortcut: (index1Based: number) => string;
} {
  const [platform, setPlatform] = useState<OsPlatform>(() => detectOsPlatform());

  useEffect(() => {
    const update = () => setPlatform(detectOsPlatform());
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  return {
    platform,
    isMac: platform === "mac",
    isMobile: platform === "mobile",
    formatShortcut: (idx: number) => formatShortcutHint(idx, platform),
  };
}

