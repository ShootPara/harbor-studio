import info from "virtual:openbone-about";
import { createSignal } from "solid-js";

import { toast } from "./state.ts";




export interface UpdateInfo {
  version: string;
  /** Release page. */
  page: string;
  /** Installer for this system, when the release has one. */
  download: { name: string; url: string } | null;
  notes: string;
}

const [available] = createSignal<UpdateInfo | null>(null);
const [checking] = createSignal(false);
export { available as updateAvailable, checking as checkingForUpdates };

export const currentVersion = () => info.version;

/** Compare dotted versions ("0.3.0" < "0.10.0"); a pre-release ("1.0.0-beta") sorts before its release. */
export function compareVersions(a: string, b: string): number {
  const parse = (v: string) => {
    const [main, pre] = v.replace(/^v/, "").split("-", 2);
    return { nums: main.split(".").map((n) => parseInt(n, 10) || 0), pre: pre ?? null };
  };
  const x = parse(a);
  const y = parse(b);
  for (let i = 0; i < Math.max(x.nums.length, y.nums.length); i++) {
    const d = (x.nums[i] ?? 0) - (y.nums[i] ?? 0);
    if (d) return Math.sign(d);
  }
  if (x.pre === y.pre) return 0;
  if (x.pre === null) return 1;
  if (y.pre === null) return -1;
  return x.pre < y.pre ? -1 : 1;
}

type Os = "windows" | "mac" | "linux" | "other";
export function detectOs(ua = typeof navigator === "undefined" ? "" : navigator.userAgent): Os {
  if (/Windows/i.test(ua)) return "windows";
  if (/Mac OS X|Macintosh/i.test(ua)) return "mac";
  if (/Linux|X11/i.test(ua) && !/Android/i.test(ua)) return "linux";
  return "other";
}

/** The installer asset for a system, by the names the release workflow gives them. */
export function pickInstaller(assets: { name: string; browser_download_url: string }[], os: Os): { name: string; url: string } | null {
  const order: Record<Os, RegExp[]> = {
    windows: [/x64-setup\.exe$/i, /\.msi$/i, /\.exe$/i],
    mac: [/\.dmg$/i],
    linux: [/\.AppImage$/i, /\.deb$/i, /\.rpm$/i],
    other: [],
  };
  for (const re of order[os]) {
    const a = assets.find((x) => re.test(x.name));
    if (a) return { name: a.name, url: a.browser_download_url };
  }
  return null;
}


export async function installUpdate(_u?:UpdateInfo|null) {toast("Use the Harbor Studio installer to update.")}
export async function checkForUpdates(manual=false):Promise<UpdateInfo|null>{if(manual)await installUpdate();return null}
export function scheduleUpdateCheck() {}
