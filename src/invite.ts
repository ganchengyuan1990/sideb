import { decodeInvite, encodeInvite, type SplitInviteV1 } from "../shared/split";

export type InviteRoute =
  | { kind: "home" }
  | { kind: "invite"; payloadA: string; inviteA: SplitInviteV1 }
  | { kind: "split"; payloadA: string; payloadB: string; inviteA: SplitInviteV1; inviteB: SplitInviteV1 }
  | { kind: "invalid" };

export function readHashParams(hash = window.location.hash): URLSearchParams {
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  return new URLSearchParams(raw);
}

export function parseInviteRoute(hash = window.location.hash): InviteRoute {
  const params = readHashParams(hash);
  const payloadAB = params.get("ab");
  const payloadB = params.get("b");
  const payloadA = params.get("a");

  if (payloadAB || payloadB) {
    if (!payloadAB || !payloadB) return { kind: "invalid" };
    const inviteA = decodeInvite(payloadAB);
    const inviteB = decodeInvite(payloadB);
    if (!inviteA || !inviteB) return { kind: "invalid" };
    return { kind: "split", payloadA: payloadAB, payloadB, inviteA, inviteB };
  }

  if (payloadA) {
    const inviteA = decodeInvite(payloadA);
    if (!inviteA) return { kind: "invalid" };
    return { kind: "invite", payloadA, inviteA };
  }

  if (hash && hash !== "#" && hash !== "") return { kind: "invalid" };
  return { kind: "home" };
}

export function inviteHash(payloadA: string): string {
  return `#a=${payloadA}`;
}

export function splitResultHash(payloadA: string, payloadB: string): string {
  return `#ab=${payloadA}&b=${payloadB}`;
}

export function absoluteHashUrl(hash: string): string {
  const normalized = hash.startsWith("#") ? hash : `#${hash}`;
  return `${window.location.origin}${window.location.pathname}${normalized}`;
}

export function inviteUrl(invite: SplitInviteV1): string {
  return absoluteHashUrl(inviteHash(encodeInvite(invite)));
}

export function splitResultUrl(inviteA: SplitInviteV1, inviteB: SplitInviteV1): string {
  return absoluteHashUrl(splitResultHash(encodeInvite(inviteA), encodeInvite(inviteB)));
}

export function setHash(hash: string, mode: "push" | "replace" = "push"): void {
  const next = hash.startsWith("#") || hash === "" ? hash : `#${hash}`;
  const url = `${window.location.pathname}${window.location.search}${next}`;
  if (mode === "replace") {
    window.history.replaceState(null, "", url);
  } else if (`${window.location.pathname}${window.location.search}${window.location.hash}` !== url) {
    window.history.pushState(null, "", url);
  }
  window.dispatchEvent(new HashChangeEvent("hashchange"));
}

export function clearHash(mode: "push" | "replace" = "replace"): void {
  setHash("", mode);
}

export function subscribeHash(listener: () => void): () => void {
  window.addEventListener("hashchange", listener);
  window.addEventListener("popstate", listener);
  return () => {
    window.removeEventListener("hashchange", listener);
    window.removeEventListener("popstate", listener);
  };
}

export async function copyText(value: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // Fall through to the older execCommand path.
  }

  try {
    const field = document.createElement("textarea");
    field.value = value;
    field.setAttribute("readonly", "true");
    field.style.position = "fixed";
    field.style.left = "-9999px";
    document.body.append(field);
    field.select();
    const ok = document.execCommand("copy");
    field.remove();
    return ok;
  } catch {
    return false;
  }
}

export async function shareOrCopy(options: {
  url: string;
  title: string;
  text: string;
}): Promise<"shared" | "copied" | "failed"> {
  if (typeof navigator.share === "function") {
    try {
      await navigator.share({
        title: options.title,
        text: options.text,
        url: options.url,
      });
      return "shared";
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return "failed";
    }
  }

  return (await copyText(options.url)) ? "copied" : "failed";
}
