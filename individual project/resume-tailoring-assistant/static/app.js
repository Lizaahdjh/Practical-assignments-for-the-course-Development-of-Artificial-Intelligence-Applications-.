
document.addEventListener('DOMContentLoaded', () => {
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

    // === DEMO_TOKEN ===
    // Отримуємо токен з URL (?token=abc) або localStorage.
    const urlParams = new URLSearchParams(window.location.search);
    const tokenFromUrl = urlParams.get('token');

    if (tokenFromUrl) {
        localStorage.setItem('demo_token', tokenFromUrl);

        // Прибираємо токен з адресного рядка після збереження.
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

    // === Допоміжна функція для відповіді API ===
    async function readApiResponse(response) {
        const contentType = response.headers.get('content-type') || '';

        if (contentType.includes('application/json')) {
            return await response.json();
        }

        const text = await response.text();

        return {
            error: {
                message: text || 'Сервер повернув некоректну відповідь.'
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

            button.setAttribute(
                'aria-selected',
                isActive ? 'true' : 'false'
            );
        });
    }

    // Ініціалізація мобільного інтерфейсу.
    if (isMobile()) {
        switchMobileTab('form');
    }

    tabButtons.forEach(button => {
        button.addEventListener('click', () => {
            const tab = button.getAttribute('data-tab');

            if (tab) {
                switchMobileTab(tab);
            }
        });
    });

    // При зміні розміру вікна.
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

    // === Завантаження обмежень з сервера ===
    fetch('/api/ui-config')
        .then(async response => {
            if (!response.ok) {
                throw new Error('Не вдалося отримати налаштування.');
            }

            return await response.json();
        })
        .then(data => {
            if (vacancyInput && data.vacancy_text?.max_length) {
                vacancyInput.maxLength = data.vacancy_text.max_length;
            }

            if (resumeInput && data.resume_text?.max_length) {
                resumeInput.maxLength = data.resume_text.max_length;
            }
        })
        .catch(error => {
            console.warn('Не вдалося завантажити ліміти:', error);
        });

    // === Завантаження PDF ===
    const pdfUpload = document.getElementById('pdf-upload');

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
                    const message =
                        data.error?.message ||
                        data.detail ||
                        'Не вдалося обробити PDF-файл.';

                    alert(message);
                    return;
                }

                if (typeof data.text !== 'string' || !data.text.trim()) {
                    alert(
                        'У PDF не знайдено тексту. ' +
                        'Можливо, файл містить скановані сторінки.'
                    );
                    return;
                }

                resumeInput.value = data.text;
                resumeInput.dispatchEvent(new Event('input', {
                    bubbles: true
                }));

                alert('Текст резюме успішно завантажено.');

            } catch (error) {
                console.error('Помилка завантаження PDF:', error);

                alert(
                    'Помилка з’єднання під час завантаження PDF. ' +
                    'Перевірте сервер та мережу.'
                );
            } finally {
                pdfUpload.disabled = false;
            }
        });
    }

    // === Отримання тексту зі списку ===
    function getListText(elementId) {
        const element = document.getElementById(elementId);

        if (!element) return '';

        return Array.from(element.children)
            .map(item => item.textContent.trim())
            .filter(Boolean)
            .map(item => `- ${item}`)
            .join('\n');
    }

    // === Формування повного звіту ===
    function buildReport() {
        const score =
            document.getElementById('res-score')?.textContent || '—';

        const strengths = getListText('res-strengths');
        const gaps = getListText('res-gaps');
        const questions = getListText('res-questions');

        const suggestionsContainer =
            document.getElementById('res-suggestions');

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

        return [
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
            suggestions || 'Не зазначено.',
            '',
            'Питання на співбесіді:',
            questions || 'Не зазначено.',
            ''
        ].join('\n');
    }

    // === Копіювання звіту ===
    const copyBtn = document.getElementById('copy-btn');

    if (copyBtn) {
        copyBtn.addEventListener('click', async event => {
            event.preventDefault();

            const copyText = buildReport();

            try {
                await navigator.clipboard.writeText(copyText);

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

                alert(
                    'Не вдалося скопіювати звіт. ' +
                    'Перевірте дозволи браузера.'
                );
            }
        });
    }

    // === Експорт звіту у TXT ===
    function exportReport() {
        const report = buildReport();

        const blob = new Blob(
            [report],
            { type: 'text/plain;charset=utf-8' }
        );

        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');

        link.href = url;
        link.download = 'resume_report.txt';

        document.body.appendChild(link);
        link.click();
        link.remove();

        setTimeout(() => {
            URL.revokeObjectURL(url);
        }, 1000);
    }

    // Підтримує одну або кілька кнопок експорту.
    document.querySelectorAll(
        '#export-btn, .export-btn'
    ).forEach(exportBtn => {
        exportBtn.addEventListener('click', event => {
            event.preventDefault();
            exportReport();
        });
    });

    // === Анімація оцінки ===
    function animateScore(targetScore) {
        const scoreEl = document.getElementById('res-score');
        const ring = document.querySelector('.score-ring');

        if (!scoreEl) return;

        const score = Math.max(
            0,
            Math.min(100, Number(targetScore) || 0)
        );

        const circumference = 251.2;

        scoreEl.textContent = '0%';

        if (ring) {
            ring.style.strokeDashoffset = circumference;
        }

        let currentScore = 0;

        const interval = setInterval(() => {
            if (currentScore >= score) {
                clearInterval(interval);

                scoreEl.textContent = `${score}%`;

                if (ring) {
                    ring.style.strokeDashoffset =
                        circumference - (score / 100) * circumference;
                }

                return;
            }

            currentScore++;

            scoreEl.textContent = `${currentScore}%`;

            if (ring) {
                const offset =
                    circumference - (currentScore / 100) * circumference;

                ring.style.strokeDashoffset = offset;
            }
        }, 15);
    }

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

    // === Рендеринг списку ===
    function renderList(elementId, items, emptyText = '') {
        const list = document.getElementById(elementId);

        if (!list) return;

        list.innerHTML = '';

        if (!Array.isArray(items) || items.length === 0) {
            if (emptyText) {
                const li = document.createElement('li');
                li.textContent = emptyText;
                list.appendChild(li);
            }

            return;
        }

        items.forEach(item => {
            const li = document.createElement('li');
            li.textContent = String(item);
            list.appendChild(li);
        });
    }

    // === Рендеринг рекомендацій ===
    function renderSuggestions(items) {
        const container = document.getElementById('res-suggestions');

        if (!container) return;

        container.innerHTML = '';

        if (!Array.isArray(items) || items.length === 0) {
            const message = document.createElement('p');

            message.className = 'text-sm text-slate-500';
            message.textContent = 'Порад немає.';

            container.appendChild(message);
            return;
        }

        items.forEach(item => {
            const div = document.createElement('div');
            div.className = 'suggestion-item';

            const original = document.createElement('span');
            original.className = 'original';
            original.textContent = item.original || '';

            const arrow = document.createTextNode(' → ');

            const suggestion = document.createElement('span');
            suggestion.className = 'suggestion';
            suggestion.textContent = item.suggestion || '';

            div.appendChild(original);
            div.appendChild(arrow);
            div.appendChild(suggestion);

            container.appendChild(div);
        });
    }

    // === Відображення результату ===
    function renderResult(data) {
        animateScore(data.match_score);

        renderList(
            'res-strengths',
            data.strengths,
            'Сильних сторін не зазначено.'
        );

        renderList(
            'res-gaps',
            data.gaps,
            'Прогалин не виявлено.'
        );

        renderSuggestions(data.style_suggestions);

        renderList(
            'res-questions',
            data.interview_questions,
            'Питань не сформовано.'
        );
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

        // На мобільному перемикаємося на вкладку результату.
        if (isMobile()) {
            switchMobileTab('result');
        }

        const subtexts = [
            'Порівнюю ключові слова',
            'Шукаю сильні сторони',
            'Генерую питання',
            'Перевіряю результат'
        ];

        let subtextIndex = 0;

        const loadingSubtext =
            document.getElementById('loading-subtext');

        if (loadingSubtext) {
            loadingSubtext.textContent = subtexts[0];
        }

        const subtextInterval = setInterval(() => {
            subtextIndex = (subtextIndex + 1) % subtexts.length;

            if (loadingSubtext) {
                loadingSubtext.textContent =
                    subtexts[subtextIndex];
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

                if (response.status === 401) {
                    document.getElementById('error-title').textContent =
                        'Доступ заборонено';

                    document.getElementById('error-message').textContent =
                        'Невірний або відсутній токен. ' +
                        'Додайте ?token=... до адреси.';

                    document.getElementById('error-request-id').textContent = '';
                } else {
                    document.getElementById('error-title').textContent =
                        'Помилка: ' + (data.error?.kind || 'Невідома');

                    document.getElementById('error-message').textContent =
                        data.error?.message ||
                        data.detail ||
                        'Щось пішло не так.';

                    document.getElementById('error-request-id').textContent =
                        'Request ID: ' +
                        (data.error?.request_id || 'N/A');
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

            document.getElementById('error-title').textContent =
                'Помилка з’єднання';

            document.getElementById('error-message').textContent =
                'Не вдалося зв’язатися із сервером. Перевірте мережу.';

            document.getElementById('error-request-id').textContent = '';

        } finally {
            clearInterval(subtextInterval);

            btn.disabled = false;
            btnText.textContent = 'Аналізувати';
        }
    });
});
