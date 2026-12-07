"""Mapa estrutural do guia parcial. Não contém dados de clientes ou textos privados."""
from .guards import plain

# Ordem da origem, bloco do editor, natureza e destinos de dados atuais/projetados.
GUIDE = [
    ("Capa e identificação", "perfil", "personalizado", "cliente.nome,atendimento.periodo,consultor.identidade"),
    ("Introdução ao visagismo e temperamento", "temperamento", "metodo", "textos.introducao_visagismo,textos.introducao_temperamento"),
    ("Temperamento predominante", "temperamento", "misto", "avaliacao.temperamento.primario"),
    ("Temperamento primário: características", "temperamento", "metodo", "textos.temperamento_primario"),
    ("Temperamento primário: continuidade", "temperamento", "metodo", "textos.temperamento_primario"),
    ("Temperamento primário: características físicas", "temperamento", "metodo", "textos.temperamento_primario"),
    ("Temperamento secundário", "temperamento", "misto", "avaliacao.temperamento.secundario"),
    ("Temperamento secundário: características", "temperamento", "metodo", "textos.temperamento_secundario"),
    ("Temperamento secundário: continuidade", "temperamento", "metodo", "textos.temperamento_secundario"),
    ("Abertura da análise de rosto", "visagismo", "estrutura", "textos.introducao_rosto"),
    ("Contraste pessoal", "visagismo", "personalizado", "avaliacao.visagismo.contraste_graus,avaliacao.visagismo.contraste_faixa,midias.contraste"),
    ("Contraste e estampas", "visagismo", "misto", "orientacoes.contraste,referencias.estampas"),
    ("Formato do rosto: explicação", "visagismo", "misto", "avaliacao.visagismo.formato_rosto,textos.formato_rosto"),
    ("Formato do rosto e perfil: análise", "visagismo", "personalizado", "avaliacao.visagismo.formato_rosto,avaliacao.visagismo.perfil,midias.rosto"),
    ("Terços e proporções faciais", "visagismo", "personalizado", "avaliacao.visagismo.terco_superior_cm,avaliacao.visagismo.terco_medio_cm,avaliacao.visagismo.terco_inferior_cm,orientacoes.tercos"),
    ("Lado dominante e sobrancelhas", "visagismo", "personalizado", "avaliacao.visagismo.lado_dominante,avaliacao.visagismo.sobrancelha"),
    ("Cabelo: corte", "visagismo", "personalizado", "orientacoes.cabelo_corte,referencias.cabelo"),
    ("Cabelo: cor", "visagismo", "personalizado", "orientacoes.cabelo_cor,referencias.cabelo"),
    ("Cabelo: finalização", "visagismo", "personalizado", "orientacoes.cabelo_finalizacao,referencias.cabelo"),
    ("Maquiagem e formato facial", "visagismo", "personalizado", "orientacoes.maquiagem_rosto"),
    ("Brincos e colares", "visagismo", "personalizado", "orientacoes.brincos,orientacoes.colares,referencias.acessorios"),
    ("Decotes", "visagismo", "personalizado", "orientacoes.decotes,referencias.decotes"),
    ("Óculos: formato e tamanho", "visagismo", "personalizado", "orientacoes.oculos_formato,referencias.oculos"),
    ("Óculos: cor da armação", "visagismo", "personalizado", "orientacoes.oculos_cor,referencias.oculos"),
    ("Abertura da tipologia física", "tipologia", "estrutura", "textos.introducao_biotipo"),
    ("Biotipo e medidas", "tipologia", "personalizado", "avaliacao.medidas.biotipo_confirmado,avaliacao.medidas.ombro_cm,avaliacao.medidas.busto_cm,avaliacao.medidas.cintura_cm,avaliacao.medidas.quadril_cm"),
    ("Proporções do corpo", "tipologia", "personalizado", "avaliacao.medidas.tronco_cm,avaliacao.medidas.pernas_cm,orientacoes.proporcoes"),
    ("Divisão visual do look", "tipologia", "personalizado", "orientacoes.proporcoes_look"),
    ("Comprimentos e pontos de referência", "tipologia", "personalizado", "orientacoes.comprimentos,midias.proporcoes"),
    ("Orientações para o biotipo", "tipologia", "personalizado", "orientacoes.biotipo"),
    ("Objetivo localizado da cliente", "tipologia", "personalizado", "avaliacao.medidas.pontos_atencao,orientacoes.objetivos_corpo"),
    ("Diagnóstico de coloração", "coloracao", "misto", "avaliacao.coloracao.cartela"),
    ("Moodboard da cartela", "mini_cartela", "referencia", "referencias.moodboard"),
    ("Cores universais", "coloracao", "metodo", "textos.cores_universais"),
    ("Combinações recomendadas", "coloracao", "personalizado", "orientacoes.combinacoes_cores,referencias.combinacoes"),
    ("Cores a evitar ou compensar", "coloracao", "personalizado", "orientacoes.cores_ressalvas"),
    ("Cores favorecedoras", "coloracao", "personalizado", "orientacoes.cores_favorecedoras"),
    ("Círculo cromático", "coloracao", "metodo", "textos.circulo_cromatico,midias.circulo_cromatico"),
    ("Combinação monocromática", "coloracao", "metodo", "textos.monocromatica,referencias.monocromatica"),
    ("Combinação análoga", "coloracao", "metodo", "textos.analoga,referencias.analoga"),
    ("Combinação complementar", "coloracao", "metodo", "textos.complementar,referencias.complementar"),
    ("Combinação em tríade", "coloracao", "metodo", "textos.triade,referencias.triade"),
    ("Abertura das inspirações de looks", "coloracao", "estrutura", "referencias.looks"),
    ("Looks verdes", "coloracao", "referencia", "referencias.looks"),
    ("Looks marrons", "coloracao", "referencia", "referencias.looks"),
    ("Looks laranjas", "coloracao", "referencia", "referencias.looks"),
    ("Looks azuis", "coloracao", "referencia", "referencias.looks"),
    ("Looks amarelos", "coloracao", "referencia", "referencias.looks"),
    ("Looks caramelo", "coloracao", "referencia", "referencias.looks"),
    ("Looks neutros", "coloracao", "referencia", "referencias.looks"),
    ("Abertura das estampas", "coloracao", "estrutura", "referencias.estampas"),
    ("Orientações de estampas", "coloracao", "personalizado", "orientacoes.estampas,referencias.estampas"),
    ("Referências visuais de estampas", "coloracao", "referencia", "referencias.estampas"),
    ("Animal print", "coloracao", "personalizado", "orientacoes.animal_print,referencias.animal_print"),
    ("Abertura dos acessórios", "coloracao", "estrutura", "referencias.acessorios"),
    ("Metais e acabamentos", "coloracao", "personalizado", "avaliacao.coloracao.metais,orientacoes.metais,referencias.metais"),
    ("Pedras", "coloracao", "personalizado", "orientacoes.pedras,referencias.pedras"),
    ("Abertura da maquiagem", "coloracao", "estrutura", "referencias.maquiagem"),
    ("Maquiagem: tons e acabamentos", "coloracao", "personalizado", "orientacoes.maquiagem_cores"),
    ("Blushes", "coloracao", "personalizado", "referencias.blushes"),
    ("Batons", "coloracao", "personalizado", "referencias.batons"),
    ("Sombras", "coloracao", "personalizado", "referencias.sombras"),
    ("Outros produtos para rosto e olhos", "coloracao", "personalizado", "referencias.maquiagem"),
    ("Esmaltes", "coloracao", "personalizado", "referencias.esmaltes"),
    ("Encerramento e contato profissional", "perfil", "estrutura", "consultor.contatos,textos.encerramento"),
]

QUESTIONS = {11: ["q01"], 24: ["q01"], 13: ["q02"], 15: ["q03"], 28: ["q04"], 34: ["q05"], 36: ["q05"], 37: ["q05"]}


def guide_map():
    return [{"numero": n, "titulo": title, "bloco": block, "natureza": nature,
             "campos": fields.split(","), "revisao_pendente": QUESTIONS.get(n, [])}
            for n, (title, block, nature, fields) in enumerate(GUIDE, 1)]


def older_map(number, text, total, ranges):
    """Mapa das versões anteriores por limites explicitamente conferidos na origem."""
    block = "perfil" if number in (1, total) else next(block for start, end, block in ranges if start <= number <= end)
    normalized = plain(text)
    if "moodboard" in normalized:
        block = "mini_cartela"
    title = next((label for key, label in [
        ("moodboard", "Moodboard"), ("cores para evitar", "Cores com ressalvas"),
        ("cores para abusar", "Cores favorecedoras"), ("circulo cromatico", "Círculo cromático"),
        ("blush", "Blushes"), ("batons", "Batons"), ("sombras", "Sombras"), ("esmaltes", "Esmaltes"),
        ("animal print", "Animal print"), ("metais", "Metais"), ("pedras", "Pedras"),
        ("oculos", "Óculos"), ("tercos", "Terços e proporções"), ("finaliza", "Finalização do cabelo"),
        ("cabelo", "Cabelo"), ("estampas", "Estampas"), ("looks", "Referências de looks")]
        if key in normalized), {"perfil": "Capa / encerramento", "temperamento": "Temperamento",
                              "visagismo": "Análise de rosto", "tipologia": "Tipologia física",
                              "coloracao": "Coloração pessoal", "mini_cartela": "Moodboard"}[block])
    return {"numero": number, "titulo": title, "bloco": block, "natureza": "historico",
            "campos": ["origem.paginas", "avaliacao." + {"perfil": "identidade", "temperamento": "temperamento",
                                                        "visagismo": "visagismo", "tipologia": "medidas", "coloracao": "coloracao", "mini_cartela": "coloracao"}[block]],
            "revisao_pendente": []}
