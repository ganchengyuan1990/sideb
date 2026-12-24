import type { PressRequest, PressResult } from "../shared/press";

export async function pressVinyl(payload: PressRequest): Promise<PressResult> {
  const response = await fetch("/api/press", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  const data = (await response.json().catch(() => null)) as
    | (PressResult & { error?: string })
    | { error?: string }
    | null;

  if (!response.ok || !data || !("persona_title" in data)) {
    const message = data && "error" in data && data.error ? data.error : "Press failed";
    throw new Error(message);
  }

  return data;
}
