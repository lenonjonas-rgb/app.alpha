import { describe, expect, it } from "vitest";
import { publishedEntry } from "./appVersion";

describe("versão publicada", () => {
  it("lê o script principal do index.html gerado pelo build", () => {
    expect(publishedEntry('<script type="module" crossorigin src="/assets/index-Dzk8KBTh.js"></script>'))
      .toBe("/assets/index-Dzk8KBTh.js");
    expect(publishedEntry('<script type="module" src="/src/main.tsx"></script>')).toBe("");
  });
});
