"""Seção aprovada como unidade indivisível de referência; sem completar conteúdo."""
MAX_SECTION_CHARACTERS=3000

class SectionTooLarge(ValueError):
    """Requer segmentação editorial explícita; não devolver uma citação parcial."""

def complete_excerpt(body,max_characters=MAX_SECTION_CHARACTERS):
    if not isinstance(body,str):raise TypeError('Seção deve ser texto.')
    normalized=' '.join(body.split())
    if not normalized:raise ValueError('Seção vazia não pode ser citada.')
    if len(normalized)>max_characters:
        raise SectionTooLarge(f'Seção com {len(normalized)} caracteres excede o limite de {max_characters}. Não foi truncada; preparar segmentação editorial antes de utilizá-la.')
    return normalized
