document.addEventListener('DOMContentLoaded', () => {
    const form = document.getElementById('analyze-form');
    const btn = document.getElementById('submit-btn');
    const btnText = btn.querySelector('span:last-child');

    const states = {
        empty: document.getElementById('empty-state'),
        loading: document.getElementById('loading-state'),
        error: document.getElementById('error-state'),
        success: document.getElementById('success-state')
    };

    // === DEMO_TOKEN: отримуємо з URL (?token=abc) або localStorage ===
    const urlParams = new URLSearchParams(window.location.search);
    const tokenFromUrl = urlParams.get('token');
    if (tokenFromUrl) {
        localStorage.setItem('demo_token', tokenFromUrl);
    }
    const demoToken = localStorage.getItem('demo_token') || '';

    // === Мобільні вкладки ===
    const tabButtons = document.querySelectorAll('.tab-btn');
    const isMobile = () => window.innerWidth < 1024;

    function switchMobileTab(tab) {
        document.body.dataset.activeTab = tab;
        tabButtons.forEach(b => {
            const isActive = b.getAttribute('data-tab') === tab;
            b.setAttribute('aria-selected', isActive ? 'true' : 'false');
        });
    }

    // Ініціалізація при завантаженні
    if (isMobile()) {
        document.body.dataset.activeTab = 'form';
    }

    tabButtons.forEach(b => {
        b.addEventListener('click', () => switchMobileTab(b.getAttribute('data-tab')));
    });

    // При зміні розміру вікна — скидаємо мобільні класи
    window.addEventListener('resize', () => {
        if (!isMobile()) {
            document.body.removeAttribute('data-active-tab');
            document.getElementById('pane-form').style.display = '';
            document.getElementById('pane-result').style.display = '';
        } else if (!document.body.dataset.activeTab) {
            switchMobileTab('form');
        }
    });

    // === Показ стану ===
    function switchState(activeState) {
        Object.values(states).forEach(el => {
            el.classList.add('hidden');
            el.classList.remove('flex');
        });
        if (activeState) {
            activeState.classList.remove('hidden');
            if (activeState !== states.error) {
                activeState.classList.add('flex');
            }
        }
    }

    // === Отримання лімітів з сервера ===
    fetch('/api/ui-config').then(r => r.json()).then(data => {
        document.getElementById('vacancy_text').maxLength = data.vacancy_text.max_length;
        document.getElementById('resume_text').maxLength = data.resume_text.max_length;
    }).catch(e => console.warn("Не вдалося завантажити ліміти", e));

    // === Сабміт ===
    form.addEventListener('submit', async (e) => {
        e.preventDefault();

        const vacancy = document.getElementById('vacancy_text').value.trim();
        const resume = document.getElementById('resume_text').value.trim();

        if (!vacancy || !resume) {
            alert("Будь ласка, заповніть обидва поля.");
            return;
        }

        btn.disabled = true;
        btnText.textContent = 'Аналізую...';
        switchState(states.loading);

        // На мобільному — перемикаємось на вкладку "Результат"
        if (isMobile()) switchMobileTab('result');

        const subtexts = ["Порівнюю ключові слова", "Шукаю сильні сторони", "Генерую питання", "Перевіряю на галюцинації"];
        let subtextIdx = 0;
        const subtextInterval = setInterval(() => {
            subtextIdx = (subtextIdx + 1) % subtexts.length;
            document.getElementById('loading-subtext').textContent = subtexts[subtextIdx];
        }, 1500);

        try {
            // Формуємо заголовки з DEMO_TOKEN (якщо є)
            const headers = { 'Content-Type': 'application/json' };
            if (demoToken) {
                headers['X-Demo-Token'] = demoToken;
            }

            const res = await fetch('/api/analyze', {
                method: 'POST',
                headers: headers,
                body: JSON.stringify({ vacancy_text: vacancy, resume_text: resume })
            });

            const data = await res.json();
            clearInterval(subtextInterval);

            if (!res.ok) {
                switchState(states.error);
                // Обробка 401 (невірний токен) окремо
                if (res.status === 401) {
                    document.getElementById('error-title').textContent = 'Доступ заборонено';
                    document.getElementById('error-message').textContent = 'Невірний або відсутній токен. Додайте ?token=... до адреси.';
                    document.getElementById('error-request-id').textContent = '';
                } else {
                    document.getElementById('error-title').textContent = 'Помилка: ' + (data.error?.kind || 'Невідома');
                    document.getElementById('error-message').textContent = data.error?.message || 'Щось пішло не так.';
                    document.getElementById('error-request-id').textContent = 'Request ID: ' + (data.error?.request_id || 'N/A');
                }
                return;
            }

            renderResult(data);
            switchState(states.success);

        } catch (err) {
            clearInterval(subtextInterval);
            switchState(states.error);
            document.getElementById('error-title').textContent = 'Помилка з\'єднання';
            document.getElementById('error-message').textContent = 'Не вдалося зв\'язатися з сервером. Перевірте мережу.';
            document.getElementById('error-request-id').textContent = '';
        } finally {
            btn.disabled = false;
            btnText.textContent = 'Аналізувати';
        }
    });

    // === Рендеринг результату ===
    function renderResult(data) {
        const scoreEl = document.getElementById('res-score');
        const ring = document.querySelector('.score-ring');
        let currentScore = 0;
        const targetScore = data.match_score;
        const circumference = 251.2;

        const interval = setInterval(() => {
            if (currentScore >= targetScore) {
                clearInterval(interval);
                scoreEl.textContent = targetScore + '%';
                return;
            }
            currentScore++;
            scoreEl.textContent = currentScore + '%';
            const offset = circumference - (currentScore / 100) * circumference;
            ring.style.strokeDashoffset = offset;
        }, 15);

        // Сильні сторони
        const strengthsList = document.getElementById('res-strengths');
        strengthsList.innerHTML = '';
        data.strengths.forEach(s => {
            const li = document.createElement('li');
            li.textContent = s;
            strengthsList.appendChild(li);
        });

        // Прогалини
        const gapsList = document.getElementById('res-gaps');
        gapsList.innerHTML = '';
        if (data.gaps.length === 0) {
            gapsList.innerHTML = '<li>Прогалин не виявлено</li>';
        } else {
            data.gaps.forEach(g => {
                const li = document.createElement('li');
                li.textContent = g;
                gapsList.appendChild(li);
            });
        }

        // Поради
        const suggContainer = document.getElementById('res-suggestions');
        suggContainer.innerHTML = '';
        if (data.style_suggestions.length === 0) {
            suggContainer.innerHTML = '<p class="text-sm text-slate-500">Порад немає.</p>';
        } else {
            data.style_suggestions.forEach(s => {
                const div = document.createElement('div');
                div.className = 'suggestion-item';

                const orig = document.createElement('span');
                orig.className = 'original';
                orig.textContent = s.original;

                const arrow = document.createTextNode('→ ');

                const sugg = document.createElement('span');
                sugg.className = 'suggestion';
                sugg.textContent = s.suggestion;

                div.appendChild(orig);
                div.appendChild(arrow);
                div.appendChild(sugg);
                suggContainer.appendChild(div);
            });
        }

        // Питання
        const qList = document.getElementById('res-questions');
        qList.innerHTML = '';
        data.interview_questions.forEach(q => {
            const li = document.createElement('li');
            li.textContent = q;
            qList.appendChild(li);
        });
    }

    // === Експорт ===
    document.getElementById('export-btn').addEventListener('click', () => {
        const score = document.getElementById('res-score').textContent;
        const strengths = Array.from(document.getElementById('res-strengths').children).map(li => `- ${li.textContent}`).join('\n');
        const gaps = Array.from(document.getElementById('res-gaps').children).map(li => `- ${li.textContent}`).join('\n');
        const questions = Array.from(document.getElementById('res-questions').children).map(li => `- ${li.textContent}`).join('\n');

        const text = `Звіт про відповідність резюме\n=============================\n\nЗагальний бал: ${score}\n\nСильні сторони:\n${strengths}\n\nПрогалини:\n${gaps}\n\nПитання на співбесіді:\n${questions}\n`;

        const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'resume_report.txt';
        a.click();
        URL.revokeObjectURL(url);
    });
});