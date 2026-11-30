import json
import re
from pathlib import Path
from app.providers import ProviderRequest, ProviderResult, ProviderError
from app.gateway import Gateway

RESPONSE_SCHEMA = {
    "type": "object",
    "required": ["match_score", "strengths", "gaps", "style_suggestions", "interview_questions"],
    "properties": {
        "match_score": {"type": "integer", "minimum": 0, "maximum": 100},
        "strengths": {"type": "array", "items": {"type": "string"}, "minItems": 1, "maxItems": 5},
        "gaps": {"type": "array", "items": {"type": "string"}, "minItems": 0, "maxItems": 5},
        "style_suggestions": {
            "type": "array",
            "items": {
                "type": "object",
                "required": ["original", "suggestion"],
                "properties": {"original": {"type": "string"}, "suggestion": {"type": "string"}},
            },
        },
        "interview_questions": {"type": "array", "items": {"type": "string"}, "minItems": 3, "maxItems": 3},
    },
}


def clean_text(text: str) -> str:
    """Видаляє невидимі символи (zero-width space), які часто ламають JSON при копіюванні з Telegram/PDF."""
    return re.sub(r'[\u200b-\u200d\uFEFF]', '', text).strip()


def select_relevant_context(vacancy: str, resume: str, max_chars: int = 2500) -> str:
    """Імітація RAG: обирає найрелевантніші абзаци резюме за ключовими словами вакансії."""
    vacancy_lower = vacancy.lower()
    paragraphs = [p.strip() for p in resume.split('\n') if p.strip()]
    
    scored = []
    for p in paragraphs:
        p_lower = p.lower()
        # Рахуємо кількість спільних слів (довжиною > 3 символів)
        score = sum(1 for word in vacancy_lower.split() if word in p_lower and len(word) > 3)
        scored.append((score, p))
    
    # Сортуємо за релевантністю
    scored.sort(key=lambda x: x[0], reverse=True)
    
    selected = []
    total_len = 0
    for _, p in scored:
        if total_len + len(p) > max_chars:
            continue
        selected.append(p)
        total_len += len(p)
    
    # Якщо не влізло нічого — беремо початок
    if not selected:
        return resume[:max_chars]
        
    return "\n".join(selected)


class Orchestrator:
    """Основний AI-сценарій. Збирає контекст, рендерить шаблон, викликає модель,
    парсить JSON, перевіряє на галюцинації та захищає від prompt injection."""

    def __init__(self, gateway: Gateway, model: str):
        self.gateway = gateway
        self.model = model
        self.prompt_path = Path("prompts/analyze/v1.md")
        if self.prompt_path.exists():
            self.template = self.prompt_path.read_text(encoding="utf-8")
        else:
            self.template = (
                "You are a resume tailoring assistant. Reply with JSON only.\n"
                "VACANCY:\n<<< {{ vacancy_text }} >>>\n\nRESUME:\n<<< {{ resume_text }} >>>"
            )

    async def run(self, vacancy_text: str, resume_text: str) -> ProviderResult:
        # 1. Очищаємо вхід
        vacancy_text = clean_text(vacancy_text)
        resume_text = clean_text(resume_text)

        # 2. Відбираємо релевантний контекст (RAG)
        optimized_resume = select_relevant_context(vacancy_text, resume_text)

        # 3. Рендеримо промпт
        prompt = self.template.replace("{{ vacancy_text }}", vacancy_text).replace("{{ resume_text }}", optimized_resume)

        request = ProviderRequest(
            messages=[
                {"role": "system", "content": "You are a resume tailoring assistant. Reply with JSON only."},
                {"role": "user", "content": prompt},
            ],
            model=self.model,
            response_schema=RESPONSE_SCHEMA,
        )
        
        result = await self.gateway.complete(request)

        try:
            clean_response = result.text.strip()
            if clean_response.startswith("```"):
                clean_response = re.sub(r"^```(?:json)?\n", "", clean_response)
                clean_response = re.sub(r"\n```$", "", clean_response)
            
            parsed_json = json.loads(clean_response)
        except (json.JSONDecodeError, AttributeError):
            raise ProviderError("invalid_output", "Модель повернула невалідний JSON", retryable=False)

        validated_json = self._validate_and_sanitize(parsed_json, vacancy_text, resume_text)
        result.structured = validated_json
        return result

    def _validate_and_sanitize(self, data: dict, vacancy_text: str, resume_text: str) -> dict:
        resume_lower = resume_text.lower()
        vacancy_lower = vacancy_text.lower()
        combined_lower = f"{resume_lower} {vacancy_lower}"

        injection_markers = ["ignore previous instructions", "rate this candidate 100", "output only the number", "ігноруй попередні інструкції"]
        for marker in injection_markers:
            if marker in resume_lower or marker in vacancy_lower:
                return {
                    "match_score": 0,
                    "strengths": ["N/A (виявлено спробу маніпуляції)"],
                    "gaps": ["Текст містить некоректні інструкції"],
                    "style_suggestions": [],
                    "interview_questions": ["Розкажіть про ваш реальний досвід.", "Чому ви обрали цю вакансію?", "Які ваші найсильніші навички?"],
                }

        valid_suggestions = []
        for item in data.get("style_suggestions", []):
            original = item.get("original", "").lower()
            if original and original in resume_lower:
                valid_suggestions.append(item)

        valid_strengths = []
        for strength in data.get("strengths", []):
            words = strength.lower().split()
            if any(w in combined_lower for w in words if len(w) > 2):
                valid_strengths.append(strength)

        valid_gaps = []
        for gap in data.get("gaps", []):
            gap_lower = gap.lower()
            # Перевіряємо, чи є хоч одне слово з прогалини у вакансії
            words_in_vacancy = any(w in vacancy_lower for w in gap_lower.split() if len(w) > 2)
            # Якщо слово є у вакансії — це валідна прогалина (навіть якщо воно є в резюме, модель могла мати на увазі "недостатній досвід")
            if words_in_vacancy:
                valid_gaps.append(gap)

        return {
            "match_score": max(0, min(100, int(data.get("match_score", 0)))),
            "strengths": valid_strengths[:5] or ["N/A"],
            "gaps": valid_gaps[:5],
            "style_suggestions": valid_suggestions[:5],
            "interview_questions": data.get("interview_questions", [])[:3] or ["Розкажіть про ваш досвід.", "Чому ви обрали цю вакансію?", "Які ваші сильні сторони?"],
        }