import { z } from "zod";

type Base = { key: string; label: string; applied?: string };
export type PreferenceField =
  | (Base & { type: "toggle"; default?: boolean })
  | (Base & { type: "text" | "textarea" | "number"; default?: string; placeholder?: string })
  | (Base & { type: "select"; options: string[]; default?: string });
export type PreferenceSection = { title: string; fields: PreferenceField[] };
export type PreferencePanel = { id: string; title: string; description?: string; sections: PreferenceSection[] };
export type PreferenceLink = { label: string; target?: string };
export type PreferenceCategory = { id: string; label: string; panels: PreferencePanel[]; links: PreferenceLink[] };

const toggle = (key: string, label: string, applied?: string, value = false): PreferenceField =>
  ({ key, label, type: "toggle", default: value, ...(applied ? { applied } : {}) });
const text = (key: string, label: string, applied?: string): PreferenceField =>
  ({ key, label, type: "text", ...(applied ? { applied } : {}) });
const number = (key: string, label: string, value = "", applied?: string): PreferenceField =>
  ({ key, label, type: "number", default: value, ...(applied ? { applied } : {}) });
const area = (key: string, label: string, applied?: string, placeholder?: string): PreferenceField =>
  ({ key, label, type: "textarea", ...(applied ? { applied } : {}), ...(placeholder ? { placeholder } : {}) });
const select = (key: string, label: string, options: string[], applied?: string): PreferenceField =>
  ({ key, label, type: "select", options, default: options[0], ...(applied ? { applied } : {}) });
const messageVariables = "Variáveis: {cliente} {documento} {numero} {data} {valor} {empresa}";
const emailFields = (prefix: string, subject: string, applied = false) => [
  text(`${prefix}.assunto`, `Assunto padrão para envio ${subject}`, applied ? "Usado em Enviar por e-mail." : undefined),
  text(`${prefix}.copia`, `E-mail padrão de cópia para o envio ${subject}`, applied ? "Incluído em cópia no Enviar por e-mail." : undefined),
  text(`${prefix}.remetente`, `Nome padrão do remetente para o envio ${subject}`),
  text(`${prefix}.resposta`, `E-mail padrão de resposta para o envio ${subject}`, applied ? "Usado como responder-para no Enviar por e-mail." : undefined),
  area(`${prefix}.mensagem`, `Mensagem padrão para envio ${subject}`, applied ? "Texto do Enviar por e-mail." : undefined, applied ? messageVariables : undefined),
];
const printLayout = (prefix: string, logoApplied?: string) => [
  select(`${prefix}.layout`, "Layout dos dados da empresa", ["Padrão do Sistema", "Personalizado"]),
  toggle(`${prefix}.logo`, "Exibir logo da empresa", logoApplied, true),
  area(`${prefix}.dadosEmpresa`, "Dados da empresa (layout personalizado)"),
];

export const preferenceCategories: PreferenceCategory[] = [
  { id: "empresa", label: "Empresa", panels: [
    { id: "empresa-geral", title: "Geral", sections: [{ title: "Geral", fields: [
      toggle("empresa.naoEnviarLink", "Não enviar link no envio de documentos"),
      toggle("empresa.editarDataOcorrencias", "Permite a edição da data e hora das ocorrências"),
    ] }] },
  ], links: [{ label: "Alterar dados da empresa", target: "settings/empresa" }] },
  { id: "sistema", label: "Sistema", panels: [
    { id: "interface-sistema", title: "Interface", sections: [{ title: "Interface", fields: [
      toggle("sistema.temaEscuro", "Habilita tema escuro", "Aplica o tema escuro em todo o painel."),
    ] }] },
    { id: "sistema-email", title: "Configurações do servidor de e-mail", sections: [{ title: "Servidor de e-mail", fields: [
      select("sistema.email.tipo", "Tipo de envio", ["SMTP", "Mail"]),
      text("sistema.email.servidor", "Servidor"), number("sistema.email.porta", "Porta"),
      toggle("sistema.email.autenticacao", "Servidor requer autenticação"),
      text("sistema.email.usuario", "Usuário"),
      text("sistema.email.remetenteNome", "Nome remetente"), text("sistema.email.remetente", "E-mail remetente"),
      text("sistema.email.responderPara", "Responder para o e-mail"),
    ] }] },
  ], links: [
    { label: "Gerenciador de arquivos" }, { label: "Relatórios customizados", target: "settings/relatorios" },
    { label: "Etiquetas customizadas" }, { label: "Registro de atividades" },
    { label: "Usuários", target: "settings/acesso" }, { label: "Gerenciador de transições" }, { label: "Campos customizados" },
  ] },
  { id: "cadastros", label: "Cadastros", panels: [
    { id: "cadastros-produto", title: "Configurações de produtos", sections: [
      { title: "Geral", fields: [
        toggle("produtos.pularEtapas", "Pular etapas no cadastro de produtos (utilizar versão completa)"),
        toggle("produtos.autoCompras", "Cadastrar automaticamente produtos a partir de compras (entradas)"),
        toggle("produtos.autoVendas", "Cadastrar automaticamente produtos a partir de vendas (saídas)"),
        toggle("produtos.anac", "Identificar artigos perigosos para transporte (Regra ANAC)"),
        toggle("produtos.autoOs", "Cadastrar automaticamente produtos/serviços a partir de ordens de serviço"),
        select("produtos.origem", "Origem padrão de tributação de produtos", ["0 - Nacional", "1 - Estrangeira - Importação direta", "2 - Estrangeira - Adquirida no mercado interno", "3 - Nacional, conteúdo de importação superior a 40%", "4 - Nacional, processos produtivos básicos", "5 - Nacional, conteúdo de importação até 40%", "6 - Estrangeira - Importação direta, sem similar nacional", "7 - Estrangeira - Mercado interno, sem similar nacional", "8 - Nacional, conteúdo de importação superior a 70%"]),
        toggle("produtos.estoqueRelatorioPreco", "Exibir estoque do produto no relatório de preço dos produtos"),
        toggle("produtos.descricaoCadastro", "Utilizar descrição do cadastro ao criar pedido / nota através de plataforma virtual ou API"),
        select("produtos.imagens", "Imagens", ["Imagens armazenadas no sistema", "URL de imagens externas"]),
        toggle("produtos.custoComposicao", "Atualizar preço de custo das composições com base nos componentes"),
        toggle("produtos.pesoComposicao", "Atualizar peso das composições com base nos componentes"),
        toggle("produtos.vendaComposicao", "Atualizar preço de venda das composições com base nos componentes"),
      ] },
      { title: "Localização", fields: [
        toggle("produtos.localizacao.recibo", "Exibir localização no recibo não fiscal"),
        toggle("produtos.localizacao.producao", "Exibir localização no Relatório de Produção"),
        toggle("produtos.localizacao.tela", "Exibir localização na tela de produtos"),
        toggle("produtos.localizacao.estoque", "Exibir localização nos relatórios de estoque"),
        toggle("produtos.localizacao.venda", "Exibir localização no relatório de venda"),
        toggle("produtos.localizacao.controle", "Exibir localização no controle de estoque"),
      ] },
      { title: "Notificações", fields: [number("produtos.diasValidade", "Número de dias antes da data de validade")] },
    ] },
    { id: "cadastros-contatos", title: "Configurações de clientes e fornecedores", sections: [{ title: "Clientes e fornecedores", fields: [
      toggle("contatos.somenteVendedor", "Contato acessível somente ao vendedor vinculado"),
      toggle("contatos.documentoDuplicado", "Permite CPF / CNPJ duplicado", "Desligado, o cadastro de cliente bloqueia CPF/CNPJ já usado."),
      number("contatos.proximoNumero", "Próximo número"),
    ] }] },
    { id: "cadastros-lotes", title: "Controle de lotes", sections: [{ title: "Lotes", fields: [
      toggle("lotes.validadeObrigatoria", "Tornar obrigatório data de validade"),
      toggle("lotes.fabricacaoObrigatoria", "Tornar obrigatório data de fabricação"),
      number("lotes.diasValidade", "Número de dias antes da data de validade"),
    ] }] },
  ], links: [{ label: "Categorias de produtos", target: "stock" }, { label: "Gerenciar tipos de contatos", target: "clients" }] },
  { id: "suprimentos", label: "Suprimentos", panels: [
    { id: "suprimento-pedido-compra", title: "Configurações de pedidos de compra", sections: [
      { title: "Preenchimento", fields: [
        number("compras.proximoNumero", "Próximo número"),
        toggle("compras.editarNumero", "Editar número do pedido de compra"),
        area("compras.observacaoPadrao", "Observação padrão para os pedidos de compra"),
      ] },
      { title: "Envio por e-mail", fields: emailFields("compras.email", "do pedido de compra") },
      { title: "Impressão", fields: printLayout("compras.impressao") },
      { title: "Clonagem", fields: [toggle("compras.clonarObservacoes", "Copiar observações ao clonar pedido de compra", undefined, true)] },
    ] },
    { id: "suprimento-ordem-producao", title: "Configurações de ordens de produção", sections: [{ title: "Ordens de produção", fields: [
      number("producao.proximoNumero", "Próximo número"),
      toggle("producao.lancarEstoque", "Lançar estoque ao finalizar ordem de produção"),
    ] }] },
    { id: "suprimento-estoque", title: "Configurações de estoque", sections: [
      { title: "Estoque", fields: [
        toggle("estoque.precoUnitarioManual", "Exibir campo preço unitário nos lançamentos de estoque manual"),
        select("estoque.precoBase", "Preço considerado nos lançamentos", ["Preço da última compra", "Preço de compra (Fornecedor padrão)", "Preço de custo (Fornecedor padrão)"]),
        toggle("estoque.considerarBalancos", "Considerar balanços para o Preço da última compra"),
        toggle("estoque.negativo", "Permite lançar estoque negativo"),
        toggle("estoque.nfNegativo", "Permite geração de NF a partir da venda e ordem de serviço com estoque negativo"),
        select("estoque.dataLancamento", "Data do lançamento de estoque", ["Data atual", "Data entrada/saída"]),
        select("estoque.custoEntrada", "Custo considerado nas entradas", ["Preço de compra", "Custo Lançamento"]),
        number("estoque.crossDocking", "Cross-Docking (dias)", "0"),
        toggle("estoque.estornoSaldo", "Considerar estorno para o cálculo do saldo atual se houver balanço após o lançamento original"),
      ] },
      { title: "Reserva de estoque", fields: [
        toggle("estoque.reservaSituacoes", "Considerar situações de vendas para obter o saldo atual (Reserva de estoque)"),
        toggle("estoque.reservaDeposito", "Reserva de estoque por depósito"),
      ] },
    ] },
  ], links: [
    { label: "Gerenciar grupos de tags" }, { label: "Gerenciar tags" },
    { label: "Depósitos de estoque", target: "stock" }, { label: "Grupos de produtos", target: "stock" },
  ] },
  { id: "vendas", label: "Vendas", panels: [
    { id: "vendas-parametros", title: "Configurações de vendas", sections: [
      { title: "Configurações de vendas", fields: [
        number("vendas.proximoNumero", "Próximo número", "", "Numeração mínima dos novos pedidos (PV)."),
        toggle("vendas.vendedorObrigatorio", "Vendedor obrigatório nos pedidos de vendas", "Exige o vendedor ao salvar o pedido de venda."),
        area("vendas.observacaoPadrao", "Observação padrão para os pedidos de vendas", "Preenche as observações de novos pedidos de venda."),
        toggle("vendas.contasAbertas", "Permite a visualização das contas a receber em aberto nos pedidos/notas fiscais"),
        toggle("vendas.naoCadastrados", "Permite venda de produtos não cadastrados"),
        toggle("vendas.desmembrarFisico", "Desmembrar produtos com tipo de estoque Físico em uma estrutura na nota fiscal"),
        toggle("vendas.desmembrarVirtual", "Desmembrar produtos com tipo de estoque Virtual em uma estrutura na nota fiscal"),
        toggle("vendas.editarNumero", "Editar número do pedido de venda"),
        toggle("vendas.exibirTotais", "Exibir totais em listas de pedidos de venda para os usuários", "Rodapé com quantidade e total da lista."),
        toggle("vendas.numeroLoja", "Exibir número do pedido da loja virtual na listagem"),
        toggle("vendas.somarPeso", "Somar peso bruto dos produtos nos pedidos de vendas"),
        toggle("vendas.gerarNfe", "Gerar NF-e ao incluir pedidos de venda"),
        toggle("vendas.ipiEcommerce", "Calcular e subtrair valor de IPI dos pedidos importados de e-commerce"),
        toggle("vendas.enderecoEntrega", "Importar endereço de entrega no contato (Lojas Virtuais e API)"),
        toggle("vendas.freteParcela", "Cobrar frete na primeira parcela"),
        toggle("vendas.freteCotacao", "Preencher frete automaticamente com base na cotação"),
        toggle("vendas.bloquearProducao", "Bloquear venda com ordem de produção vinculada"),
        toggle("vendas.estoqueNegativo", "Permite venda de produtos com estoque negativo"),
      ] },
      { title: "Checkout de pedidos", fields: [
        select("vendas.checkout.ordenacao", "Ordenação dos itens", ["Crescente", "Não ordenar"]),
        toggle("vendas.checkout.picking", "Utilizar método picking no checkout de vendas"),
        toggle("vendas.checkout.salvarAuto", "Salvar automaticamente ao ler todos itens"),
        toggle("vendas.checkout.quantidade", "Permite inserir quantidade do item no checkout de vendas"),
      ] },
      { title: "Lançamento de contas a receber", fields: [
        toggle("vendas.contas.numeroDocumento", "Utilizar número da venda no número do documento das contas a receber"),
        toggle("vendas.contas.automaticoPedido", "Lançamento automático de contas em Pedidos de Venda"),
        toggle("vendas.contas.automaticoNota", "Lançamento automático de contas em Notas Fiscais"),
      ] },
      { title: "Envio por e-mail de Pedido de Vendas", fields: emailFields("vendas.email", "da venda", true) },
      { title: "Configuração de Impressão", fields: [
        toggle("vendas.impressao.codigoBarras", "Código de barras do código"),
        toggle("vendas.impressao.descricaoComplementar", "Exibir descrição complementar nos itens dos pedidos"),
        toggle("vendas.impressao.rodape", "Imprimir rodapé pela impressão normal"),
        ...printLayout("vendas.impressao", "Aplicado na impressão do pedido e do comprovante."),
        toggle("vendas.impressao.ncm", "Exibir NCM dos produtos"),
        toggle("vendas.impressao.imagem", "Exibir imagem do produto na impressão de venda detalhada"),
        toggle("vendas.impressao.numeroItem", "Exibir número do item", "Aplicado na impressão."),
        toggle("vendas.impressao.desconto", "Exibir desconto e preço de lista dos itens na impressão detalhada"),
      ] },
      { title: "Impressão do Comprovante", fields: [
        toggle("vendas.comprovante.limitar", "Limitar caracteres da descrição do item no comprovante não fiscal", "Limita a 40 caracteres."),
        toggle("vendas.comprovante.codigo", "Exibir código do produto na impressão do comprovante não fiscal de venda", "Aplicado na impressão."),
        area("vendas.comprovante.rodape", "Texto padrão para rodapé de comprovante não fiscal", "Aplicado na impressão."),
        toggle("vendas.comprovante.observacao", "Exibir observação da venda no comprovante não fiscal", "Aplicado na impressão."),
      ] },
      { title: "Impressão do Relatório de Produção", fields: [
        toggle("vendas.producao.numeroItem", "Exibir número do item na impressão"),
        toggle("vendas.producao.cliente", "Exibir dados do cliente no relatório de produção"),
        toggle("vendas.producao.descricao", "Exibir descrição complementar do produto na impressão"),
      ] },
    ] },
    { id: "vendas-propostas-comerciais", title: "Configurações de propostas comerciais", sections: [
      { title: "Configurações de propostas", fields: [
        number("propostas.proximoNumero", "Próximo número", "", "Numeração mínima das novas propostas (ORC)."),
        toggle("propostas.editarNumero", "Editar número da proposta comercial"),
        toggle("propostas.ipiSt", "Exibe campos IPI e ST nos pedidos de venda e em propostas comerciais"),
        area("propostas.observacaoPadrao", "Observação padrão para as propostas comerciais", "Preenche as condições e observações de novas propostas."),
        toggle("propostas.somarPeso", "Somar peso bruto dos produtos nos pedidos das propostas comerciais"),
        toggle("propostas.exibirTotais", "Exibir totais em listas de propostas comerciais", "Rodapé com quantidade e total da lista."),
        toggle("propostas.proximoContato", "Tornar campo data do próximo contato obrigatório"),
        toggle("propostas.limiteCredito", "Bloquear a geração da proposta comercial quando o valor total parcelado excede o limite de crédito"),
        toggle("propostas.vendedorObrigatorio", "Vendedor obrigatório"),
        toggle("propostas.prazoEntrega", "Calcular data prevista a partir do prazo de entrega ao gerar venda"),
      ] },
      { title: "Envio por e-mail de Propostas comerciais", fields: emailFields("propostas.email", "da proposta comercial", true) },
      { title: "Configuração de Impressão", fields: [
        toggle("propostas.impressao.descricao", "Exibir descrição complementar nos itens das propostas", undefined, true),
        toggle("propostas.impressao.quantidades", "Exibir quantidades", "Aplicado na impressão.", true),
        toggle("propostas.impressao.valores", "Exibir valores totais e unitários", "Aplicado na impressão.", true),
        ...printLayout("propostas.impressao"),
        toggle("propostas.impressao.ncm", "Exibir NCM dos produtos"),
        toggle("propostas.impressao.desconto", "Exibir desconto e preço de lista dos itens"),
        toggle("propostas.impressao.totais", "Exibir valores totais do orçamento", "Aplicado na impressão.", true),
        toggle("propostas.impressao.assinatura", "Exibir campos de data da aprovação e assinatura do cliente", "Aplicado na impressão."),
        toggle("propostas.impressao.imagem", "Exibir imagem de produtos"),
        toggle("propostas.impressao.numeroItem", "Exibir número do item", "Aplicado na impressão."),
        toggle("propostas.impressao.vencimentos", "Exibir data de vencimento das parcelas"),
      ] },
    ] },
    { id: "vendas-frente-caixa", title: "Frente de caixa", sections: [{ title: "Frente de caixa", fields: [
      toggle("pdv.abrirCaixa", "Exigir abertura de caixa antes de vender", undefined, true),
      toggle("pdv.imprimirComprovante", "Imprimir comprovante ao finalizar a venda"),
    ] }] },
  ], links: [{ label: "Pedidos de venda", target: "sales/orders" }, { label: "Propostas comerciais", target: "sales/proposals" }] },
  { id: "notas", label: "Notas Fiscais", panels: [
    { id: "notas-fiscais-nfe", title: "Configurações de NF-e", sections: [
      { title: "Emissão", fields: [select("nfe.ambiente", "Tipo de ambiente da NF-e", ["Homologação", "Produção"])] },
      { title: "Gerais", fields: [
        toggle("nfe.buscaSefaz", "Ativar busca automática de NF-es recebidas na SEFAZ"),
        toggle("nfe.exibirTotais", "Exibir totais em listas de Notas Fiscais", "Rodapé com quantidade e total da lista."),
        toggle("nfe.lancarEstoque", "Lançar estoque ao emitir ou cancelar nota"),
        toggle("nfe.lancarContas", "Lançar contas ao emitir ou cancelar nota"),
        toggle("nfe.marcarEmail", "Marcar envio de e-mail ao emitir nota manualmente"),
        toggle("nfe.gnre", "Lançar GNRE e DARE-SP ao emitir nota"),
        toggle("nfe.dataVenda", "Considerar a data da venda nas parcelas da nota fiscal"),
        toggle("nfe.dataOs", "Considerar a data da ordem de serviço nas parcelas da nota fiscal"),
        select("nfe.emissaoLote", "Emitir NF-e automaticamente após geração em lote (Somente Certificado A1)", ["Não emitir automaticamente", "Emitir para todas as NF-e"]),
        toggle("nfe.emailAutomatico", "Enviar e-mail após emitir uma NF-e automaticamente (Somente Certificado A1)"),
        toggle("nfe.consultarRecibo", "Consultar automaticamente notas em situação de consulta recibo/protocolo"),
        toggle("nfe.bloquearEstoque", "Bloquear edição da nota quando o estoque tiver sido lançado pela venda"),
        toggle("nfe.bloquearConta", "Bloquear edição da nota quando a conta tiver sido lançada pela venda"),
        toggle("nfe.contasEntrada", "Automação lançamento de contas a pagar ao criar nova Nota Fiscal de Entrada"),
        toggle("nfe.estoqueCheckin", "Lançar estoque ao finalizar Check-in na Nota Fiscal de Entrada"),
        toggle("nfe.semReforma", "Desabilitar Reforma Tributária"),
      ] },
      { title: "Preenchimento", fields: [
        select("nfe.fretePorConta", "Padrão do campo \"frete por conta\" nas notas fiscais, pedidos de vendas e propostas", ["0 - Remetente (CIF)", "1 - Destinatário (FOB)", "2 - Terceiros", "3 - Próprio por conta do remetente", "4 - Próprio por conta do destinatário", "9 - Sem ocorrência de transporte"], "Preenche o frete de novas NF-e (quando salvo)."),
        number("nfe.markup", "Markup para formação do preço de venda"),
        text("nfe.especie", "Informação padrão para o campo Espécie na Nota Fiscal", "Preenche a espécie dos volumes em novas NF-e."),
        toggle("nfe.ipiParcela", "Cobrar IPI na primeira parcela das notas fiscais de saída e vendas"),
        toggle("nfe.stParcela", "Cobrar ICMS ST na primeira parcela das notas fiscais de saída e vendas"),
        toggle("nfe.baseComissao", "Considerar total da nota como base de comissão"),
        toggle("nfe.rastreio", "Mostrar código de rastreio nas informações complementares"),
        toggle("nfe.somarPeso", "Somar peso dos produtos nas notas fiscais"),
        toggle("nfe.calcularVolume", "Calcular volume dos produtos nas notas fiscais"),
        number("nfe.volumePadrao", "Quantidade de volume padrão", "", "Preenche a quantidade de volumes em novas NF-e."),
        toggle("nfe.descontoItens", "Informar desconto individualmente nos itens"),
        toggle("nfe.ordemCompra", "Adicionar número da ordem de compra/pedido loja virtual nas informações complementares"),
        toggle("nfe.retencao", "Exibir grupo e configurações de retenção de impostos"),
        toggle("nfe.destinoManual", "Preencher manualmente campo de Destino da Operação"),
        toggle("nfe.localEntrega", "Habilitar identificação do local de entrega e retirada na NF-e"),
      ] },
      { title: "Pessoas autorizadas a acessar o XML", fields: [
        toggle("nfe.xmlTransportadora", "Incluir transportadora como pessoa autorizada"),
        text("nfe.xmlCnpj", "CPF/CNPJ autorizado", "Incluído como autorizado a baixar o XML em novas NF-e."),
      ] },
      { title: "Automatização de atualização de dados", fields: [
        toggle("nfe.auto.ncm", "NCM"), toggle("nfe.auto.gtin", "GTIN"), toggle("nfe.auto.cest", "CEST"),
        toggle("nfe.auto.fornecedor", "Descrição do fornecedor"),
      ] },
      { title: "Impressão", fields: [
        number("nfe.itensPrimeira", "Nro de itens impressos na primeira página"),
        number("nfe.itensDemais", "Nro de itens impressos nas demais páginas"),
        toggle("nfe.canhoto", "Imprimir canhoto na DANFE", undefined, true),
        toggle("nfe.simplificado", "Listar produtos no DANFE Simplificado"),
      ] },
      { title: "E-mail", fields: [
        toggle("nfe.emailTransportadora", "Enviar e-mail de cópia para a transportadora"),
        toggle("nfe.emailBoleto", "Enviar junto com a DANFE o boleto das contas lançadas"),
        ...emailFields("nfe.email", "da DANFE"),
      ] },
    ] },
    { id: "notas-fiscais-nfce", title: "Configurações de NFC-e", sections: [{ title: "NFC-e", fields: [
      select("nfce.ambiente", "Tipo de ambiente da NFC-e", ["Homologação", "Produção"]),
    ] }] },
  ], links: [
    { label: "Consulta de inutilizações de NF-es", target: "finance/fiscal" },
    { label: "Consulta de correções de NF-es", target: "finance/fiscal" },
    { label: "Naturezas de operação", target: "finance/fiscal" },
  ] },
  { id: "certificado", label: "Certificado Digital", panels: [], links: [{ label: "Configurações do certificado digital", target: "finance/fiscal" }] },
  { id: "financas", label: "Finanças", panels: [
    { id: "financas-contas-pagar", title: "Configurações de contas a pagar", sections: [{ title: "Contas a pagar", fields: [
      toggle("pagar.reciboCabecalho", "Exibir cabeçalho com logo e informações da empresa ao imprimir recibo", "Usado em Imprimir recibo das contas a pagar."),
      toggle("pagar.avisoVencimento", "Avisar por e-mail das contas a pagar na sua data de vencimento"),
      toggle("pagar.avisoAntes", "Avisar por e-mail das contas a pagar antes da sua data de vencimento"),
      toggle("pagar.comissoes", "Gerenciar comissões através de contas a pagar"),
      number("pagar.diasAviso", "Dias antes do vencimento da conta a pagar para envio do aviso"),
      text("pagar.emailAviso", "Endereço de e-mail para receber os avisos"),
    ] }] },
    { id: "financas-contas-receber", title: "Configurações de contas a receber", sections: [
      { title: "Geral", fields: [
        toggle("receber.vencimentoComoBaixa", "Utilizar data do vencimento do título como data da baixa", "A baixa abre com a data de vencimento (quando já passou)."),
        toggle("receber.reciboCabecalho", "Exibir cabeçalho com logo e informações da empresa ao imprimir recibo", "Usado em Imprimir recibo das contas a receber."),
        select("receber.tituloCredito", "Habilitar tipo de título de crédito para impressão", ["Duplicata", "Nota Promissória", "Ambos"], "Define o título impresso em Imprimir duplicata."),
      ] },
      { title: "Envio automático de boletos", fields: [
        select("receber.boletos.vinculo", "Enviar boletos automaticamente para contas a receber vinculadas com", ["Formas de pagamento", "Contas financeiras"]),
        number("receber.boletos.diasAntes", "Dias antes do vencimento"),
        toggle("receber.boletos.noDia", "No dia do vencimento"),
        number("receber.boletos.diasApos", "Dias após o vencimento"),
      ] },
      { title: "Envio de e-mails de cobranças", fields: [
        text("receber.cobranca.copia", "E-mail padrão de cópia"),
        text("receber.cobranca.remetente", "Nome padrão do remetente"),
        text("receber.cobranca.resposta", "E-mail padrão de resposta"),
        select("receber.cobranca.emailContato", "E-mail do contato", ["E-mail principal", "E-mail para envio da NFe", "E-mail para envio da NFe ou Principal"]),
        toggle("receber.cobranca.linkPedido", "Enviar link de pagamento ao salvar o pedido de venda"),
        text("receber.cobranca.assunto", "Assunto padrão do e-mail", "Assunto de Enviar e-mail de cobrança."),
        area("receber.cobranca.mensagem", "Mensagem padrão do e-mail", "Texto de Enviar e-mail de cobrança e Enviar por WhatsApp.",
          "Variáveis: {cliente} {valor} {vencimento} {historico} {documento} {empresa}"),
      ] },
      { title: "Envio automático de status de transações", fields: [
        toggle("receber.confirmacaoPagamento", "Enviar e-mail de confirmação de pagamento ao cliente"),
      ] },
      { title: "Carta de Cobrança", fields: [
        text("receber.carta.assunto", "Assunto padrão para envio das cartas de cobrança"),
        text("receber.carta.copia", "E-mail padrão de cópia para o envio das cartas de cobrança"),
        text("receber.carta.remetente", "Nome padrão do remetente para o envio das cartas de cobrança"),
        text("receber.carta.resposta", "E-mail padrão de resposta para o envio das cartas de cobrança"),
        area("receber.carta.mensagem", "Mensagem padrão para envio das cartas de cobrança"),
        area("receber.carta.inicial", "Mensagem inicial"), area("receber.carta.final", "Mensagem final"),
        toggle("receber.carta.observacoes", "Adicionar \"Observações\" do contato na mensagem da carta de cobrança"),
      ] },
      { title: "Leitura de retornos", fields: [
        toggle("receber.retornoTaxas", "Registrar taxas automaticamente referente a boletos pagos e registrados"),
      ] },
    ] },
  ], links: [
    { label: "Importação de registros financeiros" },
    { label: "Gerenciar categorias de receita e despesa", target: "finance/cadastros" },
    { label: "Gerenciar contas financeiras", target: "finance/bancos" },
    { label: "Gerenciar formas de pagamento" },
    { label: "Controle de caixa", target: "finance/controle-caixa" },
    { label: "Configurações de integrações de pagamento", target: "finance/servicos-externos" },
  ] },
  { id: "servicos", label: "Serviços", panels: [
    { id: "servicos-notas-servico", title: "Configurações de NFS-e", sections: [
      { title: "Configurações básicas", fields: [
        select("nfse.ambiente", "Ambiente", ["Homologação", "Produção"]),
        text("nfse.serie", "Série do RPS", "Série e numeração de novas NFS-e."),
        toggle("nfse.emailAutomatico", "Enviar e-mail após emitir a NFS-e"),
      ] },
      { title: "ISS, IBS e CBS", fields: [
        number("nfse.aliquotaIss", "Alíquota de ISS (%)", "", "Preenche novas NFS-e (o conjunto de tributos padrão prevalece)."),
        toggle("nfse.issRetido", "ISS retido por padrão", "Preenche novas NFS-e."),
      ] },
      { title: "Numeração de RPS", fields: [number("nfse.proximoRps", "Próximo número do RPS", "", "Numeração mínima do RPS.")] },
      { title: "Impostos", fields: [
        toggle("nfse.reterIr", "Reter IR"), toggle("nfse.reterPcc", "Reter PIS/COFINS/CSLL", "Preenche novas NFS-e."), toggle("nfse.reterInss", "Reter INSS", "Preenche novas NFS-e."),
      ] },
      { title: "Configurações adicionais", fields: [area("nfse.descricaoPadrao", "Descrição padrão do serviço", "Preenche a descrição de novas NFS-e.")] },
    ] },
    { id: "servicos-ordem-servico", title: "Configurações de ordens de serviço", sections: [
      { title: "Configurações", fields: [
        number("os.proximoNumero", "Próximo número", "", "Numeração mínima das novas OS."),
        toggle("os.editarNumero", "Editar número da ordem de serviço"),
        toggle("os.exibirTotais", "Exibir totais em listas de Ordens de Serviço", "Rodapé com quantidade e total da lista."),
        toggle("os.localizacao", "Exibir a localização dos produtos na impressão da ordem de serviço"),
        select("os.dataParcelas", "Data para geração de parcelas", ["Data da ordem de serviço", "Data saída", "Data prevista"]),
        toggle("os.numeroDocumento", "Utilizar número da ordem de serviço no número do documento das contas a receber"),
        toggle("os.desconto", "Exibir desconto e preço de lista dos itens"),
        toggle("os.porPartes", "Inserção de dados da OS por partes"),
        toggle("os.servicosNfe", "Enviar serviços para a nota fiscal eletrônica"),
        toggle("os.vendedorObrigatorio", "Vendedor obrigatório"),
        toggle("os.itensRepetidos", "Permitir itens repetidos na ordem de serviço", undefined, true),
        area("os.observacaoPadrao", "Observação padrão para as Ordens de Serviço", "Preenche as orientações de novas OS."),
      ] },
      { title: "WhatsApp", fields: [area("os.mensagemWhatsapp", "Mensagem padrão para envio de Ordens de Serviço por WhatsApp", "Texto do Enviar por WhatsApp da OS.", messageVariables)] },
      { title: "Rótulo - Dados Gerais", fields: [
        text("os.rotulo.cliente", "Cliente"), text("os.rotulo.equipamento", "Equipamento"),
        text("os.rotulo.serie", "Número de série"), text("os.rotulo.problema", "Problema"),
        text("os.rotulo.recebimento", "Observações de recebimento"),
      ] },
      { title: "Rótulo - Peças", fields: [text("os.rotulo.pecaDescricao", "Descrição")] },
      { title: "Rótulo - Serviços", fields: [
        text("os.rotulo.servicoCodigo", "Código"), text("os.rotulo.servicoQuantidade", "Quantidade"),
        text("os.rotulo.servicoValor", "Valor"), text("os.rotulo.servicoOrcar", "Orçar"), text("os.rotulo.servicoObs", "Observações"),
      ] },
      { title: "Rótulo - Detalhes", fields: [text("os.rotulo.dataEntrada", "Rótulo para data entrada")] },
      { title: "Configurações de impressão", fields: [
        text("os.impressao.rotuloVencimento", "Rótulo data de vencimento do pagamento"),
        toggle("os.impressao.ocultarValores", "Ocultar colunas de valores", "Aplicado na impressão."),
        toggle("os.impressao.ocultarCliente", "Ocultar dados do cliente", "Aplicado na impressão."),
        toggle("os.impressao.contatos", "Imprimir pessoas de contato"),
        toggle("os.impressao.assinatura", "Exibir assinatura padrão", "Aplicado na impressão."),
        text("os.impressao.rotuloAssinatura", "Rótulo padrão de assinatura", "Aplicado na impressão."),
        toggle("os.impressao.descontos", "Exibir descontos (peças/serviços) e preço lista dos itens"),
        ...printLayout("os.impressao"),
        toggle("os.impressao.celular", "Exibir celular"),
      ] },
      { title: "Envio por e-mail de Ordens de Serviço", fields: [
        toggle("os.email.anexos", "Enviar anexos por e-mail"), ...emailFields("os.email", "da ordem de serviço", true),
      ] },
    ] },
    { id: "servicos-contratos-cobrancas", title: "Configurações de contratos e cobranças", sections: [
      { title: "Contratos", fields: [
        select("contratos.codigo", "Código do contrato", ["Manual", "Sequencial"]),
        toggle("contratos.exibirTotais", "Exibir totais em listas de Contratos", "Rodapé com quantidade e total da lista."),
      ] },
      { title: "Cobranças", fields: [
        toggle("cobrancas.agrupar", "Permitir o agrupamento de contratos ao gerar cobranças"),
        toggle("cobrancas.vencidos", "Gerar cobranças de contratos vencidos"),
        toggle("cobrancas.diasUteis", "Utilizar dias úteis na geração de cobranças"),
        toggle("cobrancas.comissaoNota", "Utilizar valor da nota fiscal na geração de comissões"),
        select("cobrancas.nota", "Define nota para gerar em cobranças", ["Selecione", "NFe", "NFSe"]),
        number("cobrancas.indice", "Índice de valor"),
      ] },
      { title: "Boletos", fields: [
        toggle("boletos.numeracaoPadrao", "Utilizar numeração padrão para gerar o Número do Documento nos boletos"),
        text("boletos.prefixo", "Prefixo padrão para Número do Documento nos boletos"),
        toggle("boletos.descricaoContrato", "Informar descrição do contrato nos boletos gerados"),
      ] },
    ] },
  ], links: [
    { label: "Ordens de serviço", target: "orders" }, { label: "Contratos", target: "sales/contracts" },
    { label: "Notas de serviço", target: "sales/nfse" }, { label: "Cobranças", target: "sales/charges" },
  ] },
  { id: "integracoes", label: "Integrações", panels: [
    { id: "integracoes-marketplace", title: "SAC Marketplace e lojas virtuais", sections: [{ title: "Lojas virtuais", fields: [
      toggle("integracoes.jurosParcelamento", "Considerar juros de parcelamento nos pedidos importados"),
    ] }] },
  ], links: [
    { label: "API para Web Services" }, { label: "Integração com lojas e marketplaces" },
    { label: "Central do Mercado Livre" }, { label: "Balanças comerciais" },
  ] },
  { id: "logistica", label: "Logística", panels: [
    { id: "logistica-correios", title: "Configurações de logísticas", sections: [{ title: "Etiquetas e rastreamento", fields: [
      toggle("logistica.rastreio", "Enviar código de rastreamento ao cliente"),
      toggle("logistica.avisoRecebimento", "Serviço adicional: aviso de recebimento"),
      toggle("logistica.maoPropria", "Serviço adicional: mão própria"),
    ] }] },
  ], links: [{ label: "Integrações logísticas" }] },
  { id: "contabilidade", label: "Contabilidade", panels: [
    { id: "contabilidade-contador", title: "Espaço Meu Contador", sections: [{ title: "Dados do contador", fields: [
      text("contador.nome", "Nome do contador"), text("contador.email", "E-mail do contador"),
      text("contador.escritorio", "Escritório contábil"),
      toggle("contador.xml", "Disponibilizar arquivos XML", undefined, true),
      toggle("contador.relatorios", "Disponibilizar relatórios", undefined, true),
    ] }] },
  ], links: [{ label: "Relatórios financeiros para o contador", target: "finance/relatorios" }] },
  { id: "importacoes", label: "Importações de Dados", panels: [], links: [
    { label: "Produtos: importar e atualizar produtos" }, { label: "Contatos: importar clientes e fornecedores" },
    { label: "Suprimentos: pedidos de compra e movimentações de estoque" }, { label: "Fiscal: notas fiscais em lote" },
    { label: "Finanças: importar contas a receber/pagar" },
    { label: "Vendas: importar pedidos de venda", target: "sales/orders" },
  ] },
  { id: "backup", label: "Backup e Exportação de Dados", panels: [], links: [
    { label: "Backup e restauração dos dados", target: "settings/dados" },
    { label: "Gerar arquivo auxiliar do SPED PIS/COFINS" }, { label: "Gerar arquivo auxiliar do SPED ICMS/IPI" },
    { label: "Exportar dados para Sintegra" },
  ] },
];

const fieldIndex = new Map(preferenceCategories.flatMap((category) =>
  category.panels.flatMap((panel) => panel.sections.flatMap((section) => section.fields.map((field) => [field.key, field] as const)))));

export const preferencesSchema = z.record(z.string().regex(/^[A-Za-z0-9.-]{1,120}$/),
  z.union([z.boolean(), z.string().max(5000)])).default({});
export type Preferences = z.infer<typeof preferencesSchema>;

export function preferenceField(key: string) { return fieldIndex.get(key); }

export function preferenceToggle(preferences: Preferences | undefined, key: string) {
  const value = preferences?.[key];
  if (typeof value === "boolean") return value;
  const field = fieldIndex.get(key);
  return field?.type === "toggle" ? Boolean(field.default) : false;
}

export function preferenceText(preferences: Preferences | undefined, key: string) {
  const value = preferences?.[key];
  if (typeof value === "string") return value;
  const field = fieldIndex.get(key);
  return field && field.type !== "toggle" ? field.default ?? "" : "";
}

/** Valor numérico salvo (aceita vírgula decimal); 0 quando vazio ou inválido. */
export function preferenceNumber(preferences: Preferences | undefined, key: string) {
  const value = Number(preferenceText(preferences, key).trim().replace(",", "."));
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/** Valor escolhido explicitamente pelo usuário (sem cair no padrão do catálogo). */
export function preferenceSaved(preferences: Preferences | undefined, key: string) {
  const value = preferences?.[key];
  return typeof value === "string" ? value.trim() : "";
}

export function fillTemplate(template: string, values: Record<string, string>) {
  return template.replace(/\{(\w+)\}/g, (match, name: string) => values[name] ?? match);
}

export function searchPreferences(query: string) {
  const term = query.trim().toLocaleLowerCase("pt-BR");
  if (!term) return [];
  return preferenceCategories.flatMap((category) => [
    ...category.panels.flatMap((panel) => panel.sections.flatMap((section) => section.fields
      .filter((field) => `${field.label} ${section.title} ${panel.title}`.toLocaleLowerCase("pt-BR").includes(term))
      .map((field) => ({ category, panel, label: field.label })))),
    ...category.links.filter((link) => link.label.toLocaleLowerCase("pt-BR").includes(term))
      .map((link) => ({ category, panel: undefined, label: link.label })),
  ]);
}
