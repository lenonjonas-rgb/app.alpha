import { describe, expect, it } from "vitest";
import { detectEquipmentCategory } from "./equipmentCategories";
import { demoDatabase, validateDatabase } from "./domain";

describe("categoria automática de equipamentos", () => {
  it.each([
    ["45-Degree Leg Press", "Musculacao"],
    ["90-Degree Bench (Banco 90°)", "Musculacao"],
    ["Abdominal Crunch (Abdominal Crunch)", "Musculacao"],
    ["Abductor Cadeira Abdutora Sentada/em Pé", "Musculacao"],
    ["ADUTOR/ABDUTOR NEW IDEA - ADAB - MOVEMENT", "Musculacao"],
    ["Back Extension", "Musculacao"],
    ["Prensa de piernas 45°", "Musculacao"],
    ["Beinpresse", "Musculacao"],
    ["Remo sentado", "Musculacao"],
    ["Rack de halteres", "Musculacao"],
    ["Esteira ergométrica", "Cardio"],
    ["Treadmill T5", "Cardio"],
    ["Cinta de correr", "Cardio"],
    ["Bicicleta spinning", "Cardio"],
    ["Elíptico / Crosstrainer", "Cardio"],
    ["Rowing machine", "Cardio"],
    ["Laufband", "Cardio"],
    ["Halteres emborrachados 10 kg", "Acessorios"],
    ["Mancuernas hexagonales", "Acessorios"],
    ["Kettlebell 16kg", "Acessorios"],
    ["Medicine ball", "Acessorios"],
    ["Linha premium X200", ""],
  ])("%s → %s", (name, category) => {
    expect(detectEquipmentCategory(name)).toBe(category);
  });

  it("classifica ao carregar os equipamentos já cadastrados sem categoria, sem trocar as escolhidas", () => {
    const data = demoDatabase();
    const brandId = data.equipmentBrands[0]?.id ?? "brand";
    const base = { brandId, notes: "", archived: false, line: "" };
    const loaded = validateDatabase({
      ...data,
      equipmentBrands: data.equipmentBrands.length ? data.equipmentBrands : [{ id: brandId, name: "Marca", archived: false }],
      equipmentModels: [
        { ...base, id: "a", name: "45-Degree Leg Press", category: "" },
        { ...base, id: "b", name: "Esteira", category: "Outros" },
        { ...base, id: "c", name: "Linha X200", category: "" },
      ],
    });
    expect(loaded.equipmentModels.map((model) => model.category)).toEqual(["Musculacao", "Outros", ""]);
  });
});
