document.addEventListener('DOMContentLoaded', () => {
        // === Theme Toggle ===
    const themeToggle = document.getElementById('theme-toggle');
    const currentTheme = localStorage.getItem('theme') || 'light';
    if (currentTheme === 'dark') {
        document.documentElement.classList.add('dark');
        if (themeToggle) themeToggle.querySelector('span').textContent = 'light_mode';
    }

    if (themeToggle) {
        themeToggle.addEventListener('click', () => {
            document.documentElement.classList.toggle('dark');
            const isDark = document.documentElement.classList.contains('dark');
            localStorage.setItem('theme', isDark ? 'dark' : 'light');
            themeToggle.querySelector('span').textContent = isDark ? 'light_mode' : 'dark_mode';
        });
    }
    
    // === Основні елементи ===
    const form = document.getElementById('analyze-form');
    const btn = document.getElementById('submit-btn');
    const btnText = btn?.querySelector('span:last-child');

    if (!form || !btn || !btnText) {
        console.error('Не знайдено форму аналізу або кнопку.');
        return;
    }

    const states = {
        empty: document.getElementById('empty-state'),
        loading: document.getElementById('loading-state'),
        error: document.getElementById('error-state'),
        success: document.getElementById('success-state')
    };

    const vacancyInput = document.getElementById('vacancy_text');
    const resumeInput = document.getElementById('resume_text');
    const tabButtons = document.querySelectorAll('.tab-btn');
    const pdfUpload = document.getElementById('pdf-upload');

    // === Токен демодоступу ===
    // Токен із URL зберігається в localStorage, після чого прибирається з адреси.
    const urlParams = new URLSearchParams(window.location.search);
    const tokenFromUrl = urlParams.get('token');

    if (tokenFromUrl) {
        localStorage.setItem('demo_token', tokenFromUrl);

        const cleanUrl = new URL(window.location.href);
        cleanUrl.searchParams.delete('token');
        window.history.replaceState({}, document.title, cleanUrl.toString());
    }

    const demoToken = localStorage.getItem('demo_token') || '';

    function getAuthHeaders(contentType = null) {
        const headers = {};

        if (contentType) {
            headers['Content-Type'] = contentType;
        }

        if (demoToken) {
            headers['X-Demo-Token'] = demoToken;
        }

        return headers;
    }

    // === Автовисота текстових полів і лічильники ===
    const DEFAULT_LIMITS = {
        vacancy_text: 4000,
        resume_text: 20000
    };

    function getWordCount(text) {
        const trimmed = text.trim();
        return trimmed ? trimmed.split(/\s+/u).length : 0;
    }

    function updateTextareaState(textarea) {
        if (!textarea) return;

        // Змінюємо висоту відповідно до всього введеного тексту.
        textarea.style.height = 'auto';
        textarea.style.height = `${textarea.scrollHeight}px`;

        const text = textarea.value;
        const charCount = text.length;
        const wordCount = getWordCount(text);
        const limit = Number.parseInt(
            textarea.dataset.limit || textarea.maxLength,
            10
        ) || DEFAULT_LIMITS[textarea.id] || 4000;

        const counter = document.getElementById(`${textarea.id}-counter`);
        if (!counter) return;

        const resumeNote = textarea.id === 'resume_text'
            ? ' (в AI передається близько 2500 символів)'
            : '';

        counter.textContent =
            `Слів: ${wordCount} | Символів: ${charCount} / ${limit}${resumeNote}`;

        counter.classList.remove('limit-warning', 'limit-exceeded');

        if (charCount >= limit) {
            counter.classList.add('limit-exceeded');
        } else if (charCount >= limit * 0.9) {
            counter.classList.add('limit-warning');
        }
    }

    function initializeTextarea(textarea, limit) {
        if (!textarea) return;

        const safeLimit = Number(limit) || DEFAULT_LIMITS[textarea.id] || 4000;
        textarea.maxLength = safeLimit;
        textarea.dataset.limit = String(safeLimit);

        textarea.addEventListener('input', () => updateTextareaState(textarea));
        updateTextareaState(textarea);
    }

    initializeTextarea(vacancyInput, DEFAULT_LIMITS.vacancy_text);
    initializeTextarea(resumeInput, DEFAULT_LIMITS.resume_text);

    // === Відповідь API ===
    async function readApiResponse(response) {
        const contentType = response.headers.get('content-type') || '';

        if (contentType.includes('application/json')) {
            return await response.json();
        }

        const responseText = await response.text();

        return {
            error: {
                message: responseText || 'Сервер повернув некоректну відповідь.'
            }
        };
    }

    // === Перемикання станів ===
    function switchState(activeState) {
        Object.values(states).forEach(element => {
            if (!element) return;
            element.classList.add('hidden');
            element.classList.remove('flex');
        });

        if (activeState) {
            activeState.classList.remove('hidden');

            if (activeState !== states.error) {
                activeState.classList.add('flex');
            }
        }
    }

    // === Мобільні вкладки ===
    const isMobile = () => window.innerWidth < 1024;

    function switchMobileTab(tab) {
        document.body.dataset.activeTab = tab;

        tabButtons.forEach(button => {
            const isActive = button.getAttribute('data-tab') === tab;
            button.setAttribute('aria-selected', isActive ? 'true' : 'false');
        });

        if (isMobile()) {
            window.scrollTo({ top: 0, behavior: 'smooth' });
        }
    }

    if (isMobile()) {
        switchMobileTab('form');
    }

    tabButtons.forEach(button => {
        button.addEventListener('click', () => {
            const tab = button.getAttribute('data-tab');
            if (tab) switchMobileTab(tab);
        });
    });

    window.addEventListener('resize', () => {
        const formPane = document.getElementById('pane-form');
        const resultPane = document.getElementById('pane-result');

        if (!isMobile()) {
            document.body.removeAttribute('data-active-tab');
            if (formPane) formPane.style.display = '';
            if (resultPane) resultPane.style.display = '';
        } else if (!document.body.dataset.activeTab) {
            switchMobileTab('form');
        }
    });

    // === Завантаження обмежень із сервера ===
    fetch('/api/ui-config')
        .then(async response => {
            if (!response.ok) {
                throw new Error('Не вдалося отримати налаштування.');
            }
            return await response.json();
        })
        .then(data => {
            const vacancyLimit = data.vacancy_text?.max_length
                || DEFAULT_LIMITS.vacancy_text;
            const resumeLimit = data.resume_text?.max_length
                || DEFAULT_LIMITS.resume_text;

            if (vacancyInput) {
                vacancyInput.maxLength = vacancyLimit;
                vacancyInput.dataset.limit = String(vacancyLimit);
                updateTextareaState(vacancyInput);
            }

            if (resumeInput) {
                resumeInput.maxLength = resumeLimit;
                resumeInput.dataset.limit = String(resumeLimit);
                updateTextareaState(resumeInput);
            }
        })
        .catch(error => {
            console.warn('Не вдалося завантажити ліміти:', error);
        });

    // === Завантаження PDF ===
    if (pdfUpload) {
        pdfUpload.addEventListener('change', async event => {
            const file = event.target.files?.[0];
            if (!file) return;

            if (!file.name.toLowerCase().endsWith('.pdf')) {
                alert('Будь ласка, виберіть PDF-файл.');
                pdfUpload.value = '';
                return;
            }

            if (!resumeInput) {
                alert('Не знайдено поле для тексту резюме.');
                return;
            }

            const formData = new FormData();
            formData.append('file', file);
            pdfUpload.disabled = true;

            try {
                const response = await fetch('/api/extract-pdf', {
                    method: 'POST',
                    headers: getAuthHeaders(),
                    body: formData
                });

                const data = await readApiResponse(response);

                if (!response.ok) {
                    alert(
                        data.error?.message
                        || data.detail
                        || 'Не вдалося обробити PDF-файл.'
                    );
                    return;
                }

                if (typeof data.text !== 'string' || !data.text.trim()) {
                    alert(
                        'У PDF не знайдено тексту. Можливо, файл містить скановані сторінки.'
                    );
                    return;
                }

                resumeInput.value = data.text;

                // input запускає лічильник та перерахунок висоти після PDF.
                resumeInput.dispatchEvent(new Event('input', { bubbles: true }));

                alert('Текст резюме успішно завантажено.');
            } catch (error) {
                console.error('Помилка завантаження PDF:', error);
                alert(
                    'Помилка з’єднання під час завантаження PDF. Перевірте сервер та мережу.'
                );
            } finally {
                pdfUpload.disabled = false;
            }
        });
    }

    // === Формування тексту зі списку ===
    function getListText(elementId) {
        const element = document.getElementById(elementId);
        if (!element) return '';

        return Array.from(element.children)
            .map(item => item.textContent.trim())
            .filter(Boolean)
            .map(item => `- ${item}`)
            .join('\n');
    }

    // === Формування звіту ===
    function buildReport() {
        const score = document.getElementById('res-score')?.textContent || '—';
        const strengths = getListText('res-strengths');
        const gaps = getListText('res-gaps');
        const questions = getListText('res-questions');
        const suggestionsContainer = document.getElementById('res-suggestions');

        let suggestions = '';
        if (suggestionsContainer) {
            suggestions = Array.from(
                suggestionsContainer.querySelectorAll('.suggestion-item')
            )
                .map(item => {
                    const original =
                        item.querySelector('.original')?.textContent.trim() || '';
                    const suggestion =
                        item.querySelector('.suggestion')?.textContent.trim() || '';

                    return original && suggestion
                        ? `- Було: ${original}\n  Рекомендація: ${suggestion}`
                        : '';
                })
                .filter(Boolean)
                .join('\n');
        }

        const sections = [
            'ЗВІТ ПРО ВІДПОВІДНІСТЬ РЕЗЮМЕ',
            '================================',
            '',
            `Загальний бал: ${score}`,
            '',
            'Сильні сторони:',
            strengths || 'Не зазначено.',
            '',
            'Прогалини:',
            gaps || 'Не зазначено.',
            '',
            'Рекомендації щодо стилю:',
            suggestions || 'Порад немає.',
            '',
            'Питання на співбесіді:',
            questions || 'Не зазначено.',
            ''
        ];

        return sections.join('\n');
    }

    // === Копіювання звіту ===
    const copyBtn = document.getElementById('copy-btn');

    if (copyBtn) {
        copyBtn.addEventListener('click', async event => {
            event.preventDefault();

            try {
                await navigator.clipboard.writeText(buildReport());

                const originalHTML = copyBtn.innerHTML;
                copyBtn.innerHTML =
                    '<span class="material-symbols-outlined">check</span> Скопійовано!';
                copyBtn.disabled = true;

                setTimeout(() => {
                    copyBtn.innerHTML = originalHTML;
                    copyBtn.disabled = false;
                }, 2000);
            } catch (error) {
                console.error('Помилка копіювання:', error);
                alert('Не вдалося скопіювати звіт. Перевірте дозволи браузера.');
            }
        });
    }

    // === Експорт звіту у TXT ===
    function exportReport() {
        const blob = new Blob(
            [buildReport()],
            { type: 'text/plain;charset=utf-8' }
        );

        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'resume_report.txt';

        document.body.appendChild(link);
        link.click();
        link.remove();

        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    document.querySelectorAll('#export-btn, .export-btn').forEach(exportBtn => {
        exportBtn.addEventListener('click', event => {
            event.preventDefault();
            exportReport();
        });
    });

    // === Анімація оцінки ===
    let scoreAnimationFrame = null;

    function animateScore(targetScore) {
        const scoreEl = document.getElementById('res-score');
        const ring = document.querySelector('.score-ring');
        if (!scoreEl) return;

        if (scoreAnimationFrame !== null) {
            cancelAnimationFrame(scoreAnimationFrame);
        }

        const score = Math.max(0, Math.min(100, Number(targetScore) || 0));
        const circumference = 251.2;
        const duration = 1200;
        const start = performance.now();

        scoreEl.textContent = '0%';
        if (ring) ring.style.strokeDashoffset = circumference;

        function frame(now) {
            const progress = Math.min((now - start) / duration, 1);
            const currentScore = Math.round(score * progress);

            scoreEl.textContent = `${currentScore}%`;
            if (ring) {
                ring.style.strokeDashoffset =
                    circumference - (currentScore / 100) * circumference;
            }

            if (progress < 1) {
                scoreAnimationFrame = requestAnimationFrame(frame);
            } else {
                scoreAnimationFrame = null;
            }
        }

        scoreAnimationFrame = requestAnimationFrame(frame);
    }

    // === Рендеринг списків ===
    function renderList(elementId, items, emptyText = '') {
        const list = document.getElementById(elementId);
        if (!list) return;

        list.replaceChildren();

        const validItems = Array.isArray(items)
            ? items.map(item => String(item ?? '').trim()).filter(Boolean)
            : [];

        if (validItems.length === 0) {
            if (emptyText) {
                const li = document.createElement('li');
                li.textContent = emptyText;
                li.classList.add('empty-list-message');
                list.appendChild(li);
            }
            return;
        }

        validItems.forEach(item => {
            const li = document.createElement('li');
            li.textContent = item;
            list.appendChild(li);
        });
    }

    // === Рендеринг рекомендацій ===
    function renderSuggestions(items) {
        const container = document.getElementById('res-suggestions');
        if (!container) return;

        container.replaceChildren();

        const validItems = Array.isArray(items)
            ? items.filter(item =>
                item
                && String(item.original || '').trim()
                && String(item.suggestion || '').trim()
            )
            : [];

        if (validItems.length === 0) {
            const message = document.createElement('p');
            message.className = 'text-sm text-slate-500';
            message.textContent = 'Порад немає.';
            container.appendChild(message);
            return;
        }

        validItems.forEach(item => {
            const div = document.createElement('div');
            div.className = 'suggestion-item';

            const original = document.createElement('span');
            original.className = 'original';
            original.textContent = String(item.original).trim();

            const arrow = document.createTextNode(' → ');

            const suggestion = document.createElement('span');
            suggestion.className = 'suggestion';
            suggestion.textContent = String(item.suggestion).trim();

            div.append(original, arrow, suggestion);
            container.appendChild(div);
        });
    }

    // === Відображення результату ===
        function renderResult(data) {
        animateScore(data.match_score);

        // Токени
        const tokensIn = document.getElementById('res-tokens-in');
        const tokensOut = document.getElementById('res-tokens-out');
        const costEl = document.getElementById('res-cost');
        if (tokensIn) tokensIn.textContent = data.tokens_in || 0;
        if (tokensOut) tokensOut.textContent = data.tokens_out || 0;
        if (costEl) costEl.textContent = '$' + (data.cost_usd || 0).toFixed(4);

        renderList('res-strengths', data.strengths, 'Сильних сторін не зазначено.');
        renderList('res-gaps', data.gaps, 'Прогалин не виявлено.');
        renderSuggestions(data.style_suggestions);
        renderList('res-questions', data.interview_questions, 'Питань не сформовано.');
    }

    // === Сабміт форми ===
    form.addEventListener('submit', async event => {
        event.preventDefault();

        const vacancy = vacancyInput?.value.trim() || '';
        const resume = resumeInput?.value.trim() || '';

        if (!vacancy || !resume) {
            alert('Будь ласка, заповніть обидва поля.');
            return;
        }

        btn.disabled = true;
        btnText.textContent = 'Аналізую...';
        switchState(states.loading);

        if (isMobile()) switchMobileTab('result');

        const subtexts = [
            'Порівнюю ключові слова',
            'Шукаю сильні сторони',
            'Генерую питання',
            'Перевіряю результат'
        ];

        let subtextIndex = 0;
        const loadingSubtext = document.getElementById('loading-subtext');

        if (loadingSubtext) loadingSubtext.textContent = subtexts[0];

        const subtextInterval = setInterval(() => {
            subtextIndex = (subtextIndex + 1) % subtexts.length;
            if (loadingSubtext) {
                loadingSubtext.textContent = subtexts[subtextIndex];
            }
        }, 1500);

        try {
            const response = await fetch('/api/analyze', {
                method: 'POST',
                headers: getAuthHeaders('application/json'),
                body: JSON.stringify({
                    vacancy_text: vacancy,
                    resume_text: resume
                })
            });

            const data = await readApiResponse(response);

            if (!response.ok) {
                switchState(states.error);

                const errorTitle = document.getElementById('error-title');
                const errorMessage = document.getElementById('error-message');
                const requestId = document.getElementById('error-request-id');

                if (response.status === 401) {
                    if (errorTitle) errorTitle.textContent = 'Доступ заборонено';
                    if (errorMessage) {
                        errorMessage.textContent =
                            'Невірний або відсутній токен. Додайте ?token=... до адреси.';
                    }
                    if (requestId) requestId.textContent = '';
                } else {
                    if (errorTitle) {
                        errorTitle.textContent =
                            `Помилка: ${data.error?.kind || 'Невідома'}`;
                    }
                    if (errorMessage) {
                        errorMessage.textContent =
                            data.error?.message
                            || data.detail
                            || 'Щось пішло не так.';
                    }
                    if (requestId) {
                        const id = data.error?.request_id;
                        requestId.textContent = id ? `Request ID: ${id}` : '';
                    }
                }

                return;
            }

            renderResult(data);
            switchState(states.success);

            if (isMobile()) {
                window.scrollTo({ top: 0, behavior: 'smooth' });
            }
        } catch (error) {
            console.error('Помилка аналізу:', error);
            switchState(states.error);

            const errorTitle = document.getElementById('error-title');
            const errorMessage = document.getElementById('error-message');
            const requestId = document.getElementById('error-request-id');

            if (errorTitle) errorTitle.textContent = 'Помилка з’єднання';
            if (errorMessage) {
                errorMessage.textContent =
                    'Не вдалося зв’язатися із сервером. Перевірте мережу.';
            }
            if (requestId) requestId.textContent = '';
        } finally {
            clearInterval(subtextInterval);
            btn.disabled = false;
            btnText.textContent = 'Аналізувати';
        }
    });
});
