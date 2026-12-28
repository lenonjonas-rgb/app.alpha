import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { demoDatabase } from "./domain";
import { EditorModal } from "./Forms";
import { serviceRequestOrderDraft } from "./serviceRequests";

describe("Gerar OS a partir do chamado", () => {
  it("abre a Nova OS preenchida com o chamado para completar data, técnico e observações", () => {
    const data = demoDatabase();
    const equipment = data.equipment.find((item) => item.clientId && !item.unlinked)!;
    const draft = serviceRequestOrderDraft(data, {
      id: "6b0f9c1e-1111-4222-8333-444455556666", number: 7, clientId: equipment.clientId, equipmentId: equipment.id,
      equipmentName: equipment.name, description: "Esteira desligando sozinha.", requesterName: "Recepção", photoCount: 0,
      status: "Aberto", orderId: null, response: "", createdAt: "2026-01-01T10:00:00Z", updatedAt: "2026-01-01T10:00:00Z", finishedAt: null,
    });
    const html = renderToStaticMarkup(<EditorModal data={data} commit={() => {}} draftScope="" onClose={() => {}} onSuccess={() => {}}
      editor={{ kind: "order", clientId: draft.clientId, equipmentId: draft.equipmentId,
        serviceRequest: { id: draft.id, title: draft.title, notes: draft.notes, photoCount: 0 } }} />);
    expect(html).toContain("ordem de serviço");
    expect(html).toContain("Chamado CH-0007");
    expect(html).toContain("Esteira desligando sozinha.");
    expect(html).toContain('name="date"');
  });
});
