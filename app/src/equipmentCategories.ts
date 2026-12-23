export const equipmentCategories = [
  { value: "Cardio", label: "Cardio" },
  { value: "Musculacao", label: "Musculação" },
  { value: "Acessorios", label: "Acessórios" },
  { value: "Outros", label: "Outros" },
];

// Keywords match the start of a word (so "abdut" covers abdutora/abdutor); "=" requires the whole word.
// Order is the tie-break: strength terms win over generic cardio/accessory words ("Remo sentado", "Rack de halteres").
const rules: { category: string; keywords: string[] }[] = [
  {
    category: "Musculacao",
    keywords: [
      "press", "prens", "supino", "bench", "banc", "panca", "=bank", "extensor", "extension", "extensi", "estensi",
      "flexor", "flexao", "curl", "crunch", "abdomin", "abdut", "adut", "abduct", "adduct", "glute", "glut", "hip thrust",
      "hack", "smith", "rack", "squat", "agach", "sentadill", "crossover", "cross over", "polia", "pulley", "polea",
      "puleggia", "pulldown", "pull down", "puxador", "jalon", "=lat", "=row", "remada", "remo sentado", "pec deck",
      "peck deck", "voador", "=fly", "butterfly", "deltoid", "desenvolv", "shoulder", "ombro", "hombro", "spalle",
      "tricep", "bicep", "panturrilh", "calf", "gemel", "pantorrill", "graviton", "paralel", "=dip", "multiestac",
      "multi estac", "multi station", "multiestacion", "estacao", "station", "torre", "gaiola", "cage", "chest", "peit",
      "pecho", "pett", "dorsal", "lombar", "lumbar", "=leg", "perna", "piern", "=gambe", "bein", "sentad", "seated",
      "plate loaded", "barra fixa", "pull up", "chin up", "muscul", "strength", "kraft", "forza", "fuerza",
    ],
  },
  {
    category: "Cardio",
    keywords: [
      "esteira", "treadmill", "laufband", "tapis de course", "cinta de correr", "caminadora", "tapis roulant", "bike",
      "bicicl", "bicycle", "cicloergometr", "ergometr", "spinning", "=velo", "fahrrad", "elipt", "ellipt", "ellips",
      "crosstrainer", "cross trainer", "escada", "escalador", "stair", "stepper", "climber", "=remo", "remo seco",
      "remoergometr", "rower", "rowing", "rudergerat", "rameur", "vogatore", "skierg", "ski erg", "cardio", "aerobic",
      "aerobi", "transport",
    ],
  },
  {
    category: "Acessorios",
    keywords: [
      "halter", "dumbbell", "mancuern", "manubri", "hantel", "kettlebell", "anilh", "=plate", "=plates", "=disco",
      "=discos", "=disc", "barra", "barbell", "colchonet", "tapete", "=mat", "esterill", "tappetin", "matte", "=bola",
      "=bolas", "ball", "pelota", "palla", "=balle", "faixa", "elastic", "band", "corda", "rope", "cuerda", "=corde",
      "caneleir", "tornozeleir", "ankle", "tobiller", "foam roller", "rolo", "rodillo", "rullo", "=trx", "suspens",
      "luva", "glove", "guante", "cinto", "=step", "acessori", "accessor", "accesori",
    ],
  },
];

const normalize = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const compiled = rules.map((rule) => ({
  category: rule.category,
  keywords: rule.keywords.map((keyword) => keyword.startsWith("=") ? ` ${normalize(keyword.slice(1))} ` : ` ${normalize(keyword)}`),
}));

/** Suggests a generalized category from the equipment name, in Portuguese, English, Spanish, Italian, German or French. */
export function detectEquipmentCategory(name: string): string {
  const text = ` ${normalize(name)} `;
  let best = "", score = 0;
  for (const rule of compiled) {
    const count = rule.keywords.filter((keyword) => text.includes(keyword)).length;
    if (count > score) { best = rule.category; score = count; }
  }
  return best;
}
