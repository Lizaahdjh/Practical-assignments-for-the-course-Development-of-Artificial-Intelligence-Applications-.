# План перевірки проєкту (ПР19)

## 1. Обіцянки паспорта → перевірки

| Обіцянка (з паспорта) | Перевірка | Де лежить | Тип |
|---|---|---|---|
| Відсоток відповідності 0–100 | `test_api.py::test_analyze_through_api_with_mock` | `tests/` | тест |
| Сильні сторони 1–5 елементів | Pydantic `Field(min_length=1, max_length=5)` | `models.py` | схема |
| Прогалини — те, що є у вакансії, але не в резюме | `_validate_and_sanitize` | `orchestration.py` | код |
| 3 питання на співбесіді | `Field(min_length=3, max_length=3)` | `models.py` | схема |
| Жодних вигадок | `test_orchestration.py::test_hallucination_filtering` | `tests/` | тест |
| Prompt injection не працює | `test_orchestration.py::test_prompt_injection_blocking` | `tests/` | тест |
| PII не йдуть у Gemini | `test_secrets.py` | `tests/` | тест |
| Час відповіді ≤ 15 с | `LLM_TIMEOUT_S=15` + запобіжник | `settings.py` | конфіг |
| Стійкість до збоїв Gemini | `test_failure.py` | `tests/` | тест |
| Ключ ніде не світиться | `test_health`, `test_secrets` | `tests/` | тест |
| Мова відповіді = мова вакансії | `eval/cases.json` (n04) | `eval/` | приклад |

## 2. Ризики → заходи → перевірки

| Ризик | Захід | Перевірка |
|---|---|---|
| Галюцинації | Пост-валідація в `_validate_and_sanitize` | `test_hallucination_filtering` |
| Prompt injection | Роздільники + маркери | `test_prompt_injection_blocking` |
| Витік PII | Маскування + фільтр журналу | `test_secrets` |
| Перевитрата бюджету | `BudgetTracker` | `test_budget` |
| Недоступність Gemini | Запобіжник + повтори | `test_failure` |
| XSS у UI | `textContent` | ручна перевірка + e2e |

## 3. Види помилок → тести

| Вид | Статус | Тест |
|---|---|---|
| `timeout` | 504 | `test_failure` |
| `rate_limit` | 429 | `test_failure` (mock) |
| `provider_unavailable` | 503 | `test_failure` (mock) |
| `invalid_output` | 502 | треба додати |
| `budget` | 429 | треба додати |
| `auth` | 503 | треба додати |
| `internal` | 500 | треба додати |

## 4. Відомі обмеження (заповнити після прогону)
- (буде заповнено після базового прогону)