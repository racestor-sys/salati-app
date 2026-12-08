(() => {
  'use strict';

  const PRAYERS = [
    { key: 'Fajr', name: 'الفجر', icon: '🌅' },
    { key: 'Sunrise', name: 'الشروق', icon: '🌄', noTrack: true },
    { key: 'Dhuhr', name: 'الظهر', icon: '☀️' },
    { key: 'Asr', name: 'العصر', icon: '🌤️' },
    { key: 'Maghrib', name: 'المغرب', icon: '🌇' },
    { key: 'Isha', name: 'العشاء', icon: '🌙' },
  ];
  const TRACKABLE = PRAYERS.filter(p => !p.noTrack);

  const DEFAULT_SETTINGS = {
    mode: 'city',
    city: 'Cairo',
    country: 'Egypt',
    method: 5,
    reminderMinutes: 30,
    lat: null,
    lon: null,
    locationLabel: '',
  };

  const el = (id) => document.getElementById(id);
  const els = {
    statusDot: el('statusDot'),
    statusText: el('statusText'),
    btnRefresh: el('btnRefresh'),
    btnInstall: el('btnInstall'),
    notifPermissionBtn: el('notifPermissionBtn'),
    notifBtnText: el('notifBtnText'),
    notifStatusText: el('notifStatusText'),
    notifCta: el('notifCta'),
    notifCtaBtn: el('notifCtaBtn'),
    nextPrayerName: el('nextPrayerName'),
    nextPrayerTime: el('nextPrayerTime'),
    countdown: el('countdown'),
    countdownLabel: el('countdownLabel'),
    progressBar: el('progressBar'),
    progressText: el('progressText'),
    locationLabel: el('locationLabel'),
    dateLabel: el('dateLabel'),
    hijriLabel: el('hijriLabel'),
    prayerList: el('prayerList'),
    settingsForm: el('settingsForm'),
    cityInput: el('cityInput'),
    countryInput: el('countryInput'),
    methodSelect: el('methodSelect'),
    reminderMinutesInput: el('reminderMinutesInput'),
    detectLocationBtn: el('detectLocationBtn'),
    settingsMsg: el('settingsMsg'),
    tasbihCount: el('tasbihCount'),
    tasbihTarget: el('tasbihTarget'),
    tasbihTap: el('tasbihTap'),
    tasbihReset: el('tasbihReset'),
    tasbihDedication: el('tasbihDedication'),
    dedicationName: el('dedicationName'),
    banner: el('banner'),
    bannerText: el('bannerText'),
    bannerAction: el('bannerAction'),
    bannerClose: el('bannerClose'),
    prayerPrompt: el('prayerPrompt'),
    promptTitle: el('promptTitle'),
    promptBody: el('promptBody'),
    promptYes: el('promptYes'),
    promptNo: el('promptNo'),
    promptClose: el('promptClose'),
  };

  let settings = loadSettings();
  let timings = null;
  let meta = null;
  let countdownTimer = null;
  let nextPrayerKey = null;
  let deferredPrompt = null;

  function loadSettings() {
    try { const raw = localStorage.getItem('salati_settings'); return raw ? { ...DEFAULT_SETTINGS, ...JSON.parse(raw) } : { ...DEFAULT_SETTINGS }; }
    catch { return { ...DEFAULT_SETTINGS }; }
  }
  function saveSettings() { localStorage.setItem('salati_settings', JSON.stringify(settings)); }
  function todayKey(d = new Date()) {
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  }
  function loadPrayed(dateKey = todayKey()) {
    try { return JSON.parse(localStorage.getItem(`salati_prayed_${dateKey}`) || '{}'); } catch { return {}; }
  }
  function savePrayed(obj, dateKey = todayKey()) { localStorage.setItem(`salati_prayed_${dateKey}`, JSON.stringify(obj)); }
  function isPrayed(key, dateKey = todayKey()) { return !!loadPrayed(dateKey)[key]; }
  function setPrayed(key, val, dateKey = todayKey()) { const s = loadPrayed(dateKey); s[key] = !!val; savePrayed(s, dateKey); }
  function loadNotifFlags(dateKey = todayKey()) { try { return JSON.parse(localStorage.getItem(`salati_notif_${dateKey}`) || '{}'); } catch { return {}; } }
  function markNotified(kind, prayerKey, dateKey = todayKey()) { const s = loadNotifFlags(dateKey); s[`${kind}_${prayerKey}`] = true; localStorage.setItem(`salati_notif_${dateKey}`, JSON.stringify(s)); }
  function wasNotified(kind, prayerKey, dateKey = todayKey()) { return !!loadNotifFlags(dateKey)[`${kind}_${prayerKey}`]; }

  function setStatus(text, type) {
    if (els.statusText) els.statusText.textContent = text;
    if (els.statusDot) {
      els.statusDot.style.background = type === 'ok' ? '#4ade80' : type === 'error' ? '#f87171' : '#fbbf24';
    }
  }
  function showSettingsMsg(text, type) {
    if (!els.settingsMsg) return;
    els.settingsMsg.textContent = text;
    els.settingsMsg.className = 'settings-msg show ' + (type || '');
  }

  function parseTimeToDate(timeStr, baseDate = new Date()) {
    const clean = (timeStr || '').split(' ')[0];
    const [hh, mm] = clean.split(':').map(Number);
    const d = new Date(baseDate);
    d.setHours(hh || 0, mm || 0, 0, 0);
    return d;
  }
  function fmtTime(timeStr) {
    const d = parseTimeToDate(timeStr, new Date());
    return d.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit', hour12: true });
  }
  function pad(n) { return String(n).padStart(2, '0'); }

  // -------------------- Location / Timings --------------------
  async function detectLocation() {
    if (!navigator.geolocation) {
      showSettingsMsg('المتصفح لا يدعم تحديد الموقع. أدخل المدينة يدويًا.', 'error');
      return;
    }
    showSettingsMsg('جارٍ تحديد موقعك...', '');
    setStatus('جارٍ تحديد الموقع...', 'loading');
    navigator.geolocation.getCurrentPosition(async (pos) => {
      try {
        settings.lat = pos.coords.latitude;
        settings.lon = pos.coords.longitude;
        settings.mode = 'coords';
        let label = '';
        try {
          const r = await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${settings.lat}&longitude=${settings.lon}&localityLanguage=ar`);
          if (r.ok) {
            const j = await r.json();
            const city = j.city || j.locality || j.principalSubdivision || '';
            const country = j.countryName || '';
            label = [city, country].filter(Boolean).join('، ');
            if (j.city) settings.city = j.city;
            if (j.countryName) settings.country = j.countryName;
          }
        } catch {}
        if (!label) {
          try {
            const r2 = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${settings.lat}&lon=${settings.lon}&accept-language=ar`);
            if (r2.ok) {
              const j2 = await r2.json();
              const a = j2.address || {};
              const city = a.city || a.town || a.village || a.state || '';
              const country = a.country || '';
              label = [city, country].filter(Boolean).join('، ');
              if (city) settings.city = city;
              if (country) settings.country = country;
            }
          } catch {}
        }
        settings.locationLabel = label || `${settings.lat.toFixed(3)}, ${settings.lon.toFixed(3)}`;
        saveSettings();
        syncSettingsUI();
        showSettingsMsg('تم تحديد الموقع: ' + settings.locationLabel, 'success');
        await fetchTimings();
      } catch (e) {
        console.error(e);
        showSettingsMsg('تم تحديد الإحداثيات لكن تعذر جلب الاسم. سيتم استخدام الإحداثيات.', 'success');
        settings.mode = 'coords';
        settings.locationLabel = `${settings.lat.toFixed(3)}, ${settings.lon.toFixed(3)}`;
        saveSettings();
        syncSettingsUI();
        await fetchTimings();
      }
    }, (err) => {
      console.warn(err);
      showSettingsMsg('تعذر تحديد الموقع. تأكد من إعطاء إذن الموقع أو أدخل المدينة يدويًا.', 'error');
      setStatus('أدخل موقعك يدويًا', 'error');
    }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 300000 });
  }

  async function fetchTimings() {
    setStatus('جارٍ تحميل المواقيت...', 'loading');
    try {
      let url;
      const d = new Date();
      const dateStr = `${String(d.getDate()).padStart(2,'0')}-${String(d.getMonth()+1).padStart(2,'0')}-${d.getFullYear()}`;
      if (settings.mode === 'coords' && settings.lat && settings.lon) {
        url = `https://api.aladhan.com/v1/timings/${dateStr}?latitude=${settings.lat}&longitude=${settings.lon}&method=${settings.method}`;
      } else {
        const city = encodeURIComponent(settings.city || 'Cairo');
        const country = encodeURIComponent(settings.country || 'Egypt');
        url = `https://api.aladhan.com/v1/timingsByCity/${dateStr}?city=${city}&country=${country}&method=${settings.method}`;
      }
      const res = await fetch(url);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const json = await res.json();
      if (json.code !== 200 || !json.data) throw new Error('bad response');
      timings = json.data.timings;
      meta = json.data;
      renderDate();
      renderPrayerList();
      updateNextPrayer();
      startCountdown();
      updateProgress();
      setStatus('تم تحديث المواقيت', 'ok');
      const label = settings.locationLabel || (settings.mode === 'coords' ? 'موقعك الحالي' : `${settings.city}، ${settings.country}`);
      if (els.locationLabel) els.locationLabel.textContent = label;
      const locSummary = document.getElementById('locationSummary');
      if (locSummary) locSummary.textContent = `الموقع الحالي: ${label}`;
      scheduleNativePrayerNotifications();
    } catch (e) {
      console.error(e);
      setStatus('تعذر تحميل المواقيت', 'error');
      if (els.prayerList) {
        els.prayerList.innerHTML = `<div class="prayer-row"><span>تعذر تحميل المواقيت. تأكد من الإنترنت ثم اضغط تحديث.</span></div>`;
      }
    }
  }
  function renderDate() {
    const d = new Date();
    if (els.dateLabel) els.dateLabel.textContent = d.toLocaleDateString('ar-EG', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
    if (els.hijriLabel) {
      try {
        const hijri = meta && meta.date && meta.date.hijri;
        if (hijri) {
          els.hijriLabel.textContent = `${hijri.day} ${hijri.month.ar} ${hijri.year} هـ`;
        } else {
          els.hijriLabel.textContent = new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura', { day:'numeric', month:'long', year:'numeric' }).format(d);
        }
      } catch { els.hijriLabel.textContent = ''; }
    }
  }

  function getNextPrayer() {
    if (!timings) return null;
    const now = new Date();
    for (const p of TRACKABLE) {
      const t = parseTimeToDate(timings[p.key], now);
      if (t > now) return { ...p, time: t, timeStr: timings[p.key] };
    }
    // After Isha: next is Fajr tomorrow
    const tomorrow = new Date(now); tomorrow.setDate(tomorrow.getDate() + 1);
    const fajr = PRAYERS.find(p => p.key === 'Fajr');
    const t = parseTimeToDate(timings.Fajr, tomorrow);
    return { ...fajr, time: t, timeStr: timings.Fajr, tomorrow: true };
  }

  function renderPrayerList() {
    if (!els.prayerList || !timings) return;
    const now = new Date();
    const dateKey = todayKey(now);
    const next = getNextPrayer();
    nextPrayerKey = next ? next.key : null;
    els.prayerList.innerHTML = '';
    for (const p of PRAYERS) {
      const timeStr = timings[p.key];
      if (!timeStr) continue;
      const t = parseTimeToDate(timeStr, now);
      const isTrackable = !p.noTrack;
      const done = isTrackable && isPrayed(p.key, dateKey);
      const isNext = isTrackable && nextPrayerKey === p.key && !next?.tomorrow;
      const isPast = t < now && !isNext;
      const row = document.createElement('div');
      row.className = `prayer-row${isNext ? ' is-next' : ''}${isPast && !isNext ? ' is-past' : ''}${done ? ' is-done' : ''}`;
      let statusHtml = '';
      if (isTrackable) {
        if (done) statusHtml = '<span class="status-badge done">تمت الصلاة</span>';
        else if (isPast) statusHtml = '<span class="status-badge missed">لم تُسجل</span>';
        else statusHtml = '<span class="status-badge pending">قادم</span>';
      } else {
        statusHtml = '<span class="status-badge pending">وقت</span>';
      }
      const toggleHtml = isTrackable
        ? `<button class="pray-toggle ${done ? 'is-done' : ''}" data-prayer="${p.key}" aria-pressed="${done ? 'true':'false'}">${done ? '✓ صليتها' : 'هل صليت؟'}</button>`
        : `<span style="min-width:96px"></span>`;
      row.innerHTML = `
        <div class="prayer-name"><span class="prayer-icon">${p.icon}</span><span>${p.name}</span></div>
        <div class="prayer-time">${fmtTime(timeStr)}</div>
        <div class="prayer-status">${statusHtml}</div>
        <div class="prayer-toggle-wrap">${toggleHtml}</div>
      `;
      els.prayerList.appendChild(row);
    }
    els.prayerList.querySelectorAll('.pray-toggle').forEach(btn => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-prayer');
        togglePrayed(key);
      });
    });
  }

  function togglePrayed(prayerKey, forcedValue) {
    const dateKey = todayKey();
    const next = typeof forcedValue === 'boolean' ? forcedValue : !isPrayed(prayerKey, dateKey);
    setPrayed(prayerKey, next, dateKey);
    renderPrayerList();
    updateProgress();
    updateNextPrayer();
    scheduleNativePrayerNotifications();
  }

  function updateProgress() {
    const dateKey = todayKey();
    const total = TRACKABLE.length;
    const done = TRACKABLE.filter(p => isPrayed(p.key, dateKey)).length;
    const pct = Math.round((done / total) * 100);
    if (els.progressBar) els.progressBar.style.width = pct + '%';
    if (els.progressText) els.progressText.textContent = `${done} / ${total}`;
  }

  function updateNextPrayer() {
    if (!timings) return;
    const next = getNextPrayer();
    if (!next) return;
    nextPrayerKey = next.key;
    if (els.nextPrayerName) els.nextPrayerName.textContent = next.name;
    if (els.nextPrayerTime) els.nextPrayerTime.textContent = fmtTime(next.timeStr);
    if (els.countdownLabel) els.countdownLabel.textContent = next.tomorrow ? 'متبقي على فجر الغد' : `متبقي على صلاة ${next.name}`;
  }

  function startCountdown() {
    if (countdownTimer) clearInterval(countdownTimer);
    const tick = () => {
      if (!timings) return;
      const next = getNextPrayer();
      if (!next) return;
      const now = new Date();
      let diff = Math.max(0, Math.floor((next.time - now) / 1000));
      const h = Math.floor(diff / 3600);
      const m = Math.floor((diff % 3600) / 60);
      const s = diff % 60;
      if (els.countdown) els.countdown.textContent = `${pad(h)}:${pad(m)}:${pad(s)}`;
      // refresh when prayer hits
      if (diff === 0) {
        setTimeout(() => { renderPrayerList(); updateNextPrayer(); updateProgress(); }, 1500);
      }
      // check notification windows every 30s
      if (s % 30 === 0) checkReminderWindows();
    };
    tick();
    countdownTimer = setInterval(tick, 1000);
  }

  // -------------------- Notifications --------------------
  function canNotify() { return 'Notification' in window && Notification.permission === 'granted'; }
  function hasCapacitorNotifications() { return !!(window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.LocalNotifications); }

  async function requestNotificationPermission() {
    // Native (Capacitor) path
    if (hasCapacitorNotifications()) {
      try {
        const LN = window.Capacitor.Plugins.LocalNotifications;
        const perm = await LN.requestPermissions();
        if (perm.display === 'granted') {
          showSettingsMsg('تم تفعيل الإشعارات.', 'success');
          updateNotifUI();
          scheduleNativePrayerNotifications();
          return;
        }
      } catch (e) { console.warn(e); }
    }
    if (!('Notification' in window)) {
      showSettingsMsg('هذا المتصفح لا يدعم الإشعارات. جرّب تثبيت التطبيق.', 'error');
      updateNotifUI();
      return;
    }
    try {
      const p = await Notification.requestPermission();
      updateNotifUI();
      if (p === 'granted') {
        showSettingsMsg('تم تفعيل الإشعارات.', 'success');
        showNotification('تم تفعيل التنبيهات', 'سنذكرك قبل الصلاة وعند وقتها بإذن الله.', 'salati-enabled');
        scheduleNativePrayerNotifications();
      } else {
        showSettingsMsg('لم يتم تفعيل الإشعارات. يمكنك تفعيلها من إعدادات المتصفح/الهاتف.', 'error');
      }
    } catch (e) {
      console.error(e);
      showSettingsMsg('تعذر طلب إذن الإشعارات.', 'error');
    }
  }

  function updateNotifUI() {
    const native = hasCapacitorNotifications();
    const supported = native || ('Notification' in window);
    const perm = (!native && 'Notification' in window) ? Notification.permission : (native ? 'default' : 'unsupported');
    if (!supported) {
      if (els.notifBtnText) els.notifBtnText.textContent = 'الإشعارات غير مدعومة';
      if (els.notifStatusText) els.notifStatusText.textContent = 'المتصفح لا يدعم الإشعارات. ثبّت التطبيق كتطبيق (APK) لتعمل الإشعارات.';
      if (els.notifCta) els.notifCta.hidden = true;
      return;
    }
    if (perm === 'granted' || native) {
      // For native we show as ready; actual permission is asked on tap
      if (perm === 'granted') {
        if (els.notifBtnText) els.notifBtnText.textContent = 'الإشعارات مفعّلة';
        if (els.notifPermissionBtn) { els.notifPermissionBtn.classList.add('is-on'); els.notifPermissionBtn.classList.remove('is-denied'); }
        if (els.notifStatusText) els.notifStatusText.textContent = 'الإشعارات مفعّلة. سنذكرك قبل كل صلاة وعند وقتها.';
        if (els.notifCta) els.notifCta.hidden = true;
      } else {
        if (els.notifBtnText) els.notifBtnText.textContent = 'تفعيل الإشعارات';
        if (els.notifPermissionBtn) els.notifPermissionBtn.classList.remove('is-on','is-denied');
        if (els.notifStatusText) els.notifStatusText.textContent = 'فعّل الإشعارات لتصلك تنبيهات قبل الصلاة وعند وقتها.';
        if (els.notifCta) els.notifCta.hidden = false;
      }
    } else if (perm === 'denied') {
      if (els.notifBtnText) els.notifBtnText.textContent = 'الإشعارات مرفوضة';
      if (els.notifPermissionBtn) { els.notifPermissionBtn.classList.add('is-denied'); els.notifPermissionBtn.classList.remove('is-on'); }
      if (els.notifStatusText) els.notifStatusText.textContent = 'تم رفض الإشعارات. فعّلها من إعدادات المتصفح/الهاتف.';
      if (els.notifCta) { els.notifCta.hidden = false; const t=els.notifCta.querySelector('.notif-cta-title'); const b=els.notifCta.querySelector('.notif-cta-text'); if(t) t.textContent='الإشعارات مرفوضة'; if(b) b.textContent='فعّل الإشعارات من إعدادات الهاتف/المتصفح ثم اضغط إعادة المحاولة.'; }
    } else {
      if (els.notifBtnText) els.notifBtnText.textContent = 'تفعيل الإشعارات';
      if (els.notifPermissionBtn) els.notifPermissionBtn.classList.remove('is-on','is-denied');
      if (els.notifStatusText) els.notifStatusText.textContent = 'فعّل الإشعارات لتصلك تنبيهات قبل الصلاة وعند وقتها وحتى لو التطبيق مقفول (في نسخة APK).';
      if (els.notifCta) { els.notifCta.hidden = false; const t=els.notifCta.querySelector('.notif-cta-title'); const b=els.notifCta.querySelector('.notif-cta-text'); if(t) t.textContent='فعّل التنبيهات'; if(b) b.textContent='اضغط لتفعيل الإشعارات: تذكير قبل الصلاة، وعند الأذان، وسؤال "هل صليت؟"'; }
    }
  }

  function showNotification(title, body, tag) {
    if (!canNotify()) return;
    try {
      const n = new Notification(title, { body, tag: tag || ('salati-' + Date.now()), icon: 'assets/images/quran.jpg', badge: 'assets/images/quran.jpg', dir: 'rtl', lang: 'ar' });
      n.onclick = () => { window.focus(); n.close(); };
    } catch (e) { console.warn('Notification failed', e); }
  }

  function showInAppBanner(text, actionLabel, onAction) {
    if (!els.banner) return;
    els.bannerText.textContent = text;
    if (actionLabel && onAction) {
      els.bannerAction.hidden = false;
      els.bannerAction.textContent = actionLabel;
      els.bannerAction.onclick = onAction;
    } else {
      els.bannerAction.hidden = true;
      els.bannerAction.onclick = null;
    }
    els.banner.hidden = false;
    clearTimeout(showInAppBanner._t);
    showInAppBanner._t = setTimeout(() => { if (els.banner) els.banner.hidden = true; }, 20000);
  }

  function openPrayerPrompt(prayerKey) {
    const p = PRAYERS.find(x => x.key === prayerKey);
    if (!p || !els.prayerPrompt) return;
    els.prayerPrompt.hidden = false;
    els.promptTitle.textContent = `هل صليت ${p.name}؟`;
    els.promptBody.textContent = `حان وقت صلاة ${p.name}. إذا لم تصلِّ بعد، قم فصلِّ الآن.`;
    els.promptYes.onclick = () => { togglePrayed(prayerKey, true); els.prayerPrompt.hidden = true; };
    els.promptNo.onclick = () => {
      els.prayerPrompt.hidden = true;
      showInAppBanner(`تذكير: لا تنسَ صلاة ${p.name}. سنذكرك بعد قليل.`, 'سجّل أنني صليت', () => togglePrayed(prayerKey, true));
      setTimeout(() => {
        if (!isPrayed(prayerKey, todayKey())) {
          showNotification('تذكير: هل صليت؟', `لا تنسَ صلاة ${p.name}. قم صلِّ الآن.`, `salati-remindagain-${prayerKey}-${todayKey()}`);
          openPrayerPrompt(prayerKey);
        }
      }, 10 * 60 * 1000);
    };
    els.promptClose.onclick = () => { els.prayerPrompt.hidden = true; };
  }

  function checkReminderWindows() {
    if (!timings) return;
    const now = new Date();
    const dateKey = todayKey(now);
    const reminderMinutes = Math.min(120, Math.max(5, parseInt(settings.reminderMinutes, 10) || 30));

    for (const p of TRACKABLE) {
      const timeStr = timings[p.key];
      if (!timeStr) continue;
      const t = parseTimeToDate(timeStr, now);
      const diffMin = (t - now) / 60000;   // minutes until prayer
      const sinceMin = (now - t) / 60000;  // minutes since prayer
      const prayed = isPrayed(p.key, dateKey);

      const beforeKind = `before_${reminderMinutes}`;
      // before window
      if (diffMin <= reminderMinutes && diffMin > (reminderMinutes - 1)) {
        if (!prayed && !wasNotified(beforeKind, p.key, dateKey)) {
          markNotified(beforeKind, p.key, dateKey);
          showNotification(`اقتربت صلاة ${p.name}`, `باقي ${reminderMinutes} دقيقة على صلاة ${p.name}. إن لم تصلِّ فقم.` , `salati-before-${p.key}-${dateKey}`);
          showInAppBanner(`باقي ${reminderMinutes} دقيقة على صلاة ${p.name}.`);
        }
      }
      // catch-up if app opened inside the window
      if (diffMin > 0 && diffMin < (reminderMinutes - 1) && diffMin >= 0.5) {
        if (!prayed && !wasNotified(beforeKind, p.key, dateKey)) {
          markNotified(beforeKind, p.key, dateKey);
          const minsLeft = Math.ceil(diffMin);
          showNotification(`اقتربت صلاة ${p.name}`, `باقي ${minsLeft} دقيقة على صلاة ${p.name}.`, `salati-before-${p.key}-${dateKey}`);
          showInAppBanner(`باقي ${minsLeft} دقيقة على صلاة ${p.name}.`);
        }
      }
      // at prayer time
      if (sinceMin >= 0 && sinceMin < 1) {
        if (!wasNotified('at', p.key, dateKey)) {
          markNotified('at', p.key, dateKey);
          showNotification(`حان الآن موعد صلاة ${p.name}`, `حان وقت صلاة ${p.name}. قم صلِّ الآن.`, `salati-at-${p.key}-${dateKey}`);
          renderPrayerList(); updateNextPrayer();
        }
      }
      // ask 15 min after
      if (sinceMin >= 15 && sinceMin < 16) {
        if (!prayed && !wasNotified('ask', p.key, dateKey)) {
          markNotified('ask', p.key, dateKey);
          showNotification(`هل صليت ${p.name}؟`, `إن لم تصلِّ بعد فقم صلِّ الآن.`, `salati-ask-${p.key}-${dateKey}`);
          openPrayerPrompt(p.key);
        }
      }
    }
  }

  // -------------------- Capacitor native local notifications --------------------
  async function scheduleNativePrayerNotifications() {
    if (!hasCapacitorNotifications() || !timings) return;
    try {
      const LN = window.Capacitor.Plugins.LocalNotifications;
      const perm = await LN.requestPermissions();
      if (perm.display !== 'granted') return;

      const pending = await LN.getPending();
      if (pending && pending.notifications && pending.notifications.length) {
        await LN.cancel({ notifications: pending.notifications.map(n => ({ id: n.id })) });
      }

      const now = new Date();
      const dateKey = todayKey(now);
      const notifications = [];
      let id = 100;
      const reminderMinutes = Math.min(120, Math.max(5, parseInt(settings.reminderMinutes, 10) || 30));

      for (const p of TRACKABLE) {
        const timeStr = timings[p.key];
        if (!timeStr) continue;
        const prayerDate = parseTimeToDate(timeStr, now);
        const beforeDate = new Date(prayerDate.getTime() - reminderMinutes * 60000);
        const askDate = new Date(prayerDate.getTime() + 15 * 60000);

        if (beforeDate.getTime() > now.getTime() && !isPrayed(p.key, dateKey)) {
          notifications.push({
            id: id++,
            title: `اقتربت صلاة ${p.name}`,
            body: `باقي ${reminderMinutes} دقيقة على صلاة ${p.name}. إن لم تصلِّ فقم.`,
            schedule: { at: beforeDate, allowWhileIdle: true },
            smallIcon: 'ic_launcher',
            sound: 'default'
          });
        }
        if (prayerDate.getTime() > now.getTime()) {
          notifications.push({
            id: id++,
            title: `حان الآن موعد صلاة ${p.name}`,
            body: `حان وقت صلاة ${p.name}. قم صلِّ الآن.`,
            schedule: { at: prayerDate, allowWhileIdle: true },
            smallIcon: 'ic_launcher',
            sound: 'default'
          });
        }
        if (askDate.getTime() > now.getTime() && !isPrayed(p.key, dateKey)) {
          notifications.push({
            id: id++,
            title: `هل صليت ${p.name}؟`,
            body: `إن لم تصلِّ بعد فقم صلِّ الآن.`,
            schedule: { at: askDate, allowWhileIdle: true },
            smallIcon: 'ic_launcher',
            sound: 'default'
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

  // -------------------- Tasbih --------------------
  function loadTasbih() {
    try { return JSON.parse(localStorage.getItem('salati_tasbih') || '{}'); } catch { return {}; }
  }
  function saveTasbih(t) { localStorage.setItem('salati_tasbih', JSON.stringify(t)); }
  function renderTasbih() {
    const t = loadTasbih();
    if (els.tasbihCount) els.tasbihCount.textContent = String(t.count || 0);
    if (els.tasbihTarget) els.tasbihTarget.value = t.target || 33;
    if (els.dedicationName) els.dedicationName.value = t.dedication || '';
    const name = (t.dedication || '').trim();
    if (els.tasbihDedication) {
      els.tasbihDedication.textContent = name ? `هذا الذكر صدقة جارية عن روح: ${name}` : 'اجعل ذكرك صدقة جارية.';
    }
  }
  function bindTasbih() {
    if (els.tasbihTap) els.tasbihTap.addEventListener('click', () => {
      const t = loadTasbih();
      t.count = (parseInt(t.count,10) || 0) + 1;
      const target = parseInt(t.target,10) || 33;
      t.target = target;
      if (t.count >= target) {
        try { if (navigator.vibrate) navigator.vibrate([60,40,60]); } catch {}
        showInAppBanner('ما شاء الله! أكملت الهدف. اجعل ثوابه صدقة جارية.', 'صفّر العداد', () => { const x=loadTasbih(); x.count=0; saveTasbih(x); renderTasbih(); });
      } else {
        try { if (navigator.vibrate) navigator.vibrate(15); } catch {}
      }
      saveTasbih(t);
      renderTasbih();
    });
    if (els.tasbihReset) els.tasbihReset.addEventListener('click', () => {
      const t = loadTasbih(); t.count = 0; saveTasbih(t); renderTasbih();
    });
    if (els.tasbihTarget) els.tasbihTarget.addEventListener('change', () => {
      const t = loadTasbih(); t.target = Math.max(1, parseInt(els.tasbihTarget.value,10) || 33); saveTasbih(t); renderTasbih();
    });
    if (els.dedicationName) els.dedicationName.addEventListener('input', () => {
      const t = loadTasbih(); t.dedication = els.dedicationName.value; saveTasbih(t);
      const name = (t.dedication || '').trim();
      if (els.tasbihDedication) els.tasbihDedication.textContent = name ? `هذا الذكر صدقة جارية عن روح: ${name}` : 'اجعل ذكرك صدقة جارية.';
    });
  }

  // -------------------- Settings / UI wiring --------------------
  function syncSettingsUI() {
    if (els.cityInput) els.cityInput.value = settings.city || '';
    if (els.countryInput) els.countryInput.value = settings.country || '';
    if (els.methodSelect) els.methodSelect.value = String(settings.method || 5);
    if (els.reminderMinutesInput) els.reminderMinutesInput.value = String(settings.reminderMinutes || 30);
  }

  function bindUI() {
    if (els.btnRefresh) els.btnRefresh.addEventListener('click', () => fetchTimings());
    if (els.notifPermissionBtn) els.notifPermissionBtn.addEventListener('click', requestNotificationPermission);
    if (els.notifCtaBtn) els.notifCtaBtn.addEventListener('click', requestNotificationPermission);
    if (els.bannerClose) els.bannerClose.addEventListener('click', () => { if (els.banner) els.banner.hidden = true; });
    if (els.detectLocationBtn) els.detectLocationBtn.addEventListener('click', detectLocation);
    const toggleSettingsBtn = document.getElementById('toggleSettingsBtn');
    if (toggleSettingsBtn && els.settingsForm) {
      toggleSettingsBtn.addEventListener('click', () => {
        const hidden = els.settingsForm.hasAttribute('hidden');
        if (hidden) { els.settingsForm.removeAttribute('hidden'); toggleSettingsBtn.textContent = 'إخفاء'; }
        else { els.settingsForm.setAttribute('hidden', ''); toggleSettingsBtn.textContent = 'تغيير الموقع'; }
      });
    }

    // Quran modal
    const quranModal = document.getElementById('quranModal');
    const quranFrame = document.getElementById('quranFrame');
    const isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
    const quranUrl = isNative ? 'assets/quran/quran.pdf' : 'https://www.pdfquran.com/download/arabic/standard1-quran.pdf';
    const openQuran = () => {
      if (quranFrame && !quranFrame.src) quranFrame.src = quranUrl;
      if (quranModal) quranModal.hidden = false;
    };
    const closeQuran = () => { if (quranModal) quranModal.hidden = true; };
    const openQuranBtn = document.getElementById('openQuranBtn');
    const openQuranCover = document.getElementById('openQuranCover');
    if (openQuranBtn) openQuranBtn.addEventListener('click', openQuran);
    if (openQuranCover) openQuranCover.addEventListener('click', openQuran);
    const quranClose = document.getElementById('quranClose');
    const quranClose2 = document.getElementById('quranClose2');
    const quranBackdrop = document.getElementById('quranBackdrop');
    if (quranClose) quranClose.addEventListener('click', closeQuran);
    if (quranClose2) quranClose2.addEventListener('click', closeQuran);
    if (quranBackdrop) quranBackdrop.addEventListener('click', closeQuran);

    if (els.settingsForm) els.settingsForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      settings.city = (els.cityInput.value || '').trim() || 'Cairo';
      settings.country = (els.countryInput.value || '').trim() || 'Egypt';
      settings.method = parseInt(els.methodSelect.value, 10) || 5;
      settings.reminderMinutes = Math.min(120, Math.max(5, parseInt(els.reminderMinutesInput.value, 10) || 30));
      // if user typed city manually, switch to city mode
      settings.mode = 'city';
      settings.locationLabel = `${settings.city}، ${settings.country}`;
      saveSettings();
      showSettingsMsg('تم حفظ الإعدادات.', 'success');
      await fetchTimings();
    });

    // PWA install
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredPrompt = e;
      if (els.btnInstall) els.btnInstall.hidden = false;
    });
    if (els.btnInstall) els.btnInstall.addEventListener('click', async () => {
      if (!deferredPrompt) return;
      deferredPrompt.prompt();
      try { await deferredPrompt.userChoice; } catch {}
      deferredPrompt = null;
      els.btnInstall.hidden = true;
    });
  }

  async function registerSW() {
    if (!('serviceWorker' in navigator)) return;
    try {
      const reg = await navigator.serviceWorker.register('./sw.js');
      console.log('SW registered', reg.scope);
    } catch (e) {
      console.warn('SW register failed', e);
    }
  }

  async function init() {
    bindUI();
    bindTasbih();
    renderTasbih();
    syncSettingsUI();
    updateNotifUI();
    renderDate();

    // اطلب إذن الإشعارات بشكل واضح عند أول فتح
    setTimeout(() => {
      const native = hasCapacitorNotifications();
      if (native) {
        requestNotificationPermission();
      } else if ('Notification' in window && Notification.permission === 'default') {
        showInAppBanner('فعّل الإشعارات ليصلك تذكير قبل كل صلاة وعند الأذان.', 'تفعيل الإشعارات', () => requestNotificationPermission());
        if (els.notifCta) els.notifCta.hidden = false;
      }
    }, 1500);

    // First run: try auto location, else use defaults
    const hasSaved = !!localStorage.getItem('salati_settings');
    if (!hasSaved) {
      // try geolocation automatically
      await fetchTimings().catch(()=>{});
      detectLocation(); // will fetch again with coords
    } else {
      await fetchTimings();
    }

    // Refresh timings around midnight
    setInterval(() => {
      const now = new Date();
      if (now.getHours() === 0 && now.getMinutes() === 0) fetchTimings();
    }, 60000);

    registerSW();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

})();
