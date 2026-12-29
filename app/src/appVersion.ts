const entryPattern = /\/assets\/index-[\w-]+\.js/;

/** Script principal publicado no index.html informado (o nome muda a cada build). */
export function publishedEntry(html: string): string {
  return entryPattern.exec(html)?.[0] ?? "";
}

function runningEntry(): string {
  const scripts = [...document.querySelectorAll<HTMLScriptElement>("script[type=module][src]")];
  return scripts.map((script) => publishedEntry(script.src)).find(Boolean) ?? "";
}

/**
 * Indica se o servidor já publica outra versão do sistema. Abas abertas antes de um deploy continuam
 * com o código antigo na memória e podem recusar dados gravados pela versão nova.
 */
export async function newVersionAvailable(): Promise<boolean> {
  const running = runningEntry();
  if (!running || location.protocol === "file:") return false;
  try {
    const response = await fetch(`${location.origin}/?version-check=${Date.now()}`, { cache: "no-store" });
    if (!response.ok) return false;
    const published = publishedEntry(await response.text());
    return Boolean(published) && published !== running;
  } catch {
    return false;
  }
}
