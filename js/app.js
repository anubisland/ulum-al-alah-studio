/* ==========================================================================
   Ulum al-Alah Studio — Interactive App Logic (Arabic RTL PWA)
   ========================================================================== */

(() => {
  'use strict';

  const STORAGE_KEY = 'ulum_al_alah_studio_v1';
  const DATA_URL = './data/ulum-al-alah.json';
  const PLAYBACK_RATES = [1, 1.15, 1.3, 0.85];
  let currentRateIndex = 0;
  let lessonAudio = null;

  function formatTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return '00:00';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function stopLessonAudio() {
    if (lessonAudio) {
      lessonAudio.pause();
      lessonAudio.src = '';
      lessonAudio = null;
    }
  }

  const state = {
    data: null,
    currentView: 'overview',
    previousView: 'pillars',
    activePillarFilter: 'all',
    lessonSearch: '',
    activeMaximsTab: 'five',
    activeLingCat: 'all',
    lingSearch: '',
    currentLessonId: null,
    deferredInstallPrompt: null,
    progress: {
      theme: 'light',
      font: 'normal',
      completedLessons: [],
      labAnswers: {},   // { [labId]: { step1: idx, step2: idx } }
      drillAnswers: {}  // { [drillId]: idx }
    }
  };

  /* ------------------------------------------------------------------------
     Helpers & Persistence
     ------------------------------------------------------------------------ */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function loadProgress() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        state.progress = {
          theme: parsed.theme === 'dark' ? 'dark' : 'light',
          font: parsed.font === 'large' ? 'large' : 'normal',
          completedLessons: Array.isArray(parsed.completedLessons) ? parsed.completedLessons : [],
          labAnswers: parsed.labAnswers && typeof parsed.labAnswers === 'object' ? parsed.labAnswers : {},
          drillAnswers: parsed.drillAnswers && typeof parsed.drillAnswers === 'object' ? parsed.drillAnswers : {}
        };
      }
    } catch (_) {
      // Ignore storage errors
    }
  }

  function saveProgress() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.progress));
    } catch (_) {
      // Ignore quota errors
    }
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = $('#toast');
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.hidden = true;
    }, 2600);
  }

  function applyThemeAndFont() {
    const root = document.documentElement;
    root.setAttribute('data-theme', state.progress.theme);
    root.setAttribute('data-font', state.progress.font);
    const metaTheme = $('#metaThemeColor');
    if (metaTheme) {
      metaTheme.setAttribute('content', state.progress.theme === 'dark' ? '#06100d' : '#FAF8F5');
    }
    $$('[data-font]').forEach((btn) => {
      btn.classList.toggle('btn-primary', btn.dataset.font === state.progress.font);
      btn.classList.toggle('btn-outline', btn.dataset.font !== state.progress.font);
    });
  }

  /* ------------------------------------------------------------------------
     Navigation & View Switching
     ------------------------------------------------------------------------ */
  function switchView(viewName, options = {}) {
    const targetId = `view-${viewName}`;
    const targetEl = $(`#${targetId}`);
    if (!targetEl) return;

    if (viewName !== 'lesson') {
      stopLessonAudio();
      state.previousView = viewName;
    }
    state.currentView = viewName;

    $$('.view-section').forEach((sec) => {
      const isTarget = sec.id === targetId;
      sec.hidden = !isTarget;
      sec.classList.toggle('active', isTarget);
    });

    $$('.nav-tab').forEach((tab) => {
      const activeKey = viewName === 'lesson' ? 'pillars' : viewName;
      tab.classList.toggle('active', tab.dataset.view === activeKey);
    });

    if (options.pillarFilter) {
      state.activePillarFilter = options.pillarFilter;
      renderPillarFilters();
      renderLessons();
    }

    if (!options.keepScroll) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  /* ------------------------------------------------------------------------
     Overview View
     ------------------------------------------------------------------------ */
  function renderOverview() {
    const { pillars, lessons, deductionLab, maxims, linguisticExplorer, references } = state.data;

    const completedCount = state.progress.completedLessons.length;
    const statsEl = $('#heroStats');
    statsEl.innerHTML = `
      <div class="stat-tile">
        <span class="stat-value">${lessons.length}</span>
        <span class="stat-label">درس تأصيلي موثّق</span>
      </div>
      <div class="stat-tile">
        <span class="stat-value">${deductionLab.length}</span>
        <span class="stat-label">تدريب استنباطي</span>
      </div>
      <div class="stat-tile">
        <span class="stat-value">${maxims.length} + 5</span>
        <span class="stat-label">قواعد وكليات كبرى</span>
      </div>
      <div class="stat-tile">
        <span class="stat-value">${completedCount} / ${lessons.length}</span>
        <span class="stat-label">تقدمك في الدروس</span>
      </div>
    `;

    const gridEl = $('#overviewPillarsGrid');
    gridEl.innerHTML = pillars
      .map((p) => {
        const count = lessons.filter((l) => l.pillar === p.id).length;
        return `
          <button type="button" class="pillar-card card-${escapeHtml(p.tone)}" data-open-pillar="${escapeHtml(p.id)}">
            <div class="pillar-card-top">
              <span class="pillar-emoji" aria-hidden="true">${escapeHtml(p.emoji)}</span>
              <span class="pillar-count">${count} دروس</span>
            </div>
            <h4>${escapeHtml(p.title)}</h4>
            <p>${escapeHtml(p.tagline)}</p>
          </button>
        `;
      })
      .join('');

    $$('[data-open-pillar]', gridEl).forEach((btn) => {
      btn.addEventListener('click', () => {
        switchView('pillars', { pillarFilter: btn.dataset.openPillar });
      });
    });

    // Keep references and linguistics count fresh if needed
    void linguisticExplorer;
    void references;
  }

  /* ------------------------------------------------------------------------
     Pillars & Lessons View
     ------------------------------------------------------------------------ */
  function renderPillarFilters() {
    const container = $('#pillarFilterPills');
    const pills = [
      { id: 'all', label: 'الكل' },
      ...state.data.pillars.map((p) => ({ id: p.id, label: `${p.emoji} ${p.shortTitle}` }))
    ];

    container.innerHTML = pills
      .map(
        (p) => `
        <button type="button" class="filter-pill ${state.activePillarFilter === p.id ? 'active' : ''}" data-pillar="${escapeHtml(p.id)}">
          ${escapeHtml(p.label)}
        </button>
      `
      )
      .join('');

    $$('.filter-pill', container).forEach((btn) => {
      btn.addEventListener('click', () => {
        state.activePillarFilter = btn.dataset.pillar;
        renderPillarFilters();
        renderLessons();
      });
    });
  }

  function renderLessons() {
    const grid = $('#lessonsGrid');
    const q = state.lessonSearch.trim().toLowerCase();

    const filtered = state.data.lessons.filter((lesson) => {
      const matchPillar = state.activePillarFilter === 'all' || lesson.pillar === state.activePillarFilter;
      if (!matchPillar) return false;
      if (!q) return true;
      const haystack = `${lesson.title} ${lesson.subtitle} ${lesson.summary} ${lesson.badge}`.toLowerCase();
      return haystack.includes(q);
    });

    if (!filtered.length) {
      grid.innerHTML = `<div class="empty-state">لا توجد دروس مطابقة لعبارة البحث الحالية. جرّب كلمة أخرى.</div>`;
      return;
    }

    grid.innerHTML = filtered
      .map((lesson) => {
        const isDone = state.progress.completedLessons.includes(lesson.id);
        return `
          <article class="lesson-card card-${escapeHtml(lesson.tone)}" data-lesson-id="${escapeHtml(lesson.id)}" tabindex="0" role="button">
            <div class="lesson-card-head">
              <span class="lesson-era-chip">${escapeHtml(lesson.badge)}</span>
              ${isDone ? '<span class="done-badge">✓ مكتمل</span>' : ''}
            </div>
            <h3>${escapeHtml(lesson.title)}</h3>
            <p class="lesson-card-sub">${escapeHtml(lesson.subtitle)}</p>
            <div class="lesson-card-foot">
              <span class="audio-badge">🎧 صوتي</span>
              <span>اقرأ واستمع ←</span>
            </div>
          </article>
        `;
      })
      .join('');

    $$('.lesson-card', grid).forEach((card) => {
      const open = () => openLesson(card.dataset.lessonId);
      card.addEventListener('click', open);
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          open();
        }
      });
    });
  }

  function openLesson(lessonId) {
    const lessons = state.data.lessons;
    const idx = lessons.findIndex((l) => l.id === lessonId);
    if (idx === -1) return;

    const lesson = lessons[idx];
    const prevLesson = idx > 0 ? lessons[idx - 1] : null;
    const nextLesson = idx < lessons.length - 1 ? lessons[idx + 1] : null;
    const isDone = state.progress.completedLessons.includes(lesson.id);
    const pillar = state.data.pillars.find((p) => p.id === lesson.pillar);
    const audioSrc = `./audio/${lesson.id}.mp3`;

    stopLessonAudio();
    state.currentLessonId = lessonId;

    const container = $('#lessonDetailContainer');
    container.innerHTML = `
      <article class="lesson-detail-card">
        <div class="lesson-detail-topbar">
          <button type="button" class="btn btn-outline btn-sm" id="backToPillarsBtn">→ العودة إلى الدروس</button>
          <button type="button" class="btn ${isDone ? 'btn-primary' : 'btn-soft-gold'} btn-sm" id="toggleLessonDoneBtn">
            ${isDone ? '✓ تم إتمام الدرس' : '○ تحديد الدرس كمكتمل'}
          </button>
        </div>

        <div class="lesson-card-head">
          <span class="lesson-era-chip">${escapeHtml(pillar ? `${pillar.emoji} ${pillar.title}` : lesson.badge)}</span>
          <span class="lesson-era-chip">${escapeHtml(lesson.badge)}</span>
        </div>

        <h2 class="lesson-detail-title">${escapeHtml(lesson.title)}</h2>
        <p class="lesson-detail-sub">${escapeHtml(lesson.subtitle)}</p>

        <div class="lesson-audio-player" aria-label="مشغل الصوت للدرس">
          <div class="audio-player-head">
            <span class="audio-player-title">🎧 استمع للدرس (بصوت شاكر وتلاوة الشيخ الحصري)</span>
            <button type="button" class="audio-speed-btn" id="audioSpeedBtn" title="سرعة القراءة">${PLAYBACK_RATES[currentRateIndex]}x</button>
          </div>
          <div class="audio-controls-row">
            <button type="button" class="audio-play-btn" id="audioPlayBtn">▶ تشغيل</button>
            <button type="button" class="audio-skip-btn" id="audioBackBtn" title="رجوع 10 ثوانٍ">↺ 10ث</button>
            <button type="button" class="audio-skip-btn" id="audioFwdBtn" title="تقديم 10 ثوانٍ">10ث ↻</button>
            <div class="audio-progress-wrap">
              <input type="range" class="audio-seek" id="audioSeek" min="0" max="100" value="0" step="0.1" aria-label="تقدم الصوت" />
              <span class="audio-time" id="audioTime">00:00 / 00:00</span>
            </div>
          </div>
        </div>

        <div class="detail-block">
          <h4>📌 خلاصة التأصيل العلمي</h4>
          <p>${escapeHtml(lesson.summary)}</p>
        </div>

        <div class="detail-block evidence-quran">
          <h4>📖 الدليل من كتاب الله</h4>
          <p class="quran-text">${escapeHtml(lesson.quran.text)}</p>
          <p class="citation-text">${escapeHtml(lesson.quran.source)}</p>
        </div>

        <div class="detail-block evidence-hadith">
          <h4>🌿 الشاهد من السنة والأثر</h4>
          <p class="quran-text">${escapeHtml(lesson.hadith.text)}</p>
          <p class="citation-text">${escapeHtml(lesson.hadith.source)}</p>
        </div>

        <div class="detail-block">
          <h4>💎 الضوابط والمحاور الرئيسة</h4>
          <ul class="detail-points">
            ${lesson.keyPoints.map((pt) => `<li>${escapeHtml(pt)}</li>`).join('')}
          </ul>
        </div>

        <div class="detail-block evidence-practice">
          <h4>🛠️ تطبيق عملي لطالب العلم</h4>
          <p>${escapeHtml(lesson.practicalStep)}</p>
        </div>

        <div class="detail-block">
          <h4>📚 المصادر والمراجع المعتمدة</h4>
          <div class="ref-chips">
            ${lesson.references.map((r) => `<span class="ref-chip">${escapeHtml(r)}</span>`).join('')}
          </div>
        </div>

        <div class="lesson-nav-bar">
          ${prevLesson ? `<button type="button" class="btn btn-outline btn-sm" data-nav-lesson="${escapeHtml(prevLesson.id)}">→ السابق: ${escapeHtml(prevLesson.badge)}</button>` : '<span></span>'}
          ${nextLesson ? `<button type="button" class="btn btn-primary btn-sm" data-nav-lesson="${escapeHtml(nextLesson.id)}">التالي: ${escapeHtml(nextLesson.badge)} ←</button>` : ''}
        </div>
      </article>
    `;

    // Bind lesson audio player
    const audio = new Audio(audioSrc);
    audio.preload = 'metadata';
    audio.playbackRate = PLAYBACK_RATES[currentRateIndex];
    lessonAudio = audio;

    const playBtn = $('#audioPlayBtn', container);
    const backBtn = $('#audioBackBtn', container);
    const fwdBtn = $('#audioFwdBtn', container);
    const speedBtn = $('#audioSpeedBtn', container);
    const seek = $('#audioSeek', container);
    const timeEl = $('#audioTime', container);

    const updateTimeUI = () => {
      const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
      const cur = audio.currentTime || 0;
      timeEl.textContent = `${formatTime(cur)} / ${formatTime(dur)}`;
      if (dur > 0) seek.value = String((cur / dur) * 100);
    };

    audio.addEventListener('loadedmetadata', updateTimeUI);
    audio.addEventListener('timeupdate', updateTimeUI);
    audio.addEventListener('ended', () => {
      playBtn.textContent = '▶ تشغيل';
    });
    audio.addEventListener('error', () => {
      playBtn.textContent = '⚠ غير متاح';
      showToast('تعذّر تحميل الملف الصوتي لهذا الدرس');
    });

    playBtn.addEventListener('click', async () => {
      if (audio.paused) {
        try {
          await audio.play();
          playBtn.textContent = '⏸ إيقاف مؤقت';
        } catch (_) {
          showToast('تعذّر تشغيل الصوت في المتصفح');
        }
      } else {
        audio.pause();
        playBtn.textContent = '▶ تشغيل';
      }
    });

    backBtn.addEventListener('click', () => {
      audio.currentTime = Math.max(0, (audio.currentTime || 0) - 10);
      updateTimeUI();
    });

    fwdBtn.addEventListener('click', () => {
      const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
      audio.currentTime = Math.min(dur || 0, (audio.currentTime || 0) + 10);
      updateTimeUI();
    });

    speedBtn.addEventListener('click', () => {
      currentRateIndex = (currentRateIndex + 1) % PLAYBACK_RATES.length;
      audio.playbackRate = PLAYBACK_RATES[currentRateIndex];
      speedBtn.textContent = `${PLAYBACK_RATES[currentRateIndex]}x`;
    });

    seek.addEventListener('input', () => {
      const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
      if (dur > 0) {
        audio.currentTime = (Number(seek.value) / 100) * dur;
        updateTimeUI();
      }
    });

    $('#backToPillarsBtn', container).addEventListener('click', () => {
      switchView('pillars');
    });

    $('#toggleLessonDoneBtn', container).addEventListener('click', () => {
      const list = state.progress.completedLessons;
      const pos = list.indexOf(lesson.id);
      if (pos === -1) {
        list.push(lesson.id);
        showToast('أحسنت! تم تسجيل الدرس كمكتمل ✓');
      } else {
        list.splice(pos, 1);
        showToast('تم إلغاء علامة الإتمام عن الدرس');
      }
      saveProgress();
      renderOverview();
      renderLessons();
      openLesson(lesson.id);
    });

    $$('[data-nav-lesson]', container).forEach((btn) => {
      btn.addEventListener('click', () => openLesson(btn.dataset.navLesson));
    });

    switchView('lesson');
  }

  /* ------------------------------------------------------------------------
     Textual Deduction Lab View
     ------------------------------------------------------------------------ */
  function renderLab() {
    const items = state.data.deductionLab;
    const completedCount = items.filter((item) => {
      const ans = state.progress.labAnswers[item.id];
      return ans && typeof ans.step1 === 'number' && typeof ans.step2 === 'number';
    }).length;

    const pct = items.length ? Math.round((completedCount / items.length) * 100) : 0;
    $('#labProgressPill').textContent = `الحالات المكتملة: ${completedCount} / ${items.length}`;
    $('#labProgressText').textContent = `أتممت ${completedCount} من ${items.length} تدريبات استنباطية`;
    $('#labProgressFill').style.width = `${pct}%`;

    const listEl = $('#labList');
    listEl.innerHTML = items
      .map((item, idx) => {
        const ans = state.progress.labAnswers[item.id] || {};
        const step1Done = typeof ans.step1 === 'number';
        const step2Done = typeof ans.step2 === 'number';

        return `
          <article class="lab-card card-${escapeHtml(item.tone)}" data-lab-id="${escapeHtml(item.id)}">
            <div class="lab-card-head">
              <span class="lesson-era-chip">تدريب ${idx + 1} • ${escapeHtml(item.category)}</span>
              <span class="lesson-era-chip">${escapeHtml(item.textType)}</span>
            </div>
            <h3>${escapeHtml(item.title)}</h3>

            <div class="lab-source-box">
              <p class="lab-source-text">${escapeHtml(item.sourceText)}</p>
              <span class="lab-source-ref">${escapeHtml(item.sourceRef)}</span>
            </div>

            <!-- Step 1: Linguistic -->
            <div class="lab-step-block">
              <p class="lab-step-prompt">${escapeHtml(item.step1Linguistic.prompt)}</p>
              <div class="quiz-options">
                ${item.step1Linguistic.options
                  .map((opt, oi) => {
                    let cls = 'quiz-option';
                    if (step1Done) {
                      if (oi === item.step1Linguistic.correctIndex) cls += ' correct';
                      else if (oi === ans.step1) cls += ' wrong';
                    }
                    return `<button type="button" class="${cls}" data-lab-step="step1" data-opt-index="${oi}" ${step1Done ? 'disabled' : ''}>${escapeHtml(opt)}</button>`;
                  })
                  .join('')}
              </div>
              ${
                step1Done
                  ? `<div class="quiz-feedback">
                       <div class="quiz-feedback-status">${ans.step1 === item.step1Linguistic.correctIndex ? '✓ تحليل لغوي دقيق' : '✦ تصويب لغوي'}</div>
                       <div>${escapeHtml(item.step1Linguistic.explanation)}</div>
                     </div>`
                  : ''
              }
            </div>

            <!-- Step 2: Usul Rule (unlocked once step 1 is answered) -->
            ${
              step1Done
                ? `
              <div class="lab-step-block">
                <p class="lab-step-prompt">${escapeHtml(item.step2Usul.prompt)}</p>
                <div class="quiz-options">
                  ${item.step2Usul.options
                    .map((opt, oi) => {
                      let cls = 'quiz-option';
                      if (step2Done) {
                        if (oi === item.step2Usul.correctIndex) cls += ' correct';
                        else if (oi === ans.step2) cls += ' wrong';
                      }
                      return `<button type="button" class="${cls}" data-lab-step="step2" data-opt-index="${oi}" ${step2Done ? 'disabled' : ''}>${escapeHtml(opt)}</button>`;
                    })
                    .join('')}
                </div>
                ${
                  step2Done
                    ? `<div class="quiz-feedback">
                         <div class="quiz-feedback-status">${ans.step2 === item.step2Usul.correctIndex ? '✓ تطبيق أصولي سليم' : '✦ توضيح القاعدة الأصولية'}</div>
                         <div>${escapeHtml(item.step2Usul.explanation)}</div>
                       </div>`
                    : ''
                }
              </div>
            `
                : ''
            }

            <!-- Step 3: Fiqh Ruling (unlocked once step 2 is answered) -->
            ${
              step2Done
                ? `
              <div class="lab-ruling-box">
                <h4>⚖️ الخطوة 3 — الحكم الفقهي المستنبط</h4>
                <p>${escapeHtml(item.step3Ruling.ruling)}</p>
                <div class="lab-citation">📚 التوثيق: ${escapeHtml(item.step3Ruling.citation)}</div>
              </div>
            `
                : ''
            }
          </article>
        `;
      })
      .join('');

    $$('[data-lab-step]', listEl).forEach((btn) => {
      btn.addEventListener('click', () => {
        const card = btn.closest('.lab-card');
        const labId = card.dataset.labId;
        const step = btn.dataset.labStep;
        const optIdx = Number(btn.dataset.optIndex);
        if (!state.progress.labAnswers[labId]) {
          state.progress.labAnswers[labId] = {};
        }
        state.progress.labAnswers[labId][step] = optIdx;
        saveProgress();
        renderLab();
      });
    });
  }

  /* ------------------------------------------------------------------------
     Maxims, Maqasid & Matching Drills View
     ------------------------------------------------------------------------ */
  function renderMaximsSection() {
    const { maxims, maqasidData, maximDrills } = state.data;

    // Update drill score pill
    const correctDrills = maximDrills.filter((d) => state.progress.drillAnswers[d.id] === d.correctIndex).length;
    $('#drillScorePill').textContent = `مطابقة الفروع: ${correctDrills} / ${maximDrills.length}`;

    // Tab visibility
    $('#maximsTabFive').hidden = state.activeMaximsTab !== 'five';
    $('#maximsTabMaqasid').hidden = state.activeMaximsTab !== 'maqasid';
    $('#maximsTabDrills').hidden = state.activeMaximsTab !== 'drills';

    $$('#maximsModePills .filter-pill').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.maximsTab === state.activeMaximsTab);
    });

    // Tab 1: Five Major Maxims
    $('#maximsTabFive').innerHTML = `
      <div class="maxims-grid">
        ${maxims
          .map(
            (m) => `
          <article class="maxim-card card-${escapeHtml(m.tone)}">
            <span class="lesson-era-chip" style="align-self:flex-start">${escapeHtml(m.rank)}</span>
            <h3>${escapeHtml(m.title)}</h3>
            <p class="maxim-meaning">${escapeHtml(m.meaning)}</p>
            <div class="maxim-box">
              <strong>📖 الدليل الشرعي</strong>
              <div>${escapeHtml(m.evidence)}</div>
            </div>
            <div class="maxim-box">
              <strong>🌿 أبرز الفروع الفقهية</strong>
              <ul class="maxim-branches">
                ${m.branches.map((b) => `<li>${escapeHtml(b)}</li>`).join('')}
              </ul>
            </div>
            <div class="maxim-box">
              <strong>⚠️ من المستثنيات والقيود</strong>
              <div>${escapeHtml(m.exceptions)}</div>
            </div>
            <div class="citation-text">📚 ${escapeHtml(m.source)}</div>
          </article>
        `
          )
          .join('')}
      </div>
    `;

    // Tab 2: Maqasid Levels & Five Essentials
    $('#maximsTabMaqasid').innerHTML = `
      <div class="section-head" style="margin-top:0">
        <h3>مراتب المصالح الشرعية الثلاث</h3>
        <p>تتدرج المصالح في الشريعة الإسلامية بحيث يُقدَّم الأعلى مرتبة عند التزاحم.</p>
      </div>
      <div class="maqasid-levels-grid">
        ${maqasidData.levels
          .map(
            (lvl) => `
          <article class="maqasid-level-card card-${escapeHtml(lvl.tone)}">
            <h3>${escapeHtml(lvl.title)}</h3>
            <p>${escapeHtml(lvl.desc)}</p>
          </article>
        `
          )
          .join('')}
      </div>

      <div class="section-head">
        <h3>الكليات الخمس الضرورية (من جانب الوجود وجانب العدم)</h3>
        <p>حفظت الشريعة هذه الضروريات بتقوية أسباب قيامها ودفع أسباب اختلالها.</p>
      </div>
      <div class="essentials-grid">
        ${maqasidData.essentials
          .map(
            (ess) => `
          <article class="essential-card card-${escapeHtml(ess.tone)}">
            <div class="essential-head">
              <span aria-hidden="true">${escapeHtml(ess.icon)}</span>
              <h4>${escapeHtml(ess.title)}</h4>
            </div>
            <div class="maxim-box">
              <strong>✦ من جانب الوجود (التثبيت والإقامة)</strong>
              <div>${escapeHtml(ess.presence)}</div>
            </div>
            <div class="maxim-box">
              <strong>🛡️ من جانب العدم (الحماية والدرء)</strong>
              <div>${escapeHtml(ess.absence)}</div>
            </div>
          </article>
        `
          )
          .join('')}
      </div>
    `;

    // Tab 3: Maxim-to-Branch Matching Drills
    $('#maximsTabDrills').innerHTML = `
      <div class="quiz-progress-card card-sand">
        <div class="panel-head">
          <span>أجبت بشكل صحيح عن ${correctDrills} من ${maximDrills.length} مسائل فقهية</span>
          <button type="button" class="btn btn-outline btn-sm" id="resetDrillsBtn">🔄 إعادة التمرين</button>
        </div>
        <div class="progress-track">
          <div class="progress-fill" style="width:${Math.round((correctDrills / maximDrills.length) * 100)}%"></div>
        </div>
      </div>
      <div class="quiz-list">
        ${maximDrills
          .map((d, idx) => {
            const chosen = state.progress.drillAnswers[d.id];
            const answered = typeof chosen === 'number';
            const tones = ['sage', 'sand', 'sky', 'plum', 'sage', 'sky'];
            const tone = tones[idx % tones.length];
            return `
              <article class="quiz-card card-${tone}" data-drill-id="${escapeHtml(d.id)}">
                <div class="lesson-card-head" style="margin-bottom:0.5rem">
                  <span class="lesson-era-chip">مسألة ${idx + 1}</span>
                </div>
                <h3 class="quiz-q-title">${escapeHtml(d.caseTitle)}</h3>
                <div class="quiz-options">
                  ${d.options
                    .map((opt, oi) => {
                      let cls = 'quiz-option';
                      if (answered) {
                        if (oi === d.correctIndex) cls += ' correct';
                        else if (oi === chosen) cls += ' wrong';
                      }
                      return `<button type="button" class="${cls}" data-drill-opt="${oi}" ${answered ? 'disabled' : ''}>${escapeHtml(opt)}</button>`;
                    })
                    .join('')}
                </div>
                ${
                  answered
                    ? `<div class="quiz-feedback">
                         <div class="quiz-feedback-status">${chosen === d.correctIndex ? '✓ إجابة صحيحة وموفقة' : '✦ القاعدة الصحيحة هي: ' + escapeHtml(d.options[d.correctIndex])}</div>
                         <div>${escapeHtml(d.explanation)}</div>
                       </div>`
                    : ''
                }
              </article>
            `;
          })
          .join('')}
      </div>
    `;

    const resetBtn = $('#resetDrillsBtn');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        state.progress.drillAnswers = {};
        saveProgress();
        renderMaximsSection();
        showToast('تمت إعادة تمرين مطابقة الفروع');
      });
    }

    $$('[data-drill-opt]', $('#maximsTabDrills')).forEach((btn) => {
      btn.addEventListener('click', () => {
        const card = btn.closest('.quiz-card');
        const id = card.dataset.drillId;
        state.progress.drillAnswers[id] = Number(btn.dataset.drillOpt);
        saveProgress();
        renderMaximsSection();
      });
    });
  }

  /* ------------------------------------------------------------------------
     Linguistic Nuance & Particle Explorer View
     ------------------------------------------------------------------------ */
  function renderLinguistics() {
    const grid = $('#lingGrid');
    const q = state.lingSearch.trim().toLowerCase();

    $$('#lingFilterPills .filter-pill').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.lingCat === state.activeLingCat);
    });

    const filtered = state.data.linguisticExplorer.filter((item) => {
      const catMatch = state.activeLingCat === 'all' || item.category === state.activeLingCat;
      if (!catMatch) return false;
      if (!q) return true;
      const hay = `${item.title} ${item.categoryLabel} ${item.comparisonA.label} ${item.comparisonA.example} ${item.comparisonB.label} ${item.comparisonB.example} ${item.impact}`.toLowerCase();
      return hay.includes(q);
    });

    if (!filtered.length) {
      grid.innerHTML = `<div class="empty-state">لا توجد بطاقات لغوية مطابقة للبحث.</div>`;
      return;
    }

    grid.innerHTML = filtered
      .map(
        (item) => `
      <article class="ling-card card-${escapeHtml(item.tone)}">
        <span class="lesson-era-chip" style="align-self:flex-start">${escapeHtml(item.categoryLabel)}</span>
        <h3>${escapeHtml(item.title)}</h3>
        <div class="ling-compare">
          <div class="ling-col">
            <span class="ling-col-label">${escapeHtml(item.comparisonA.label)}</span>
            <p class="ling-col-ex">${escapeHtml(item.comparisonA.example)}</p>
          </div>
          <div class="ling-col">
            <span class="ling-col-label">${escapeHtml(item.comparisonB.label)}</span>
            <p class="ling-col-ex">${escapeHtml(item.comparisonB.example)}</p>
          </div>
        </div>
        <div class="ling-impact">
          <strong>🔍 الأثر التفسيري والفقهي:</strong> ${escapeHtml(item.impact)}
        </div>
        <div class="citation-text">📚 ${escapeHtml(item.source)}</div>
      </article>
    `
      )
      .join('');
  }

  /* ------------------------------------------------------------------------
     References View
     ------------------------------------------------------------------------ */
  function renderReferences() {
    const grid = $('#referencesGrid');
    grid.innerHTML = state.data.references
      .map(
        (ref) => `
      <article class="ref-card card-${escapeHtml(ref.tone)}">
        <span class="ref-cat">${escapeHtml(ref.category)}</span>
        <h3>${escapeHtml(ref.title)}</h3>
        <div class="ref-author">${escapeHtml(ref.author)}</div>
        <p>${escapeHtml(ref.desc)}</p>
      </article>
    `
      )
      .join('');
  }

  /* ------------------------------------------------------------------------
     Global Events, Settings Modal & PWA
     ------------------------------------------------------------------------ */
  function bindEvents() {
    // View navigation triggers
    $$('[data-view]').forEach((el) => {
      el.addEventListener('click', (e) => {
        if (el.tagName === 'A') e.preventDefault();
        switchView(el.dataset.view);
      });
    });

    // Lesson search
    $('#lessonSearchInput')?.addEventListener('input', (e) => {
      state.lessonSearch = e.target.value;
      renderLessons();
    });

    // Reset lab
    $('#resetLabBtn')?.addEventListener('click', () => {
      state.progress.labAnswers = {};
      saveProgress();
      renderLab();
      showToast('تمت إعادة مختبر الاستنباط');
    });

    // Maxims sub-tabs
    $$('#maximsModePills .filter-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.activeMaximsTab = btn.dataset.maximsTab;
        renderMaximsSection();
      });
    });

    // Linguistics filters & search
    $$('#lingFilterPills .filter-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.activeLingCat = btn.dataset.lingCat;
        renderLinguistics();
      });
    });

    $('#lingSearchInput')?.addEventListener('input', (e) => {
      state.lingSearch = e.target.value;
      renderLinguistics();
    });

    // Settings modal
    const modal = $('#settingsModal');
    const closeModal = () => {
      modal.hidden = true;
    };

    $('#openSettingsBtn')?.addEventListener('click', () => {
      modal.hidden = false;
    });
    $('#closeSettingsModalBtn')?.addEventListener('click', closeModal);
    modal?.addEventListener('click', (e) => {
      if (e.target === modal) closeModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && modal && !modal.hidden) closeModal();
    });

    $('#modalThemeToggleBtn')?.addEventListener('click', () => {
      state.progress.theme = state.progress.theme === 'dark' ? 'light' : 'dark';
      saveProgress();
      applyThemeAndFont();
      showToast(state.progress.theme === 'dark' ? 'تم تفعيل الوضع الليلي الهادئ 🌙' : 'تم تفعيل الوضع النهاري الهادئ ☀️');
    });

    $$('[data-font]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.progress.font = btn.dataset.font;
        saveProgress();
        applyThemeAndFont();
        showToast(state.progress.font === 'large' ? 'تم تكبير الخط للقراءة المريحة' : 'تمت العودة لحجم الخط العادي');
      });
    });

    $('#resetProgressBtn')?.addEventListener('click', () => {
      state.progress.completedLessons = [];
      state.progress.labAnswers = {};
      state.progress.drillAnswers = {};
      saveProgress();
      renderOverview();
      renderLessons();
      renderLab();
      renderMaximsSection();
      closeModal();
      showToast('تمت إعادة ضبط جميع بيانات التقدم المحلية');
    });

    // PWA Install prompt
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      state.deferredInstallPrompt = e;
      const installBtn = $('#installPwaBtn');
      if (installBtn) installBtn.hidden = false;
    });

    $('#installPwaBtn')?.addEventListener('click', async () => {
      if (!state.deferredInstallPrompt) return;
      state.deferredInstallPrompt.prompt();
      await state.deferredInstallPrompt.userChoice;
      state.deferredInstallPrompt = null;
      $('#installPwaBtn').hidden = true;
    });
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  /* ------------------------------------------------------------------------
     Bootstrap
     ------------------------------------------------------------------------ */
  async function init() {
    loadProgress();
    applyThemeAndFont();
    bindEvents();
    registerServiceWorker();

    try {
      const res = await fetch(DATA_URL);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      state.data = await res.json();

      renderOverview();
      renderPillarFilters();
      renderLessons();
      renderLab();
      renderMaximsSection();
      renderLinguistics();
      renderReferences();

      $('#loadingState').hidden = true;
      switchView('overview', { keepScroll: true });
    } catch (err) {
      $('#loadingState').innerHTML = `
        <p>تعذّر تحميل بيانات علوم الآلة. يُرجى فتح التطبيق عبر خادم محلي أو GitHub Pages.</p>
        <p class="muted-text">${escapeHtml(err.message)}</p>
      `;
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
