/**
 * صلاتي - Prayer times, reminders, and Quran PDF
 */
(() => {
  'use strict';

  // -------------------- Config --------------------
  const QURAN_PDF_URL = 'https://www.pdfquran.com/download/arabic/standard1-quran.pdf';

  const PRAYERS = [
    { key: 'Fajr',    name: 'الفجر',    icon: 'fajr' },
    { key: 'Sunrise', name: 'الشروق',  icon: 'sunrise', noTrack: true },
    { key: 'Dhuhr',   name: 'الظهر',   icon: 'dhuhr' },
    { key: 'Asr',     name: 'العصر',    icon: 'asr' },
    { key: 'Maghrib', name: 'المغرب',  icon: 'maghrib' },
    { key: 'Isha',    name: 'العشاء',   icon: 'isha' },
  ];

  const TRACKABLE = PRAYERS.filter(p => !p.noTrack);

  const STORAGE = {
    settings: 'salati_settings',
    prayedPrefix: 'salati_prayed_',
    notifiedPrefix: 'salati_notified_',
  };

  const DEFAULT_SETTINGS = {
    mode: 'city', // 'city' | 'coords'
    city: 'Cairo',
    country: 'Egypt',
    latitude: null,
    longitude: null,
    method: 5,
    label: 'القاهرة، مصر',
    reminderMinutes: 30,
    dedication: '',
    autoLocated: false
  };

  // -------------------- State --------------------
  let settings = loadSettings();
  let timings = null;      // { Fajr: '04:12', ... }
  let hijri = null;
  let gregorian = null;
  let meta = null;
  let countdownTimer = null;
  let checkTimer = null;
  let lastFetchedDateKey = null;
  let activePromptPrayer = null;

  // -------------------- Elements --------------------
  const el = {
    nextPrayerName: document.getElementById('nextPrayerName'),
    nextPrayerTime: document.getElementById('nextPrayerTime'),
    cdHours: document.getElementById('cdHours'),
    cdMinutes: document.getElementById('cdMinutes'),
    cdSeconds: document.getElementById('cdSeconds'),
    heroNote: document.getElementById('heroNote'),
    hijriDate: document.getElementById('hijriDate'),
    gregDate: document.getElementById('gregDate'),
    locationName: document.getElementById('locationName'),
    prayersList: document.getElementById('prayersList'),
    dayProgressText: document.getElementById('dayProgressText'),
    refreshBtn: document.getElementById('refreshBtn'),
    notifPermissionBtn: document.getElementById('notifPermissionBtn'),
    notifBtnText: document.getElementById('notifBtnText'),
    notifStatusText: document.getElementById('notifStatusText'),
    notifCta: document.getElementById('notifCta'),
    notifCtaBtn: document.getElementById('notifCtaBtn'),
    installBtn: document.getElementById('installBtn'),
    openMushafBtn: document.getElementById('openMushafBtn'),
    changeLocationBtn: document.getElementById('changeLocationBtn'),
    locationPanel: document.getElementById('locationPanel'),
    closeLocationBtn: document.getElementById('closeLocationBtn'),
    cityInput: document.getElementById('cityInput'),
    countryInput: document.getElementById('countryInput'),
    methodSelect: document.getElementById('methodSelect'),
    reminderMinutesInput: document.getElementById('reminderMinutesInput'),
    dedicationInput: document.getElementById('dedicationInput'),
    saveLocationBtn: document.getElementById('saveLocationBtn'),
    useGpsBtn: document.getElementById('useGpsBtn'),
    locationHint: document.getElementById('locationHint'),
    tasbihCount: document.getElementById('tasbihCount'),
    tasbihLabel: document.getElementById('tasbihLabel'),
    tasbihBtn: document.getElementById('tasbihBtn'),
    tasbihResetBtn: document.getElementById('tasbihResetBtn'),
    tasbihTarget: document.getElementById('tasbihTarget'),
    tasbihDedication: document.getElementById('tasbihDedication'),
    prayerModal: document.getElementById('prayerModal'),
    modalBackdrop: document.getElementById('modalBackdrop'),
    modalTitle: document.getElementById('modalTitle'),
    modalBody: document.getElementById('modalBody'),
    modalPrayedBtn: document.getElementById('modalPrayedBtn'),
    modalLaterBtn: document.getElementById('modalLaterBtn'),
  };

  let deferredInstallPrompt = null;

  // -------------------- Utilities --------------------
  function pad(n) { return String(n).padStart(2, '0'); }

  function todayKey(date = new Date()) {
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }

  function parseTimeToDate(timeStr, baseDate = new Date()) {
    // "04:35" or "04:35 (EET)"
    const clean = String(timeStr).trim().split(' ')[0];
    const parts = clean.split(':');
    const h = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10);
    const d = new Date(baseDate);
    d.setHours(h, m, 0, 0);
    return d;
  }

  function formatTime12(timeStr) {
    const clean = String(timeStr).trim().split(' ')[0];
    const [hStr, mStr] = clean.split(':');
    let h = parseInt(hStr, 10);
    const suffix = h >= 12 ? 'م' : 'ص';
    h = h % 12;
    if (h === 0) h = 12;
    return { time: `${h}:${mStr}`, suffix };
  }

  function formatTime24(timeStr) {
    return String(timeStr).trim().split(' ')[0];
  }

  function toArabicDigits(str) {
    const map = ['٠','١','٢','٣','٤','٥','٦','٧','٨','٩'];
    return String(str).replace(/[0-9]/g, d => map[d]);
  }

  function getPrayerByKey(key) {
    return PRAYERS.find(p => p.key === key);
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // -------------------- Storage --------------------
  function loadSettings() {
    try {
      const raw = localStorage.getItem(STORAGE.settings);
      if (!raw) return { ...DEFAULT_SETTINGS };
      return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  function saveSettings() {
    localStorage.setItem(STORAGE.settings, JSON.stringify(settings));
  }

  function prayedKey(dateKey = todayKey()) {
    return STORAGE.prayedPrefix + dateKey;
  }

  function loadPrayed(dateKey = todayKey()) {
    try {
      const raw = localStorage.getItem(prayedKey(dateKey));
      if (!raw) return {};
      return JSON.parse(raw);
    } catch {
      return {};
    }
  }

  function savePrayed(map, dateKey = todayKey()) {
    localStorage.setItem(prayedKey(dateKey), JSON.stringify(map));
  }

  function isPrayed(prayerKey, dateKey = todayKey()) {
    const map = loadPrayed(dateKey);
    return !!map[prayerKey];
  }

  function setPrayed(prayerKey, value, dateKey = todayKey()) {
    const map = loadPrayed(dateKey);
    map[prayerKey] = !!value;
    savePrayed(map, dateKey);
  }

  function notifiedKey(kind, prayerKey, dateKey = todayKey()) {
    return `${STORAGE.notifiedPrefix}${dateKey}_${prayerKey}_${kind}`;
  }

  function wasNotified(kind, prayerKey, dateKey = todayKey()) {
    return localStorage.getItem(notifiedKey(kind, prayerKey, dateKey)) === '1';
  }

  function markNotified(kind, prayerKey, dateKey = todayKey()) {
    localStorage.setItem(notifiedKey(kind, prayerKey, dateKey), '1');
  }
  // -------------------- Icons --------------------
  function prayerIcon(name) {
    const icons = {
      fajr: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 3v2M5.5 8.5 4 7M18.5 8.5 20 7M3 14h18"/><path d="M7 14a5 5 0 0 1 10 0"/><path d="M2 18h20"/></svg>',
      sunrise: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 4v3M5.5 10.5 4 9M18.5 10.5 20 9M3 16h18"/><path d="M7 16a5 5 0 0 1 10 0"/><path d="M8 20h8"/></svg>',
      dhuhr: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="4"/><path d="M12 2v2.5M12 19.5V22M4.2 4.2l1.8 1.8M18 18l1.8 1.8M2 12h2.5M19.5 12H22M4.2 19.8 6 18M18 6l1.8-1.8"/></svg>',
      asr: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 5v4M12 17v2M6 12h12"/><circle cx="12" cy="12" r="7"/><path d="M16 8 8 16" opacity=".55"/></svg>',
      maghrib: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M3 15h18"/><path d="M7 15a5 5 0 0 1 10 0"/><path d="M12 4v3M6 9l1.5 1.5M18 9l-1.5 1.5"/><path d="M5 19h14"/></svg>',
      isha: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M14.5 3.5A7.5 7.5 0 1 0 20.5 14a6 6 0 1 1-6-10.5z"/><path d="M18 5.5l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6.6-1.4z" fill="currentColor" stroke="none"/></svg>',
    };
    return icons[name] || icons.dhuhr;
  }

  // -------------------- Fetch timings --------------------
  async function fetchTimings() {
    const method = Number(settings.method) || 5;
    let url;
    if (settings.mode === 'coords' && settings.latitude && settings.longitude) {
      const lat = encodeURIComponent(settings.latitude);
      const lon = encodeURIComponent(settings.longitude);
      url = `https://api.aladhan.com/v1/timings?latitude=${lat}&longitude=${lon}&method=${method}`;
    } else {
      const city = encodeURIComponent(settings.city || 'Cairo');
      const country = encodeURIComponent(settings.country || 'Egypt');
      url = `https://api.aladhan.com/v1/timingsByCity?city=${city}&country=${country}&method=${method}`;
    }

    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error('تعذر جلب المواقيت');
    const json = await res.json();
    if (json.code !== 200 || !json.data) throw new Error('استجابة غير صالحة من الخادم');

    timings = json.data.timings;
    hijri = json.data.date && json.data.date.hijri;
    gregorian = json.data.date && json.data.date.gregorian;
    meta = json.data.meta || null;
    lastFetchedDateKey = todayKey();

    // Update location label
    if (settings.mode === 'coords' && settings.label) {
      el.locationName.textContent = settings.label;
    } else {
      const city = settings.city || 'Cairo';
      const country = settings.country || 'Egypt';
      el.locationName.textContent = `${city}، ${country}`;
      settings.label = `${city}، ${country}`;
      saveSettings();
    }

    renderAll();
    scheduleChecks();
    scheduleNativePrayerNotifications();
  }

  // -------------------- Rendering --------------------
  function renderAll() {
    renderDates();
    renderPrayerList();
    updateNextPrayer();
    updateProgress();
  }

  function renderDates() {
    if (hijri) {
      const day = hijri.day;
      const month = hijri.month && (hijri.month.ar || hijri.month.en);
      const year = hijri.year;
      el.hijriDate.textContent = `${toArabicDigits(day)} ${month} ${toArabicDigits(year)} هـ`;
    } else {
      el.hijriDate.textContent = '—';
    }

    const now = new Date();
    const greg = new Intl.DateTimeFormat('ar-EG', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }).format(now);
    el.gregDate.textContent = greg;
  }

  function renderPrayerList() {
    if (!timings) {
      el.prayersList.innerHTML = '<div class="prayer-row"><div class="prayer-info"><p class="prayer-name">جارٍ تحميل المواقيت...</p></div></div>';
      return;
    }

    const now = new Date();
    const dateKey = todayKey(now);
    const next = getNextPrayer(now);
    const prayedMap = loadPrayed(dateKey);

    el.prayersList.innerHTML = PRAYERS.map(p => {
      const t = timings[p.key];
      if (!t) return '';
      const tFmt = formatTime12(t);
      const prayerDate = parseTimeToDate(t, now);
      const isNext = next && next.key === p.key && next.isToday;
      const isPast = prayerDate.getTime() < now.getTime() && !isNext;
      const done = !p.noTrack && !!prayedMap[p.key];
      const isTrackable = !p.noTrack;

      let statusHtml = '';
      if (p.noTrack) {
        statusHtml = '<span class="status-badge" style="background:#f7f9f8;color:#7a8a85;border:1px solid #e6ece9;">وقت الشروق</span>';
      } else if (done) {
        statusHtml = '<span class="status-badge done">تمت الصلاة</span>';
      } else if (isNext) {
        statusHtml = '<span class="status-badge next">القادمة</span>';
      } else if (isPast) {
        statusHtml = '<span class="status-badge missed">لم تُسجَّل</span>';
      } else {
        statusHtml = '<span class="status-badge" style="background:#fafcfb;color:#7a8a85;border:1px solid #e8eeeb;">لاحقًا</span>';
      }

      const toggleHtml = isTrackable
        ? `<button class="pray-toggle ${done ? 'is-done' : ''}" data-prayer="${p.key}" aria-pressed="${done ? 'true' : 'false'}">${done ? '✓ صليتها' : 'هل صليت؟'}</button>`
        : `<span style="min-width:112px"></span>`;

      const rowClasses = [
        'prayer-row',
        isNext ? 'is-next' : '',
        (isPast && !isNext) ? 'is-past' : '',
        done ? 'is-done' : ''
      ].filter(Boolean).join(' ');

      const sub = p.noTrack ? 'وقت الشروق (لا تُصلى صلاة)' : (isNext ? 'الصلاة القادمة' : 'صلاة مفروضة');

      return `
        <div class="${rowClasses}" data-row="${p.key}">
          <div class="prayer-icon" aria-hidden="true">${prayerIcon(p.icon)}</div>
          <div class="prayer-info">
            <p class="prayer-name">${escapeHtml(p.name)}</p>
            <p class="prayer-sub">${sub}</p>
          </div>
          <div class="prayer-time">
            <span>${escapeHtml(tFmt.time)}</span>
            <small>${escapeHtml(tFmt.suffix)}</small>
          </div>
          <div class="prayer-actions">
            ${statusHtml}
            ${toggleHtml}
          </div>
        </div>
      `;
    }).join('');

    // Wire toggle buttons
    el.prayersList.querySelectorAll('.pray-toggle[data-prayer]').forEach(btn => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-prayer');
        togglePrayed(key);
      });
    });
  }

  function updateProgress() {
    const map = loadPrayed(todayKey());
    const doneCount = TRACKABLE.filter(p => !!map[p.key]).length;
    el.dayProgressText.textContent = `${toArabicDigits(doneCount)} / ${toArabicDigits(TRACKABLE.length)}`;
  }
  // -------------------- Next prayer / countdown --------------------
  function getNextPrayer(now = new Date()) {
    if (!timings) return null;
    const today = new Date(now);

    // Look through prayers in order (including sunrise for next-time display, but we prefer obligatory)
    for (const p of PRAYERS) {
      const t = timings[p.key];
      if (!t) continue;
      const d = parseTimeToDate(t, today);
      if (d.getTime() > now.getTime()) {
        return { key: p.key, name: p.name, time: t, date: d, isToday: true, noTrack: !!p.noTrack };
      }
    }

    // All passed: next is Fajr tomorrow
    const fajr = PRAYERS.find(p => p.key === 'Fajr');
    const t = timings[fajr.key];
    const d = parseTimeToDate(t, today);
    d.setDate(d.getDate() + 1);
    return { key: fajr.key, name: fajr.name, time: t, date: d, isToday: false, noTrack: false };
  }

  function updateNextPrayer() {
    if (!timings) return;
    const now = new Date();
    const next = getNextPrayer(now);
    if (!next) return;

    el.nextPrayerName.textContent = next.name;
    const tFmt = formatTime12(next.time);
    const dayLabel = next.isToday ? 'اليوم' : 'غدًا';
    el.nextPrayerTime.textContent = `الساعة ${tFmt.time} ${tFmt.suffix} — ${dayLabel}`;

    // hero note
    if (next.noTrack) {
      el.heroNote.textContent = 'الشروق اقترب. تذكير: صلاة الضحى بعد الشروق من السنن.';
    } else {
      const rm = Math.min(120, Math.max(5, parseInt(settings.reminderMinutes, 10) || 30));
      el.heroNote.textContent = `سنذكرك قبل ${next.name} بـ ${rm} دقيقة، ونذكرك بالصلاة عند الأذان بإذن الله.`;
    }

    // countdown
    const diff = Math.max(0, next.date.getTime() - now.getTime());
    const totalSec = Math.floor(diff / 1000);
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    el.cdHours.textContent = pad(h);
    el.cdMinutes.textContent = pad(m);
    el.cdSeconds.textContent = pad(s);

    // If countdown hit zero, refresh display (but avoid tight loop)
    if (diff <= 0 && lastFetchedDateKey !== todayKey()) {
      fetchTimings().catch(() => {});
    }
  }

  function startCountdown() {
    if (countdownTimer) clearInterval(countdownTimer);
    updateNextPrayer();
    countdownTimer = setInterval(() => {
      updateNextPrayer();
      // also refresh list highlighting every minute boundary
    }, 1000);
  }

  // -------------------- Prayed toggle --------------------
  function togglePrayed(prayerKey, forcedValue) {
    const dateKey = todayKey();
    const current = isPrayed(prayerKey, dateKey);
    const next = typeof forcedValue === 'boolean' ? forcedValue : !current;
    setPrayed(prayerKey, next, dateKey);
    renderPrayerList();
    updateProgress();
    // Reschedule native notifications to reflect prayed status
    scheduleNativePrayerNotifications();
  }

  // -------------------- Notifications --------------------
  function canNotify() {
    return 'Notification' in window && Notification.permission === 'granted';
  }

  function hasCapacitorNotifications() {
    return !!(window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.LocalNotifications);
  }

  async function scheduleNativePrayerNotifications() {
    if (!hasCapacitorNotifications() || !timings) return;
    try {
      const LN = window.Capacitor.Plugins.LocalNotifications;
      const perm = await LN.requestPermissions();
      if (perm.display !== 'granted') return;

      // Cancel previous scheduled ones (ids 100-699 range)
      const pending = await LN.getPending();
      if (pending && pending.notifications && pending.notifications.length) {
        await LN.cancel({ notifications: pending.notifications.map(n => ({ id: n.id })) });
      }

      const now = new Date();
      const dateKey = todayKey(now);
      const notifications = [];
      let id = 100;

      for (const p of TRACKABLE) {
        const t = timings[p.key];
        if (!t) continue;
        const prayerDate = parseTimeToDate(t, now);
        const reminderMinutes = Math.min(120, Math.max(5, parseInt(settings.reminderMinutes, 10) || 30));
        const beforeDate = new Date(prayerDate.getTime() - reminderMinutes * 60000);
        const askDate = new Date(prayerDate.getTime() + 15 * 60000);

        if (beforeDate.getTime() > now.getTime() && !isPrayed(p.key, dateKey)) {
          notifications.push({
            id: id++,
            title: اقتربت صلاة ,
            body: باقي  دقيقة على صلاة . لو ما صليتش قوم صلي.,
            schedule: { at: beforeDate, allowWhileIdle: true },
            smallIcon: 'ic_launcher',
            sound: 'default',
          });
        }
        if (prayerDate.getTime() > now.getTime()) {
          notifications.push({
            id: id++,
            title: حان الآن موعد صلاة ,
            body: حان وقت صلاة . قوم صلِّ الآن.,
            schedule: { at: prayerDate, allowWhileIdle: true },
            smallIcon: 'ic_launcher',
            sound: 'default',
          });
        }
        if (askDate.getTime() > now.getTime() && !isPrayed(p.key, dateKey)) {
          notifications.push({
            id: id++,
            title: هل صليت صلاة ؟,
            body: لو ما صليتش لسه، قوم صلي دلوقتي.,
            schedule: { at: askDate, allowWhileIdle: true },
            smallIcon: 'ic_launcher',
            sound: 'default',
          });
        }
      }

      if (notifications.length > 0) {
        await LN.schedule({ notifications });
        console.log('Scheduled native notifications:', notifications.length);
      }
    } catch (e) {
      console.warn('Native notification scheduling failed', e);
    }
  }

  function updateNotifUI() {
    const supported = ('Notification' in window);
    const perm = supported ? Notification.permission : 'unsupported';

    if (!supported) {
      el.notifBtnText.textContent = 'الإشعارات غير مدعومة';
      el.notifPermissionBtn.classList.add('is-denied');
      el.notifStatusText.textContent = 'المتصفح لا يدعم الإشعارات. يمكنك متابعة المواقيت من داخل التطبيق.';
      if (el.notifCta) el.notifCta.hidden = true;
      return;
    }

    if (perm === 'granted') {
      el.notifBtnText.textContent = 'الإشعارات مفعّلة';
      el.notifPermissionBtn.classList.add('is-on');
      el.notifPermissionBtn.classList.remove('is-denied');
      el.notifStatusText.textContent = 'الإشعارات مفعّلة. سيصلك تذكير قبل الصلاة بالوقت الذي اخترته، وعند الأذان، وبعده.';
      if (el.notifCta) el.notifCta.hidden = true;
    } else if (perm === 'denied') {
      el.notifBtnText.textContent = 'الإشعارات محظورة';
      el.notifPermissionBtn.classList.add('is-denied');
      el.notifPermissionBtn.classList.remove('is-on');
      el.notifStatusText.textContent = 'تم حظر الإشعارات من المتصفح. فعّلها من إعدادات الموقع لتصلك التذكيرات.';
      if (el.notifCta) {
        el.notifCta.hidden = false;
        const t = el.notifCta.querySelector('.notif-cta-title');
        const b = el.notifCta.querySelector('.notif-cta-text');
        if (t) t.textContent = 'الإشعارات محظورة من المتصفح';
        if (b) b.textContent = 'فعّل الإشعارات من إعدادات الموقع (بجانب عنوان الصفحة) ثم أعد تحميل التطبيق لتصلك التذكيرات.';
        if (el.notifCtaBtn) { el.notifCtaBtn.textContent = 'حاول التفعيل'; }
      }
    } else {
      el.notifBtnText.textContent = 'تفعيل الإشعارات';
      el.notifPermissionBtn.classList.remove('is-on', 'is-denied');
      el.notifStatusText.textContent = 'فعّل الإشعارات ليصلك التذكير قبل الصلاة وعند الأذان وبعده.';
      if (el.notifCta) {
        el.notifCta.hidden = false;
        const t = el.notifCta.querySelector('.notif-cta-title');
        const b = el.notifCta.querySelector('.notif-cta-text');
        if (t) t.textContent = 'فعّل الإشعارات عشان يوصلك التذكير بالصلاة';
        if (b) b.textContent = 'التطبيق يذكرك قبل الصلاة بنصف ساعة، وعند الأذان، ويسألك "هل صليت؟" — فعل الإشعارات مرة واحدة.';
        if (el.notifCtaBtn) { el.notifCtaBtn.textContent = 'تفعيل الإشعارات'; }
      }
    }
  }

  async function requestNotificationPermission() {
    // Native (Capacitor) path
    if (hasCapacitorNotifications()) {
      try {
        const LN = window.Capacitor.Plugins.LocalNotifications;
        const perm = await LN.requestPermissions();
        if (perm.display === 'granted') {
          showInAppBanner('تم تفعيل الإشعارات. سيصلك تذكير قبل كل صلاة بنصف ساعة وعند الأذان.');
          await scheduleNativePrayerNotifications();
        } else {
          showInAppBanner('لم يتم منح إذن الإشعارات. فعّلها من إعدادات التطبيق.');
        }
      } catch (e) {
        console.warn('Native permission error', e);
      }
      updateNotifUI();
      return;
    }

    if (!('Notification' in window)) {
      alert('المتصفح لا يدعم الإشعارات.');
      return;
    }
    if (Notification.permission === 'granted') {
      // Send a test-like confirmation
      showNotification('الإشعارات مفعّلة', 'سيصلك تذكير قبل كل صلاة بالوقت الذي اخترته وعند الأذان بإذن الله.', 'test');
      return;
    }
    if (Notification.permission === 'denied') {
      alert('الإشعارات محظورة. من فضلك فعّلها من إعدادات المتصفح لهذا الموقع.');
      return;
    }
    try {
      const perm = await Notification.requestPermission();
      updateNotifUI();
      if (perm === 'granted') {
        showNotification('تم تفعيل الإشعارات', 'سنذكرك قبل الصلاة بالوقت الذي اخترته وعند وقتها بإذن الله.', 'welcome');
      }
    } catch (e) {
      console.warn('Notification permission error', e);
    }
    updateNotifUI();
  }

  function showNotification(title, body, tag) {
    if (!canNotify()) return;
    const options = {
      body,
      tag: tag || ('salati-' + Date.now()),
      renotify: true,
      dir: 'rtl',
      lang: 'ar',
      icon: undefined,
      badge: undefined,
      silent: false,
    };
    try {
      // Prefer service worker notification if available
      if (navigator.serviceWorker && navigator.serviceWorker.controller) {
        navigator.serviceWorker.ready.then(reg => {
          if (reg && reg.showNotification) {
            reg.showNotification(title, options);
          } else {
            new Notification(title, options);
          }
        }).catch(() => new Notification(title, options));
      } else {
        const n = new Notification(title, options);
        n.onclick = () => {
          window.focus();
          n.close();
        };
      }
    } catch (e) {
      console.warn('Notification failed', e);
    }
  }
  // -------------------- Reminder checks --------------------
  function scheduleChecks() {
    if (checkTimer) clearInterval(checkTimer);
    runChecks(); // immediate
    checkTimer = setInterval(runChecks, 30 * 1000);
  }

  function runChecks() {
    if (!timings) return;
    const now = new Date();
    const dateKey = todayKey(now);
    const reminderMinutes = Math.min(120, Math.max(5, parseInt(settings.reminderMinutes, 10) || 30));

    // If day changed, refetch
    if (lastFetchedDateKey && lastFetchedDateKey !== dateKey) {
      fetchTimings().catch(() => {});
      return;
    }

    for (const p of TRACKABLE) {
      const t = timings[p.key];
      if (!t) continue;
      const prayerDate = parseTimeToDate(t, now);
      const prayerMs = prayerDate.getTime();
      const nowMs = now.getTime();
      const diffMs = prayerMs - nowMs; // positive = future
      const diffMin = diffMs / 60000;
      const sinceMin = -diffMin; // positive = past

      const prayed = isPrayed(p.key, dateKey);

      // Before prayer reminder (configurable minutes)
      const beforeKind = `before_${reminderMinutes}`;
      if (diffMin <= reminderMinutes && diffMin > (reminderMinutes - 1.5)) {
        if (!prayed && !wasNotified(beforeKind, p.key, dateKey)) {
          markNotified(beforeKind, p.key, dateKey);
          showNotification(
            `⏰ اقتربت صلاة ${p.name}`,
            `باقي ${reminderMinutes} دقيقة على صلاة ${p.name}. لو ما صليتش قوم صلي.`,
            `salati-before-${p.key}-${dateKey}`
          );
          showInAppBanner(`باقي ${reminderMinutes} دقيقة على صلاة ${p.name}. لو ما صليتش قوم صلي.`);
        }
      }

      // Catch-up: if within reminder window but missed
      if (diffMin > 0 && diffMin < (reminderMinutes - 1.5)) {
        if (!prayed && !wasNotified(beforeKind, p.key, dateKey)) {
          markNotified(beforeKind, p.key, dateKey);
          const minsLeft = Math.ceil(diffMin);
          showNotification(
            `⏰ اقتربت صلاة ${p.name}`,
            `باقي ${minsLeft} دقيقة على صلاة ${p.name}. لو ما صليتش قوم صلي.`,
            `salati-before-${p.key}-${dateKey}`
          );
          showInAppBanner(`باقي ${minsLeft} دقيقة على صلاة ${p.name}. لو ما صليتش قوم صلي.`);
        }
      }

      // At prayer time (window: 0 to 1.5 minutes after)
      if (sinceMin >= 0 && sinceMin < 1.5) {
        if (!wasNotified('at', p.key, dateKey)) {
          markNotified('at', p.key, dateKey);
          showNotification(
            `🕌 حان الآن موعد صلاة ${p.name}`,
            `حان وقت صلاة ${p.name}. قوم صلِّ الآن.`,
            `salati-at-${p.key}-${dateKey}`
          );
          renderPrayerList();
          updateNextPrayer();
        }
      }

      // Ask "did you pray?" 15 minutes after (window: 15 to 16.5 minutes after)
      if (sinceMin >= 15 && sinceMin < 16.5) {
        if (!prayed && !wasNotified('ask', p.key, dateKey)) {
          markNotified('ask', p.key, dateKey);
          showNotification(
            `🤲 هل صليت صلاة ${p.name}؟`,
            `لو ما صليتش لسه، قوم صلي دلوقتي.`,
            `salati-ask-${p.key}-${dateKey}`
          );
          openPrayerPrompt(p.key);
        }
      }
    }

    updateProgress();
  }
  // -------------------- In-app banner / modal --------------------
  let bannerTimer = null;
  function showInAppBanner(message) {
    // Simple banner using the hero note area temporarily + a toast
    let toast = document.getElementById('salatiToast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'salatiToast';
      toast.style.cssText = [
        'position:fixed',
        'bottom:20px',
        'right:20px',
        'left:20px',
        'max-width:520px',
        'margin-inline:auto',
        'background:#0f6a4f',
        'color:#fff',
        'padding:16px 20px',
        'border-radius:14px',
        'box-shadow:0 14px 30px rgba(0,0,0,0.18)',
        'font-family:Cairo, sans-serif',
        'font-size:0.95rem',
        'font-weight:700',
        'line-height:1.7',
        'z-index:300',
        'transform:translateY(20px)',
        'opacity:0',
        'transition:all .25s ease',
        'text-align:center'
      ].join(';');
      document.body.appendChild(toast);
    }
    toast.textContent = message;
    requestAnimationFrame(() => {
      toast.style.opacity = '1';
      toast.style.transform = 'translateY(0)';
    });
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(20px)';
    }, 7000);
  }

  function openPrayerPrompt(prayerKey) {
    const p = getPrayerByKey(prayerKey);
    if (!p) return;
    if (isPrayed(prayerKey, todayKey())) return;
    activePromptPrayer = prayerKey;
    el.modalTitle.textContent = `هل صليت صلاة ${p.name}؟`;
    el.modalBody.textContent = `لو ما صليتش لسه، قوم صلي صلاة ${p.name} الآن ولا تؤخرها.`;
    el.prayerModal.classList.add('is-open');
    el.prayerModal.setAttribute('aria-hidden', 'false');
  }

  function closePrayerPrompt() {
    el.prayerModal.classList.remove('is-open');
    el.prayerModal.setAttribute('aria-hidden', 'true');
    activePromptPrayer = null;
  }
  // -------------------- Location --------------------
  function openLocationPanel() {
    el.locationPanel.hidden = false;
    el.cityInput.value = settings.city || '';
    el.countryInput.value = settings.country || '';
    el.methodSelect.value = String(settings.method || 5);
    el.locationPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function closeLocationPanel() {
    el.locationPanel.hidden = true;
  }

  async function saveManualLocation() {
    const city = el.cityInput.value.trim();
    const country = el.countryInput.value.trim();
    const method = parseInt(el.methodSelect.value, 10) || 5;
    const reminderMinutes = Math.min(120, Math.max(5, parseInt(el.reminderMinutesInput.value, 10) || 30));
    const dedication = (el.dedicationInput.value || '').trim().slice(0, 80);

    if (!city || !country) {
      el.locationHint.textContent = 'من فضلك اكتب المدينة والدولة.';
      return;
    }
    settings.mode = 'city';
    settings.city = city;
    settings.country = country;
    settings.method = method;
    settings.reminderMinutes = reminderMinutes;
    settings.dedication = dedication;
    settings.label = `${city}، ${country}`;
    settings.latitude = null;
    settings.longitude = null;
    saveSettings();
    applyDedication();
    el.locationHint.textContent = 'تم الحفظ. جارٍ تحديث المواقيت...';
    try {
      await fetchTimings();
      el.locationHint.textContent = 'تم تحديث الإعدادات والمواقيت بنجاح.';
      closeLocationPanel();
    } catch (e) {
      el.locationHint.textContent = 'تعذر جلب المواقيت. تأكد من اسم المدينة والدولة وحاول مرة أخرى.';
    }
  }
  async function useGpsLocation(silent) {
    if (!navigator.geolocation) {
      if (!silent) el.locationHint.textContent = 'المتصفح لا يدعم تحديد الموقع.';
      return false;
    }
    if (!silent) el.locationHint.textContent = 'جارٍ تحديد موقعك تلقائيًا...';
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(async (pos) => {
        settings.mode = 'coords';
        settings.latitude = pos.coords.latitude;
        settings.longitude = pos.coords.longitude;
        settings.method = parseInt(el.methodSelect.value, 10) || settings.method || 5;
        settings.reminderMinutes = Math.min(120, Math.max(5, parseInt((el.reminderMinutesInput && el.reminderMinutesInput.value) || settings.reminderMinutes, 10) || 30));
        settings.dedication = ((el.dedicationInput && el.dedicationInput.value) || settings.dedication || '').trim().slice(0, 80);
        settings.label = 'موقعي الحالي';
        settings.autoLocated = true;
        saveSettings();
        try {
          await fetchTimings();
          if (meta && meta.timezone) {
            const tz = meta.timezone.split('/').pop().replace(/_/g, ' ');
            settings.label = `موقعي الحالي (${tz})`;
            saveSettings();
            el.locationName.textContent = settings.label;
          }
          if (!silent) el.locationHint.textContent = 'تم تحديد موقعك وتحديث المواقيت تلقائيًا.';
          if (!silent) closeLocationPanel();
          resolve(true);
        } catch (e) {
          if (!silent) el.locationHint.textContent = 'تم تحديد الموقع لكن تعذر جلب المواقيت. حاول مرة أخرى.';
          resolve(false);
        }
      }, (err) => {
        console.warn('Geolocation error', err);
        if (!silent) el.locationHint.textContent = 'تعذر تحديد الموقع. تأكد من السماح بالوصول للموقع أو أدخل المدينة يدويًا.';
        resolve(false);
      }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 300000 });
    });
  }
  // -------------------- Service Worker (for notifications) --------------------
  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    // Only register when served over http(s)
    if (location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') return;
    navigator.serviceWorker.register('sw.js').catch((err) => {
      console.warn('SW registration failed', err);
    });
  }

  // -------------------- Dedication & Tasbih --------------------
  function applyDedication() {
    const name = (settings.dedication || '').trim();
    if (el.tasbihDedication) {
      el.tasbihDedication.textContent = name ? `صدقة جارية عن: ${name}` : 'اجعل ذكرك صدقة جارية.';
    }
    if (el.dedicationInput && el.dedicationInput.value !== name) {
      el.dedicationInput.value = name;
    }
  }

  function getTasbihKey() { return 'salati_tasbih_count'; }
  function getTasbihTargetKey() { return 'salati_tasbih_target'; }

  function loadTasbih() {
    const count = parseInt(localStorage.getItem(getTasbihKey()) || '0', 10) || 0;
    const target = parseInt(localStorage.getItem(getTasbihTargetKey()) || '100', 10);
    return { count, target: isNaN(target) ? 100 : target };
  }

  function saveTasbih(count, target) {
    localStorage.setItem(getTasbihKey(), String(count));
    localStorage.setItem(getTasbihTargetKey(), String(target));
  }

  function renderTasbih() {
    if (!el.tasbihCount) return;
    const { count, target } = loadTasbih();
    el.tasbihCount.textContent = toArabicDigits(count);
    if (el.tasbihTarget) el.tasbihTarget.value = String(target);
    if (el.tasbihLabel) {
      el.tasbihLabel.textContent = target > 0 ? `من ${toArabicDigits(target)}` : 'بدون هدف';
    }
  }

  function incrementTasbih() {
    const state = loadTasbih();
    state.count += 1;
    saveTasbih(state.count, state.target);
    renderTasbih();
    try { if (navigator.vibrate) navigator.vibrate(18); } catch (_) {}
    if (state.target > 0 && state.count > 0 && state.count % state.target === 0) {
      showInAppBanner('ما شاء الله! أكملت الهدف. تقبل الله منك.');
      try { if (navigator.vibrate) navigator.vibrate([30, 40, 30]); } catch (_) {}
    }
  }

  function resetTasbih() {
    const state = loadTasbih();
    saveTasbih(0, state.target);
    renderTasbih();
  }

  function setTasbihTarget(val) {
    const state = loadTasbih();
    state.target = parseInt(val, 10);
    if (isNaN(state.target)) state.target = 100;
    saveTasbih(state.count, state.target);
    renderTasbih();
  }
/**
 * صلاتي - Prayer times, reminders, and Quran PDF
 */
(() => {
  'use strict';

  // -------------------- Config --------------------
  const QURAN_PDF_URL = 'https://www.pdfquran.com/download/arabic/standard1-quran.pdf';

  const PRAYERS = [
    { key: 'Fajr',    name: 'الفجر',    icon: 'fajr' },
    { key: 'Sunrise', name: 'الشروق',  icon: 'sunrise', noTrack: true },
    { key: 'Dhuhr',   name: 'الظهر',   icon: 'dhuhr' },
    { key: 'Asr',     name: 'العصر',    icon: 'asr' },
    { key: 'Maghrib', name: 'المغرب',  icon: 'maghrib' },
    { key: 'Isha',    name: 'العشاء',   icon: 'isha' },
  ];

  const TRACKABLE = PRAYERS.filter(p => !p.noTrack);

  const STORAGE = {
    settings: 'salati_settings',
    prayedPrefix: 'salati_prayed_',
    notifiedPrefix: 'salati_notified_',
  };

  const DEFAULT_SETTINGS = {
    mode: 'city', // 'city' | 'coords'
    city: 'Cairo',
    country: 'Egypt',
    latitude: null,
    longitude: null,
    method: 5,
    label: 'القاهرة، مصر',
    reminderMinutes: 30,
    dedication: '',
    autoLocated: false
  };

  // -------------------- State --------------------
  let settings = loadSettings();
  let timings = null;      // { Fajr: '04:12', ... }
  let hijri = null;
  let gregorian = null;
  let meta = null;
  let countdownTimer = null;
  let checkTimer = null;
  let lastFetchedDateKey = null;
  let activePromptPrayer = null;

  // -------------------- Elements --------------------
  const el = {
    nextPrayerName: document.getElementById('nextPrayerName'),
    nextPrayerTime: document.getElementById('nextPrayerTime'),
    cdHours: document.getElementById('cdHours'),
    cdMinutes: document.getElementById('cdMinutes'),
    cdSeconds: document.getElementById('cdSeconds'),
    heroNote: document.getElementById('heroNote'),
    hijriDate: document.getElementById('hijriDate'),
    gregDate: document.getElementById('gregDate'),
    locationName: document.getElementById('locationName'),
    prayersList: document.getElementById('prayersList'),
    dayProgressText: document.getElementById('dayProgressText'),
    refreshBtn: document.getElementById('refreshBtn'),
    notifPermissionBtn: document.getElementById('notifPermissionBtn'),
    notifBtnText: document.getElementById('notifBtnText'),
    notifStatusText: document.getElementById('notifStatusText'),
    notifCta: document.getElementById('notifCta'),
    notifCtaBtn: document.getElementById('notifCtaBtn'),
    installBtn: document.getElementById('installBtn'),
    openMushafBtn: document.getElementById('openMushafBtn'),
    changeLocationBtn: document.getElementById('changeLocationBtn'),
    locationPanel: document.getElementById('locationPanel'),
    closeLocationBtn: document.getElementById('closeLocationBtn'),
    cityInput: document.getElementById('cityInput'),
    countryInput: document.getElementById('countryInput'),
    methodSelect: document.getElementById('methodSelect'),
    reminderMinutesInput: document.getElementById('reminderMinutesInput'),
    dedicationInput: document.getElementById('dedicationInput'),
    saveLocationBtn: document.getElementById('saveLocationBtn'),
    useGpsBtn: document.getElementById('useGpsBtn'),
    locationHint: document.getElementById('locationHint'),
    tasbihCount: document.getElementById('tasbihCount'),
    tasbihLabel: document.getElementById('tasbihLabel'),
    tasbihBtn: document.getElementById('tasbihBtn'),
    tasbihResetBtn: document.getElementById('tasbihResetBtn'),
    tasbihTarget: document.getElementById('tasbihTarget'),
    tasbihDedication: document.getElementById('tasbihDedication'),
    prayerModal: document.getElementById('prayerModal'),
    modalBackdrop: document.getElementById('modalBackdrop'),
    modalTitle: document.getElementById('modalTitle'),
    modalBody: document.getElementById('modalBody'),
    modalPrayedBtn: document.getElementById('modalPrayedBtn'),
    modalLaterBtn: document.getElementById('modalLaterBtn'),
  };

  let deferredInstallPrompt = null;

  // -------------------- Utilities --------------------
  function pad(n) { return String(n).padStart(2, '0'); }

  function todayKey(date = new Date()) {
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }

  function parseTimeToDate(timeStr, baseDate = new Date()) {
    // "04:35" or "04:35 (EET)"
    const clean = String(timeStr).trim().split(' ')[0];
    const parts = clean.split(':');
    const h = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10);
    const d = new Date(baseDate);
    d.setHours(h, m, 0, 0);
    return d;
  }

  function formatTime12(timeStr) {
    const clean = String(timeStr).trim().split(' ')[0];
    const [hStr, mStr] = clean.split(':');
    let h = parseInt(hStr, 10);
    const suffix = h >= 12 ? 'م' : 'ص';
    h = h % 12;
    if (h === 0) h = 12;
    return { time: `${h}:${mStr}`, suffix };
  }

  function formatTime24(timeStr) {
    return String(timeStr).trim().split(' ')[0];
  }

  function toArabicDigits(str) {
    const map = ['٠','١','٢','٣','٤','٥','٦','٧','٨','٩'];
    return String(str).replace(/[0-9]/g, d => map[d]);
  }

  function getPrayerByKey(key) {
    return PRAYERS.find(p => p.key === key);
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // -------------------- Storage --------------------
  function loadSettings() {
    try {
      const raw = localStorage.getItem(STORAGE.settings);
      if (!raw) return { ...DEFAULT_SETTINGS };
      return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  function saveSettings() {
    localStorage.setItem(STORAGE.settings, JSON.stringify(settings));
  }

  function prayedKey(dateKey = todayKey()) {
    return STORAGE.prayedPrefix + dateKey;
  }

  function loadPrayed(dateKey = todayKey()) {
    try {
      const raw = localStorage.getItem(prayedKey(dateKey));
      if (!raw) return {};
      return JSON.parse(raw);
    } catch {
      return {};
    }
  }

  function savePrayed(map, dateKey = todayKey()) {
    localStorage.setItem(prayedKey(dateKey), JSON.stringify(map));
  }

  function isPrayed(prayerKey, dateKey = todayKey()) {
    const map = loadPrayed(dateKey);
    return !!map[prayerKey];
  }

  function setPrayed(prayerKey, value, dateKey = todayKey()) {
    const map = loadPrayed(dateKey);
    map[prayerKey] = !!value;
    savePrayed(map, dateKey);
  }

  function notifiedKey(kind, prayerKey, dateKey = todayKey()) {
    return `${STORAGE.notifiedPrefix}${dateKey}_${prayerKey}_${kind}`;
  }

  function wasNotified(kind, prayerKey, dateKey = todayKey()) {
    return localStorage.getItem(notifiedKey(kind, prayerKey, dateKey)) === '1';
  }

  function markNotified(kind, prayerKey, dateKey = todayKey()) {
    localStorage.setItem(notifiedKey(kind, prayerKey, dateKey), '1');
  }
  // -------------------- Icons --------------------
  function prayerIcon(name) {
    const icons = {
      fajr: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 3v2M5.5 8.5 4 7M18.5 8.5 20 7M3 14h18"/><path d="M7 14a5 5 0 0 1 10 0"/><path d="M2 18h20"/></svg>',
      sunrise: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 4v3M5.5 10.5 4 9M18.5 10.5 20 9M3 16h18"/><path d="M7 16a5 5 0 0 1 10 0"/><path d="M8 20h8"/></svg>',
      dhuhr: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="4"/><path d="M12 2v2.5M12 19.5V22M4.2 4.2l1.8 1.8M18 18l1.8 1.8M2 12h2.5M19.5 12H22M4.2 19.8 6 18M18 6l1.8-1.8"/></svg>',
      asr: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 5v4M12 17v2M6 12h12"/><circle cx="12" cy="12" r="7"/><path d="M16 8 8 16" opacity=".55"/></svg>',
      maghrib: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M3 15h18"/><path d="M7 15a5 5 0 0 1 10 0"/><path d="M12 4v3M6 9l1.5 1.5M18 9l-1.5 1.5"/><path d="M5 19h14"/></svg>',
      isha: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M14.5 3.5A7.5 7.5 0 1 0 20.5 14a6 6 0 1 1-6-10.5z"/><path d="M18 5.5l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6.6-1.4z" fill="currentColor" stroke="none"/></svg>',
    };
    return icons[name] || icons.dhuhr;
  }

  // -------------------- Fetch timings --------------------
  async function fetchTimings() {
    const method = Number(settings.method) || 5;
    let url;
    if (settings.mode === 'coords' && settings.latitude && settings.longitude) {
      const lat = encodeURIComponent(settings.latitude);
      const lon = encodeURIComponent(settings.longitude);
      url = `https://api.aladhan.com/v1/timings?latitude=${lat}&longitude=${lon}&method=${method}`;
    } else {
      const city = encodeURIComponent(settings.city || 'Cairo');
      const country = encodeURIComponent(settings.country || 'Egypt');
      url = `https://api.aladhan.com/v1/timingsByCity?city=${city}&country=${country}&method=${method}`;
    }

    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error('تعذر جلب المواقيت');
    const json = await res.json();
    if (json.code !== 200 || !json.data) throw new Error('استجابة غير صالحة من الخادم');

    timings = json.data.timings;
    hijri = json.data.date && json.data.date.hijri;
    gregorian = json.data.date && json.data.date.gregorian;
    meta = json.data.meta || null;
    lastFetchedDateKey = todayKey();

    // Update location label
    if (settings.mode === 'coords' && settings.label) {
      el.locationName.textContent = settings.label;
    } else {
      const city = settings.city || 'Cairo';
      const country = settings.country || 'Egypt';
      el.locationName.textContent = `${city}، ${country}`;
      settings.label = `${city}، ${country}`;
      saveSettings();
    }

    renderAll();
    scheduleChecks();
    scheduleNativePrayerNotifications();
  }

  // -------------------- Rendering --------------------
  function renderAll() {
    renderDates();
    renderPrayerList();
    updateNextPrayer();
    updateProgress();
  }

  function renderDates() {
    if (hijri) {
      const day = hijri.day;
      const month = hijri.month && (hijri.month.ar || hijri.month.en);
      const year = hijri.year;
      el.hijriDate.textContent = `${toArabicDigits(day)} ${month} ${toArabicDigits(year)} هـ`;
    } else {
      el.hijriDate.textContent = '—';
    }

    const now = new Date();
    const greg = new Intl.DateTimeFormat('ar-EG', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }).format(now);
    el.gregDate.textContent = greg;
  }

  function renderPrayerList() {
    if (!timings) {
      el.prayersList.innerHTML = '<div class="prayer-row"><div class="prayer-info"><p class="prayer-name">جارٍ تحميل المواقيت...</p></div></div>';
      return;
    }

    const now = new Date();
    const dateKey = todayKey(now);
    const next = getNextPrayer(now);
    const prayedMap = loadPrayed(dateKey);

    el.prayersList.innerHTML = PRAYERS.map(p => {
      const t = timings[p.key];
      if (!t) return '';
      const tFmt = formatTime12(t);
      const prayerDate = parseTimeToDate(t, now);
      const isNext = next && next.key === p.key && next.isToday;
      const isPast = prayerDate.getTime() < now.getTime() && !isNext;
      const done = !p.noTrack && !!prayedMap[p.key];
      const isTrackable = !p.noTrack;

      let statusHtml = '';
      if (p.noTrack) {
        statusHtml = '<span class="status-badge" style="background:#f7f9f8;color:#7a8a85;border:1px solid #e6ece9;">وقت الشروق</span>';
      } else if (done) {
        statusHtml = '<span class="status-badge done">تمت الصلاة</span>';
      } else if (isNext) {
        statusHtml = '<span class="status-badge next">القادمة</span>';
      } else if (isPast) {
        statusHtml = '<span class="status-badge missed">لم تُسجَّل</span>';
      } else {
        statusHtml = '<span class="status-badge" style="background:#fafcfb;color:#7a8a85;border:1px solid #e8eeeb;">لاحقًا</span>';
      }

      const toggleHtml = isTrackable
        ? `<button class="pray-toggle ${done ? 'is-done' : ''}" data-prayer="${p.key}" aria-pressed="${done ? 'true' : 'false'}">${done ? '✓ صليتها' : 'هل صليت؟'}</button>`
        : `<span style="min-width:112px"></span>`;

      const rowClasses = [
        'prayer-row',
        isNext ? 'is-next' : '',
        (isPast && !isNext) ? 'is-past' : '',
        done ? 'is-done' : ''
      ].filter(Boolean).join(' ');

      const sub = p.noTrack ? 'وقت الشروق (لا تُصلى صلاة)' : (isNext ? 'الصلاة القادمة' : 'صلاة مفروضة');

      return `
        <div class="${rowClasses}" data-row="${p.key}">
          <div class="prayer-icon" aria-hidden="true">${prayerIcon(p.icon)}</div>
          <div class="prayer-info">
            <p class="prayer-name">${escapeHtml(p.name)}</p>
            <p class="prayer-sub">${sub}</p>
          </div>
          <div class="prayer-time">
            <span>${escapeHtml(tFmt.time)}</span>
            <small>${escapeHtml(tFmt.suffix)}</small>
          </div>
          <div class="prayer-actions">
            ${statusHtml}
            ${toggleHtml}
          </div>
        </div>
      `;
    }).join('');

    // Wire toggle buttons
    el.prayersList.querySelectorAll('.pray-toggle[data-prayer]').forEach(btn => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-prayer');
        togglePrayed(key);
      });
    });
  }

  function updateProgress() {
    const map = loadPrayed(todayKey());
    const doneCount = TRACKABLE.filter(p => !!map[p.key]).length;
    el.dayProgressText.textContent = `${toArabicDigits(doneCount)} / ${toArabicDigits(TRACKABLE.length)}`;
  }
  // -------------------- Next prayer / countdown --------------------
  function getNextPrayer(now = new Date()) {
    if (!timings) return null;
    const today = new Date(now);

    // Look through prayers in order (including sunrise for next-time display, but we prefer obligatory)
    for (const p of PRAYERS) {
      const t = timings[p.key];
      if (!t) continue;
      const d = parseTimeToDate(t, today);
      if (d.getTime() > now.getTime()) {
        return { key: p.key, name: p.name, time: t, date: d, isToday: true, noTrack: !!p.noTrack };
      }
    }

    // All passed: next is Fajr tomorrow
    const fajr = PRAYERS.find(p => p.key === 'Fajr');
    const t = timings[fajr.key];
    const d = parseTimeToDate(t, today);
    d.setDate(d.getDate() + 1);
    return { key: fajr.key, name: fajr.name, time: t, date: d, isToday: false, noTrack: false };
  }

  function updateNextPrayer() {
    if (!timings) return;
    const now = new Date();
    const next = getNextPrayer(now);
    if (!next) return;

    el.nextPrayerName.textContent = next.name;
    const tFmt = formatTime12(next.time);
    const dayLabel = next.isToday ? 'اليوم' : 'غدًا';
    el.nextPrayerTime.textContent = `الساعة ${tFmt.time} ${tFmt.suffix} — ${dayLabel}`;

    // hero note
    if (next.noTrack) {
      el.heroNote.textContent = 'الشروق اقترب. تذكير: صلاة الضحى بعد الشروق من السنن.';
    } else {
      const rm = Math.min(120, Math.max(5, parseInt(settings.reminderMinutes, 10) || 30));
      el.heroNote.textContent = `سنذكرك قبل ${next.name} بـ ${rm} دقيقة، ونذكرك بالصلاة عند الأذان بإذن الله.`;
    }

    // countdown
    const diff = Math.max(0, next.date.getTime() - now.getTime());
    const totalSec = Math.floor(diff / 1000);
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    el.cdHours.textContent = pad(h);
    el.cdMinutes.textContent = pad(m);
    el.cdSeconds.textContent = pad(s);

    // If countdown hit zero, refresh display (but avoid tight loop)
    if (diff <= 0 && lastFetchedDateKey !== todayKey()) {
      fetchTimings().catch(() => {});
    }
  }

  function startCountdown() {
    if (countdownTimer) clearInterval(countdownTimer);
    updateNextPrayer();
    countdownTimer = setInterval(() => {
      updateNextPrayer();
      // also refresh list highlighting every minute boundary
    }, 1000);
  }

  // -------------------- Prayed toggle --------------------
  function togglePrayed(prayerKey, forcedValue) {
    const dateKey = todayKey();
    const current = isPrayed(prayerKey, dateKey);
    const next = typeof forcedValue === 'boolean' ? forcedValue : !current;
    setPrayed(prayerKey, next, dateKey);
    renderPrayerList();
    updateProgress();
    // Reschedule native notifications to reflect prayed status
    scheduleNativePrayerNotifications();
  }

  // -------------------- Notifications --------------------
  function canNotify() {
    return 'Notification' in window && Notification.permission === 'granted';
  }

  function hasCapacitorNotifications() {
    return !!(window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.LocalNotifications);
  }

  async function scheduleNativePrayerNotifications() {
    if (!hasCapacitorNotifications() || !timings) return;
    try {
      const LN = window.Capacitor.Plugins.LocalNotifications;
      const perm = await LN.requestPermissions();
      if (perm.display !== 'granted') return;

      // Cancel previous scheduled ones (ids 100-699 range)
      const pending = await LN.getPending();
      if (pending && pending.notifications && pending.notifications.length) {
        await LN.cancel({ notifications: pending.notifications.map(n => ({ id: n.id })) });
      }

      const now = new Date();
      const dateKey = todayKey(now);
      const notifications = [];
      let id = 100;

      for (const p of TRACKABLE) {
        const t = timings[p.key];
        if (!t) continue;
        const prayerDate = parseTimeToDate(t, now);
        const reminderMinutes = Math.min(120, Math.max(5, parseInt(settings.reminderMinutes, 10) || 30));
        const beforeDate = new Date(prayerDate.getTime() - reminderMinutes * 60000);
        const askDate = new Date(prayerDate.getTime() + 15 * 60000);

        if (beforeDate.getTime() > now.getTime() && !isPrayed(p.key, dateKey)) {
          notifications.push({
            id: id++,
            title: اقتربت صلاة ,
            body: باقي  دقيقة على صلاة . لو ما صليتش قوم صلي.,
            schedule: { at: beforeDate, allowWhileIdle: true },
            smallIcon: 'ic_launcher',
            sound: 'default',
          });
        }
        if (prayerDate.getTime() > now.getTime()) {
          notifications.push({
            id: id++,
            title: حان الآن موعد صلاة ,
            body: حان وقت صلاة . قوم صلِّ الآن.,
            schedule: { at: prayerDate, allowWhileIdle: true },
            smallIcon: 'ic_launcher',
            sound: 'default',
          });
        }
        if (askDate.getTime() > now.getTime() && !isPrayed(p.key, dateKey)) {
          notifications.push({
            id: id++,
            title: هل صليت صلاة ؟,
            body: لو ما صليتش لسه، قوم صلي دلوقتي.,
            schedule: { at: askDate, allowWhileIdle: true },
            smallIcon: 'ic_launcher',
            sound: 'default',
          });
        }
      }

      if (notifications.length > 0) {
        await LN.schedule({ notifications });
        console.log('Scheduled native notifications:', notifications.length);
      }
    } catch (e) {
      console.warn('Native notification scheduling failed', e);
    }
  }

  function updateNotifUI() {
    const supported = ('Notification' in window);
    const perm = supported ? Notification.permission : 'unsupported';

    if (!supported) {
      el.notifBtnText.textContent = 'الإشعارات غير مدعومة';
      el.notifPermissionBtn.classList.add('is-denied');
      el.notifStatusText.textContent = 'المتصفح لا يدعم الإشعارات. يمكنك متابعة المواقيت من داخل التطبيق.';
      if (el.notifCta) el.notifCta.hidden = true;
      return;
    }

    if (perm === 'granted') {
      el.notifBtnText.textContent = 'الإشعارات مفعّلة';
      el.notifPermissionBtn.classList.add('is-on');
      el.notifPermissionBtn.classList.remove('is-denied');
      el.notifStatusText.textContent = 'الإشعارات مفعّلة. سيصلك تذكير قبل الصلاة بالوقت الذي اخترته، وعند الأذان، وبعده.';
      if (el.notifCta) el.notifCta.hidden = true;
    } else if (perm === 'denied') {
      el.notifBtnText.textContent = 'الإشعارات محظورة';
      el.notifPermissionBtn.classList.add('is-denied');
      el.notifPermissionBtn.classList.remove('is-on');
      el.notifStatusText.textContent = 'تم حظر الإشعارات من المتصفح. فعّلها من إعدادات الموقع لتصلك التذكيرات.';
      if (el.notifCta) {
        el.notifCta.hidden = false;
        const t = el.notifCta.querySelector('.notif-cta-title');
        const b = el.notifCta.querySelector('.notif-cta-text');
        if (t) t.textContent = 'الإشعارات محظورة من المتصفح';
        if (b) b.textContent = 'فعّل الإشعارات من إعدادات الموقع (بجانب عنوان الصفحة) ثم أعد تحميل التطبيق لتصلك التذكيرات.';
        if (el.notifCtaBtn) { el.notifCtaBtn.textContent = 'حاول التفعيل'; }
      }
    } else {
      el.notifBtnText.textContent = 'تفعيل الإشعارات';
      el.notifPermissionBtn.classList.remove('is-on', 'is-denied');
      el.notifStatusText.textContent = 'فعّل الإشعارات ليصلك التذكير قبل الصلاة وعند الأذان وبعده.';
      if (el.notifCta) {
        el.notifCta.hidden = false;
        const t = el.notifCta.querySelector('.notif-cta-title');
        const b = el.notifCta.querySelector('.notif-cta-text');
        if (t) t.textContent = 'فعّل الإشعارات عشان يوصلك التذكير بالصلاة';
        if (b) b.textContent = 'التطبيق يذكرك قبل الصلاة بنصف ساعة، وعند الأذان، ويسألك "هل صليت؟" — فعل الإشعارات مرة واحدة.';
        if (el.notifCtaBtn) { el.notifCtaBtn.textContent = 'تفعيل الإشعارات'; }
      }
    }
  }

  async function requestNotificationPermission() {
    // Native (Capacitor) path
    if (hasCapacitorNotifications()) {
      try {
        const LN = window.Capacitor.Plugins.LocalNotifications;
        const perm = await LN.requestPermissions();
        if (perm.display === 'granted') {
          showInAppBanner('تم تفعيل الإشعارات. سيصلك تذكير قبل كل صلاة بنصف ساعة وعند الأذان.');
          await scheduleNativePrayerNotifications();
        } else {
          showInAppBanner('لم يتم منح إذن الإشعارات. فعّلها من إعدادات التطبيق.');
        }
      } catch (e) {
        console.warn('Native permission error', e);
      }
      updateNotifUI();
      return;
    }

    if (!('Notification' in window)) {
      alert('المتصفح لا يدعم الإشعارات.');
      return;
    }
    if (Notification.permission === 'granted') {
      // Send a test-like confirmation
      showNotification('الإشعارات مفعّلة', 'سيصلك تذكير قبل كل صلاة بالوقت الذي اخترته وعند الأذان بإذن الله.', 'test');
      return;
    }
    if (Notification.permission === 'denied') {
      alert('الإشعارات محظورة. من فضلك فعّلها من إعدادات المتصفح لهذا الموقع.');
      return;
    }
    try {
      const perm = await Notification.requestPermission();
      updateNotifUI();
      if (perm === 'granted') {
        showNotification('تم تفعيل الإشعارات', 'سنذكرك قبل الصلاة بالوقت الذي اخترته وعند وقتها بإذن الله.', 'welcome');
      }
    } catch (e) {
      console.warn('Notification permission error', e);
    }
    updateNotifUI();
  }

  function showNotification(title, body, tag) {
    if (!canNotify()) return;
    const options = {
      body,
      tag: tag || ('salati-' + Date.now()),
      renotify: true,
      dir: 'rtl',
      lang: 'ar',
      icon: undefined,
      badge: undefined,
      silent: false,
    };
    try {
      // Prefer service worker notification if available
      if (navigator.serviceWorker && navigator.serviceWorker.controller) {
        navigator.serviceWorker.ready.then(reg => {
          if (reg && reg.showNotification) {
            reg.showNotification(title, options);
          } else {
            new Notification(title, options);
          }
        }).catch(() => new Notification(title, options));
      } else {
        const n = new Notification(title, options);
        n.onclick = () => {
          window.focus();
          n.close();
        };
      }
    } catch (e) {
      console.warn('Notification failed', e);
    }
  }
  // -------------------- Reminder checks --------------------
  function scheduleChecks() {
    if (checkTimer) clearInterval(checkTimer);
    runChecks(); // immediate
    checkTimer = setInterval(runChecks, 30 * 1000);
  }

  function runChecks() {
    if (!timings) return;
    const now = new Date();
    const dateKey = todayKey(now);

    // If day changed, refetch
    if (lastFetchedDateKey && lastFetchedDateKey !== dateKey) {
      fetchTimings().catch(() => {});
      return;
    }

    for (const p of TRACKABLE) {
      const t = timings[p.key];
      if (!t) continue;
      const prayerDate = parseTimeToDate(t, now);
      const prayerMs = prayerDate.getTime();
      const nowMs = now.getTime();
      const diffMs = prayerMs - nowMs; // positive = future
      const diffMin = diffMs / 60000;
      const sinceMin = -diffMin; // positive = past

      const prayed = isPrayed(p.key, dateKey);

      // 30 minutes before (window: between 30 and 29 minutes before)
      if (diffMin <= 30 && diffMin > 28.5) {
        if (!prayed && !wasNotified('before30', p.key, dateKey)) {
          markNotified('before30', p.key, dateKey);
          showNotification(
            `⏰ اقتربت صلاة ${p.name}`,
            `باقي نصف ساعة على صلاة ${p.name}. لو ما صليتش قوم صلي.`,
            `salati-before-${p.key}-${dateKey}`
          );
          showInAppBanner(`باقي نصف ساعة على صلاة ${p.name}. لو ما صليتش قوم صلي.`);
        }
      }

      // Catch-up: if within 30 min before but window was missed (e.g. app just opened)
      if (diffMin > 0 && diffMin < 28.5 && diffMin >= 1) {
        if (!prayed && !wasNotified('before30', p.key, dateKey)) {
          markNotified('before30', p.key, dateKey);
          const minsLeft = Math.ceil(diffMin);
          showNotification(
            `⏰ اقتربت صلاة ${p.name}`,
            `باقي ${minsLeft} دقيقة على صلاة ${p.name}. لو ما صليتش قوم صلي.`,
            `salati-before-${p.key}-${dateKey}`
          );
          showInAppBanner(`باقي ${minsLeft} دقيقة على صلاة ${p.name}. لو ما صليتش قوم صلي.`);
        }
      }

      // At prayer time (window: 0 to 1.5 minutes after)
      if (sinceMin >= 0 && sinceMin < 1.5) {
        if (!wasNotified('at', p.key, dateKey)) {
          markNotified('at', p.key, dateKey);
          showNotification(
            `🕌 حان الآن موعد صلاة ${p.name}`,
            `حان وقت صلاة ${p.name}. قوم صلِّ الآن.`,
            `salati-at-${p.key}-${dateKey}`
          );
          // Refresh list to highlight next
          renderPrayerList();
          updateNextPrayer();
        }
      }

      // Ask "did you pray?" 15 minutes after (window: 15 to 16.5 minutes after)
      if (sinceMin >= 15 && sinceMin < 16.5) {
        if (!prayed && !wasNotified('ask', p.key, dateKey)) {
          markNotified('ask', p.key, dateKey);
          showNotification(
            `🤲 هل صليت صلاة ${p.name}؟`,
            `لو ما صليتش لسه، قوم صلي دلوقتي.`,
            `salati-ask-${p.key}-${dateKey}`
          );
          openPrayerPrompt(p.key);
        }
      }
    }

    // Update countdown/list occasionally (also handled by 1s timer, but this keeps list fresh)
    updateProgress();
  }

  // -------------------- In-app banner / modal --------------------
  let bannerTimer = null;
  function showInAppBanner(message) {
    // Simple banner using the hero note area temporarily + a toast
    let toast = document.getElementById('salatiToast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'salatiToast';
      toast.style.cssText = [
        'position:fixed',
        'bottom:20px',
        'right:20px',
        'left:20px',
        'max-width:520px',
        'margin-inline:auto',
        'background:#0f6a4f',
        'color:#fff',
        'padding:16px 20px',
        'border-radius:14px',
        'box-shadow:0 14px 30px rgba(0,0,0,0.18)',
        'font-family:Cairo, sans-serif',
        'font-size:0.95rem',
        'font-weight:700',
        'line-height:1.7',
        'z-index:300',
        'transform:translateY(20px)',
        'opacity:0',
        'transition:all .25s ease',
        'text-align:center'
      ].join(';');
      document.body.appendChild(toast);
    }
    toast.textContent = message;
    requestAnimationFrame(() => {
      toast.style.opacity = '1';
      toast.style.transform = 'translateY(0)';
    });
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(20px)';
    }, 7000);
  }

  function openPrayerPrompt(prayerKey) {
    const p = getPrayerByKey(prayerKey);
    if (!p) return;
    if (isPrayed(prayerKey, todayKey())) return;
    activePromptPrayer = prayerKey;
    el.modalTitle.textContent = `هل صليت صلاة ${p.name}؟`;
    el.modalBody.textContent = `لو ما صليتش لسه، قوم صلي صلاة ${p.name} الآن ولا تؤخرها.`;
    el.prayerModal.classList.add('is-open');
    el.prayerModal.setAttribute('aria-hidden', 'false');
  }

  function closePrayerPrompt() {
    el.prayerModal.classList.remove('is-open');
    el.prayerModal.setAttribute('aria-hidden', 'true');
    activePromptPrayer = null;
  }
  // -------------------- Location --------------------
  function openLocationPanel() {
    el.locationPanel.hidden = false;
    el.cityInput.value = settings.city || '';
    el.countryInput.value = settings.country || '';
    el.methodSelect.value = String(settings.method || 5);
    el.locationPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function closeLocationPanel() {
    el.locationPanel.hidden = true;
  }

  async function saveManualLocation() {
    const city = el.cityInput.value.trim();
    const country = el.countryInput.value.trim();
    const method = parseInt(el.methodSelect.value, 10) || 5;
    const reminderMinutes = Math.min(120, Math.max(5, parseInt(el.reminderMinutesInput.value, 10) || 30));
    const dedication = (el.dedicationInput.value || '').trim().slice(0, 80);

    if (!city || !country) {
      el.locationHint.textContent = 'من فضلك اكتب المدينة والدولة.';
      return;
    }
    settings.mode = 'city';
    settings.city = city;
    settings.country = country;
    settings.method = method;
    settings.reminderMinutes = reminderMinutes;
    settings.dedication = dedication;
    settings.label = `${city}، ${country}`;
    settings.latitude = null;
    settings.longitude = null;
    saveSettings();
    applyDedication();
    el.locationHint.textContent = 'تم الحفظ. جارٍ تحديث المواقيت...';
    try {
      await fetchTimings();
      el.locationHint.textContent = 'تم تحديث الإعدادات والمواقيت بنجاح.';
      closeLocationPanel();
    } catch (e) {
      el.locationHint.textContent = 'تعذر جلب المواقيت. تأكد من اسم المدينة والدولة وحاول مرة أخرى.';
    }
  }
  async function useGpsLocation(silent) {
    if (!navigator.geolocation) {
      if (!silent) el.locationHint.textContent = 'المتصفح لا يدعم تحديد الموقع.';
      return false;
    }
    if (!silent) el.locationHint.textContent = 'جارٍ تحديد موقعك تلقائيًا...';
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(async (pos) => {
        settings.mode = 'coords';
        settings.latitude = pos.coords.latitude;
        settings.longitude = pos.coords.longitude;
        settings.method = parseInt(el.methodSelect.value, 10) || settings.method || 5;
        settings.reminderMinutes = Math.min(120, Math.max(5, parseInt((el.reminderMinutesInput && el.reminderMinutesInput.value) || settings.reminderMinutes, 10) || 30));
        settings.dedication = ((el.dedicationInput && el.dedicationInput.value) || settings.dedication || '').trim().slice(0, 80);
        settings.label = 'موقعي الحالي';
        settings.autoLocated = true;
        saveSettings();
        try {
          await fetchTimings();
          if (meta && meta.timezone) {
            const tz = meta.timezone.split('/').pop().replace(/_/g, ' ');
            settings.label = `موقعي الحالي (${tz})`;
            saveSettings();
            el.locationName.textContent = settings.label;
          }
          if (!silent) el.locationHint.textContent = 'تم تحديد موقعك وتحديث المواقيت تلقائيًا.';
          if (!silent) closeLocationPanel();
          resolve(true);
        } catch (e) {
          if (!silent) el.locationHint.textContent = 'تم تحديد الموقع لكن تعذر جلب المواقيت. حاول مرة أخرى.';
          resolve(false);
        }
      }, (err) => {
        console.warn('Geolocation error', err);
        if (!silent) el.locationHint.textContent = 'تعذر تحديد الموقع. تأكد من السماح بالوصول للموقع أو أدخل المدينة يدويًا.';
        resolve(false);
      }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 300000 });
    });
  }
  // -------------------- Service Worker (for notifications) --------------------
  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    // Only register when served over http(s)
    if (location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') return;
    navigator.serviceWorker.register('sw.js').catch((err) => {
      console.warn('SW registration failed', err);
    });
  }

  // -------------------- Wire events --------------------
  function wireEvents() {
    el.refreshBtn.addEventListener('click', async () => {
      el.refreshBtn.disabled = true;
      try {
        await fetchTimings();
        showInAppBanner('تم تحديث المواقيت.');
      } catch (e) {
        showInAppBanner('تعذر تحديث المواقيت. تأكد من الاتصال بالإنترنت.');
      } finally {
        el.refreshBtn.disabled = false;
      }
    });

    el.notifPermissionBtn.addEventListener('click', requestNotificationPermission);
    if (el.notifCtaBtn) el.notifCtaBtn.addEventListener('click', requestNotificationPermission);

    // Tasbih
    if (el.tasbihBtn) el.tasbihBtn.addEventListener('click', incrementTasbih);
    if (el.tasbihResetBtn) el.tasbihResetBtn.addEventListener('click', resetTasbih);
    if (el.tasbihTarget) el.tasbihTarget.addEventListener('change', (e) => setTasbihTarget(e.target.value));

    // Install prompt (PWA)
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      if (el.installBtn) el.installBtn.hidden = false;
    });
    if (el.installBtn) {
      el.installBtn.addEventListener('click', async () => {
        if (!deferredInstallPrompt) {
          showInAppBanner('لتثبيت التطبيق: من قائمة المتصفح اختر "إضافة إلى الشاشة الرئيسية".');
          return;
        }
        deferredInstallPrompt.prompt();
        try { await deferredInstallPrompt.userChoice; } catch (_) {}
        deferredInstallPrompt = null;
        el.installBtn.hidden = true;
      });
    }
    window.addEventListener('appinstalled', () => {
      deferredInstallPrompt = null;
      if (el.installBtn) el.installBtn.hidden = true;
      showInAppBanner('تم تثبيت التطبيق بنجاح.');
    });

    el.openMushafBtn.addEventListener('click', () => {
      window.open(QURAN_PDF_URL, '_blank', 'noopener');
    });

    el.changeLocationBtn.addEventListener('click', () => {
      if (el.locationPanel.hidden) openLocationPanel();
      else closeLocationPanel();
    });
    el.closeLocationBtn.addEventListener('click', closeLocationPanel);
    el.saveLocationBtn.addEventListener('click', saveManualLocation);
    el.useGpsBtn.addEventListener('click', useGpsLocation);

    // Modal
    el.modalBackdrop.addEventListener('click', closePrayerPrompt);
    el.modalLaterBtn.addEventListener('click', () => {
      const key = activePromptPrayer;
      closePrayerPrompt();
      showInAppBanner('تذكّر: لا تؤخر الصلاة عن وقتها. قم وصلِّ الآن.');
      // Remind again after 10 minutes if still not prayed
      if (key) {
        setTimeout(() => {
          if (!isPrayed(key, todayKey())) {
            showNotification(
              🤲 تذكير: هل صليت صلاة ؟,
              لو ما صليتش لسه، قوم صلي دلوقتي.,
              salati-remindagain--
            );
            openPrayerPrompt(key);
          }
        }, 10 * 60 * 1000);
      }
    });
    el.modalPrayedBtn.addEventListener('click', () => {
      if (activePromptPrayer) {
        togglePrayed(activePromptPrayer, true);
        showInAppBanner('تقبّل الله منك. تم تسجيل الصلاة.');
      }
      closePrayerPrompt();
    });

    // Re-check when tab becomes visible again (timers may have throttled)
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        runChecks();
        updateNextPrayer();
        // Refetch if day changed
        if (lastFetchedDateKey && lastFetchedDateKey !== todayKey()) {
          fetchTimings().catch(() => {});
        }
      }
    });

    // Refresh at midnight-ish: check every minute for date change
    setInterval(() => {
      if (lastFetchedDateKey && lastFetchedDateKey !== todayKey()) {
        fetchTimings().catch(() => {});
      }
    }, 60 * 1000);

    // When app resumes (mobile), refresh timings/notifications
    document.addEventListener('resume', () => { fetchTimings().catch(() => {}); });
    window.addEventListener('focus', () => { if (lastFetchedDateKey !== todayKey()) fetchTimings().catch(() => {}); });
  }

  function catchUpMissedPrayers() {
    if (!timings) return;
    const now = new Date();
    const dateKey = todayKey(now);
    // Find the most recent past trackable prayer that is unprayed and not asked
    const past = [];
    for (const p of TRACKABLE) {
      const t = timings[p.key];
      if (!t) continue;
      const d = parseTimeToDate(t, now);
      const sinceMin = (now.getTime() - d.getTime()) / 60000;
      if (sinceMin >= 10 && sinceMin <= 240 && !isPrayed(p.key, dateKey) && !wasNotified('ask', p.key, dateKey)) {
        past.push({ key: p.key, sinceMin });
      }
    }
    if (past.length === 0) return;
    // Prompt for the most recent one only
    past.sort((a, b) => a.sinceMin - b.sinceMin);
    const target = past[0];
    markNotified('ask', target.key, dateKey);
    openPrayerPrompt(target.key);
  }

  // -------------------- Init --------------------
  async function init() {
    const firstRun = !localStorage.getItem(STORAGE.settings);

    // Apply saved settings to inputs
    el.cityInput.value = settings.city || 'Cairo';
    el.countryInput.value = settings.country || 'Egypt';
    el.methodSelect.value = String(settings.method || 5);
    if (el.reminderMinutesInput) el.reminderMinutesInput.value = String(settings.reminderMinutes || 30);
    if (el.dedicationInput) el.dedicationInput.value = settings.dedication || '';
    el.locationName.textContent = settings.label || `${settings.city}, ${settings.country}`;

    wireEvents();
    updateNotifUI();
    applyDedication();
    renderTasbih();
    registerServiceWorker();

    // Render placeholder
    renderDates();
    el.prayersList.innerHTML = '<div class="prayer-row"><div class="prayer-icon" aria-hidden="true">' + prayerIcon('dhuhr') + '</div><div class="prayer-info"><p class="prayer-name">جارٍ تحميل مواقيت الصلاة...</p><p class="prayer-sub">يرجى الانتظار</p></div></div>';

    // Auto-detect location on first run
    if (firstRun && navigator.geolocation) {
      el.locationName.textContent = 'جارٍ تحديد موقعك تلقائيًا...';
      const ok = await useGpsLocation(true);
      if (!ok) {
        // fallback to default Cairo
        try {
          await fetchTimings();
        } catch (e) {
          console.error('Failed to fetch timings', e);
          showLoadError();
        }
      }
    } else {
      try {
        await fetchTimings();
      } catch (e) {
        console.error('Failed to fetch timings', e);
        showLoadError();
      }
    }

    startCountdown();
    scheduleChecks();
    catchUpMissedPrayers();

    // Ask for notification permission gently on first run (native will prompt when scheduling)
    if (hasCapacitorNotifications()) {
      try { await scheduleNativePrayerNotifications(); } catch (_) {}
    }
  }

  function showLoadError() {
    el.prayersList.innerHTML = '<div class="prayer-row"><div class="prayer-info"><p class="prayer-name">تعذر تحميل المواقيت</p><p class="prayer-sub">تأكد من الاتصال بالإنترنت ثم اضغط زر التحديث، أو غيّر المدينة من الإعدادات.</p></div></div>';
    el.nextPrayerName.textContent = '—';
    el.nextPrayerTime.textContent = 'تعذر تحميل المواقيت. جرّب مرة أخرى.';
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();





















