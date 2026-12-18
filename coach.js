(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var state = { clients: [], logs: [] }, programs = [], days = [], exercises = [], links = [];
  var selected = '', editing = '', audioBlob = null, audioUrl = '', recorder = null, stream = null, chunks = [], recognition = null;
  var database, ready = false, saving = false;
  function id() { return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12); }
  function message(text, error) {
    $('message').textContent = text;
    $('message').className = error ? 'error' : '';
  }
  function node(tag, text, cls) {
    var el = document.createElement(tag);
    if (text != null) el.textContent = text;
    if (cls) el.className = cls;
    return el;
  }
  function button(text, fn) {
    var el = node('button', text, 'secondary');
    el.type = 'button'; el.onclick = fn; return el;
  }
  function option(select, value, text) {
    var el = node('option', text); el.value = value; select.appendChild(el);
  }
  function find(list, key) { return list.filter(function (x) { return x.id === key; })[0]; }
  function programName(key) { var p = find(programs, key); return p ? p.name : 'بدون برنامج متاح'; }
  function exerciseName(key) {
    var e = find(exercises, key); return e ? (e.nameAr || e.nameEn || key) : 'تمرين غير متاح';
  }
  function openCoach() {
    return new Promise(function (resolve, reject) {
      var req = indexedDB.open('gym-coach-local', 1);
      req.onupgradeneeded = function () { req.result.createObjectStore('data'); };
      req.onerror = function () { reject(req.error); };
      req.onsuccess = function () { database = req.result; resolve(); };
    });
  }
  function loadState() {
    return new Promise(function (resolve, reject) {
      var req = database.transaction('data', 'readonly').objectStore('data').get('state');
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }
  function writeState(next) {
    return new Promise(function (resolve, reject) {
      var tx = database.transaction('data', 'readwrite');
      tx.objectStore('data').put(next, 'state');
      tx.oncomplete = resolve;
      tx.onerror = tx.onabort = function () { reject(tx.error); };
    });
  }
  function commit(change, success) {
    if (!ready || saving) { message('انتظر اكتمال تحميل البيانات أو حفظها.', true); return; }
    var next = { clients: state.clients.map(function (c) { return Object.assign({}, c); }),
      logs: state.logs.map(function (l) { return Object.assign({}, l); }) };
    change(next); saving = true;
    writeState(next).then(function () {
      state = next; saving = false; if (success) success(); render();
    }, function () { saving = false; message('تعذر الحفظ. تحقق من مساحة التخزين وأعد المحاولة.', true); });
  }
  function readPrograms() {
    return new Promise(function (resolve) {
      var req;
      try { req = indexedDB.open('gym-tracker'); } catch (e) { resolve(false); return; }
      req.onupgradeneeded = function () { req.transaction.abort(); };
      req.onerror = function () { resolve(false); };
      req.onsuccess = function () {
        var db = req.result, names = ['programs', 'days', 'exercises', 'dayExercises'], result = [];
        try {
          var tx = db.transaction(names, 'readonly');
          names.forEach(function (name, index) {
            var r = tx.objectStore(name).getAll();
            r.onsuccess = function () { result[index] = r.result; };
          });
          tx.oncomplete = function () {
            db.close(); programs = result[0]; days = result[1]; exercises = result[2]; links = result[3]; resolve(true);
          };
          tx.onerror = tx.onabort = function () { db.close(); resolve(false); };
        } catch (e) { db.close(); resolve(false); }
      };
    });
  }
  function resetEdit() {
    editing = ''; $('client-form').reset(); $('client-save').textContent = 'إضافة متدرب'; $('cancel-edit').hidden = true;
  }
  function programOptions() {
    var sel = $('client-program'), value = sel.value;
    sel.textContent = ''; option(sel, '', 'بدون برنامج');
    programs.filter(function (p) { return p.status !== 'archived' || p.id === value; }).forEach(function (p) {
      option(sel, p.id, p.name);
    });
    sel.value = value;
  }
  function clearAudio() {
    audioBlob = null;
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    audioUrl = ''; $('audio-preview').textContent = '';
  }
  function stopVoice() {
    if (recognition) { try { recognition.abort(); } catch (e) {} recognition = null; }
    if (recorder && recorder.state === 'recording') {
      recorder.onstop = function () { if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); stream = null; };
      recorder.stop();
    }
    $('record').textContent = 'تسجيل مقطع صوتي'; $('speak').textContent = '🎙 إملاء الوزن';
  }
  function selectClient(key) {
    stopVoice(); clearAudio(); selected = key;
    $('log-form').reset(); render();
    $('detail').scrollIntoView({ behavior: 'smooth' });
  }
  function renderClients() {
    var host = $('clients'); host.textContent = '';
    if (!state.clients.length) host.appendChild(node('p', 'أضف أول متدرب لبدء المتابعة.', 'hint'));
    state.clients.forEach(function (c) {
      var card = node('div', null, 'item');
      card.appendChild(node('strong', c.name));
      card.appendChild(node('div', c.level + ' · ' + programName(c.programId), 'hint'));
      card.appendChild(button('عرض السجل', function () { selectClient(c.id); }));
      card.appendChild(button('تعديل', function () {
        editing = c.id; $('client-name').value = c.name; $('client-level').value = c.level;
        programOptions();
        if (c.programId && !Array.prototype.some.call($('client-program').options, function (o) { return o.value === c.programId; })) {
          option($('client-program'), c.programId, programName(c.programId));
        }
        $('client-program').value = c.programId || '';
        $('client-save').textContent = 'حفظ التعديل'; $('cancel-edit').hidden = false;
        $('client-name').focus();
      }));
      host.appendChild(card);
    });
  }
  function fillExercises() {
    var day = $('log-day').value, sel = $('log-exercise');
    sel.textContent = ''; option(sel, '', 'اختر التمرين');
    links.filter(function (l) { return l.dayId === day; }).sort(function (a, b) { return a.order - b.order; })
      .forEach(function (l) { option(sel, l.exerciseId, exerciseName(l.exerciseId)); });
  }
  function renderDetail() {
    var c = find(state.clients, selected);
    $('detail').hidden = !c;
    if (!c) return;
    $('detail-title').textContent = c.name;
    $('detail-info').textContent = c.level + ' · ' + programName(c.programId);
    var daySel = $('log-day'), oldDay = daySel.value, oldExercise = $('log-exercise').value;
    daySel.textContent = ''; option(daySel, '', 'اختر اليوم');
    days.filter(function (d) { return d.programId === c.programId && !d.isRest; })
      .sort(function (a, b) { return a.order - b.order; })
      .forEach(function (d) { option(daySel, d.id, d.name); });
    if (oldDay && Array.prototype.some.call(daySel.options, function (o) { return o.value === oldDay; })) daySel.value = oldDay;
    else if (daySel.options.length > 1) daySel.selectedIndex = 1;
    fillExercises();
    if (oldExercise && Array.prototype.some.call($('log-exercise').options, function (o) { return o.value === oldExercise; })) $('log-exercise').value = oldExercise;
    var logs = state.logs.filter(function (l) { return l.clientId === c.id; }).sort(function (a, b) { return b.date - a.date; });
    var progress = $('progress'), host = $('logs'); progress.textContent = ''; host.textContent = '';
    if (!logs.length) { host.appendChild(node('p', 'لا توجد مجموعات مسجلة بعد.', 'hint')); return; }
    var groups = {};
    logs.forEach(function (l) { if (!groups[l.exerciseId]) groups[l.exerciseId] = []; groups[l.exerciseId].push(l); });
    Object.keys(groups).forEach(function (key) {
      var list = groups[key], last = list[0], first = list[list.length - 1];
      var max = Math.max.apply(null, list.map(function (l) { return l.weight; }));
      var delta = Math.round((last.weight - first.weight) * 100) / 100;
      progress.appendChild(node('div', last.exerciseName + ' · آخر وزن ' + last.weight + ' كغ · أعلى وزن ' + max + ' كغ · التغير ' + (delta > 0 ? '+' : '') + delta + ' كغ', 'item'));
    });
    logs.forEach(function (l) {
      var card = node('div', null, 'item');
      card.appendChild(node('strong', l.exerciseName + ' · ' + l.weight + ' كغ × ' + l.reps));
      card.appendChild(node('div', new Date(l.date).toLocaleString('ar'), 'hint'));
      if (l.note) card.appendChild(node('div', l.note));
      if (l.audio) { var play = node('button', 'تشغيل المقطع', 'secondary'); play.type = 'button';
        play.onclick = function () { var a = document.createElement('audio'); a.controls = true; a.src = URL.createObjectURL(l.audio);
          a.onended = function () { URL.revokeObjectURL(a.src); }; card.appendChild(a); play.hidden = true; }; card.appendChild(play); }
      card.appendChild(button('حذف المجموعة', function () {
        if (confirm('حذف هذه المجموعة من السجل؟')) commit(function (s) {
          s.logs = s.logs.filter(function (x) { return x.id !== l.id; });
        }, function () { message('تم حذف المجموعة.'); });
      }));
      host.appendChild(card);
    });
  }
  function render() { programOptions(); renderClients(); renderDetail(); }
  $('client-form').onsubmit = function (event) {
    event.preventDefault();
    var name = $('client-name').value.trim(), level = $('client-level').value, programId = $('client-program').value;
    if (!name) return;
    commit(function (s) {
      var c = find(s.clients, editing);
      if (c) { c.name = name; c.level = level; c.programId = programId; }
      else s.clients.push({ id: id(), name: name, level: level, programId: programId, createdAt: Date.now() });
    }, function () { resetEdit(); message('تم حفظ بيانات المتدرب.'); });
  };
  $('cancel-edit').onclick = resetEdit;
  $('log-day').onchange = fillExercises;
  $('log-form').onsubmit = function (event) {
    event.preventDefault();
    var exerciseId = $('log-exercise').value, weight = Number($('log-weight').value), reps = Number($('log-reps').value);
    if (!selected || !find(exercises, exerciseId) || !isFinite(weight) || weight < 0 || weight > 2000 || reps < 1 || reps > 9999 || reps % 1) {
      message('اختر تمريناً وأدخل وزناً وتكرارات صحيحة.', true); return;
    }
    if (recorder && recorder.state === 'recording') { message('أوقف التسجيل أولاً.', true); return; }
    var entry = { id: id(), clientId: selected, exerciseId: exerciseId, exerciseName: exerciseName(exerciseId),
      dayId: $('log-day').value, weight: weight, reps: reps, note: $('transcript').value.trim(), date: Date.now(), audio: audioBlob };
    commit(function (s) { s.logs.push(entry); }, function () {
      $('log-weight').value = ''; $('log-reps').value = ''; $('transcript').value = ''; clearAudio(); message('تم حفظ المجموعة.');
    });
  };
  function parseSpeech(text) {
    var normalized = text.replace(/[٠-٩]/g, function (x) { return String(x.charCodeAt(0) - 1632); })
      .replace(/[۰-۹]/g, function (x) { return String(x.charCodeAt(0) - 1776); })
      .replace(/٫|,/g, '.').replace(/[أإآ]/g, 'ا');
    var words = { 'صفر': 0, 'واحد': 1, 'اثنين': 2, 'اثنان': 2, 'ثلاثة': 3, 'ثلاث': 3,
      'اربعة': 4, 'اربع': 4, 'خمسة': 5, 'خمس': 5, 'ستة': 6, 'ست': 6, 'سبعة': 7, 'سبع': 7,
      'ثمانية': 8, 'ثمان': 8, 'تسعة': 9, 'تسع': 9, 'عشرة': 10, 'عشر': 10, 'عشرين': 20,
      'ثلاثين': 30, 'اربعين': 40, 'خمسين': 50, 'ستين': 60, 'سبعين': 70, 'ثمانين': 80, 'تسعين': 90 };
    normalized = normalized.replace(/[\u0600-\u06ff]+/g, function (w) {
      if (w.charAt(0) === 'و' && Object.prototype.hasOwnProperty.call(words, w.slice(1))) return ' و ' + words[w.slice(1)];
      return Object.prototype.hasOwnProperty.call(words, w) ? String(words[w]) : w;
    });
    normalized = normalized.replace(/(\d)\s+و\s+(\d0)(?=\s|$)/g, function (_, unit, tens) {
      return String(Number(unit) + Number(tens));
    });
    var w = normalized.match(/(\d+(?:\.\d+)?)\s*(?:كيلو|كغ|كجم|kg)/i);
    var r = normalized.match(/(\d+)\s*(?:تكرار|عدات|عده|عدة|reps)/i);
    if (w && Number(w[1]) <= 2000) $('log-weight').value = w[1];
    if (r && Number(r[1]) > 0 && Number(r[1]) <= 9999) $('log-reps').value = r[1];
    return !!(w && r);
  }
  $('speak').onclick = function () {
    if (recognition) { recognition.stop(); return; }
    if (recorder && recorder.state === 'recording') { message('أوقف تسجيل المقطع أولاً.', true); return; }
    var Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) {
      $('voice-help').textContent = 'الإملاء غير متاح في هذا المتصفح. اضغط حقل النص واستخدم ميكروفون لوحة المفاتيح، ثم أدخل الوزن والتكرارات.';
      $('transcript').focus(); return;
    }
    try {
      var r = new Recognition(); recognition = r; r.lang = 'ar-SY'; r.interimResults = false; r.maxAlternatives = 1;
      r.onresult = function (event) {
        var text = event.results[0][0].transcript; $('transcript').value = text;
        var matched = parseSpeech(text);
        $('voice-help').textContent = matched ? 'راجع الوزن والتكرارات قبل الحفظ.' : 'تم نسخ الكلام. أكمل الأرقام أو صححها يدوياً.';
      };
      r.onerror = function () { $('voice-help').textContent = 'تعذر الإملاء. تحقق من إذن الميكروفون أو استخدم ميكروفون لوحة المفاتيح.'; };
      r.onend = function () { recognition = null; $('speak').textContent = '🎙 إملاء الوزن'; };
      r.start(); $('speak').textContent = 'إيقاف الإملاء';
    } catch (e) { recognition = null; $('voice-help').textContent = 'تعذر بدء الإملاء. استخدم ميكروفون لوحة المفاتيح.'; }
  };
  $('transcript').onchange = function () {
    if (parseSpeech(this.value)) $('voice-help').textContent = 'راجع الأرقام المستخرجة قبل الحفظ.';
  };
  function showAudio() {
    var host = $('audio-preview'); host.textContent = '';
    if (!audioBlob) return;
    audioUrl = URL.createObjectURL(audioBlob);
    var player = document.createElement('audio'); player.controls = true; player.src = audioUrl; host.appendChild(player);
    host.appendChild(button('إزالة المقطع', clearAudio));
  }
  $('record').onclick = function () {
    if (recorder && recorder.state === 'recording') { recorder.stop(); return; }
    if (recognition) { message('أوقف الإملاء أولاً.', true); return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) {
      $('voice-help').textContent = 'تسجيل المقاطع غير متاح هنا. جرّب الإملاء أو افتح التطبيق عبر HTTPS في متصفح يدعم التسجيل.'; return;
    }
    $('record').disabled = true;
    var owner = selected;
    navigator.mediaDevices.getUserMedia({ audio: true }).then(function (s) {
      $('record').disabled = false;
      if (selected !== owner) { s.getTracks().forEach(function (t) { t.stop(); }); return; }
      stream = s; chunks = [];
      try {
        recorder = new MediaRecorder(s);
        recorder.ondataavailable = function (e) { if (e.data.size) chunks.push(e.data); };
        recorder.onstop = function () {
          s.getTracks().forEach(function (t) { t.stop(); }); stream = null;
          if (selected === owner) {
            clearAudio(); audioBlob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' }); showAudio();
          }
          $('record').textContent = 'تسجيل مقطع صوتي';
        };
        recorder.start(); $('record').textContent = 'إيقاف التسجيل';
        $('voice-help').textContent = 'قل الوزن والتكرارات ثم أوقف التسجيل. أدخل الأرقام أو استخدم الإملاء.';
      } catch (e) { s.getTracks().forEach(function (t) { t.stop(); }); stream = null; message('تعذر بدء التسجيل.', true); }
    }, function () { $('record').disabled = false; message('تعذر الوصول إلى الميكروفون. تحقق من الإذن واستخدم اتصال HTTPS.', true); });
  };
  function blobToData(blob) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader(); r.onload = function () { resolve(r.result); }; r.onerror = reject; r.readAsDataURL(blob);
    });
  }
  function dataToBlob(data) {
    var m = /^data:(audio\/[a-z0-9.+;= -]+);base64,([A-Za-z0-9+/=]+)$/i.exec(data);
    if (!m) throw new Error('Invalid audio');
    var bytes = atob(m[2]), array = new Uint8Array(bytes.length);
    for (var i = 0; i < bytes.length; i++) array[i] = bytes.charCodeAt(i);
    return new Blob([array], { type: m[1] });
  }
  $('export').onclick = function () {
    if (!ready) return;
    readPrograms().then(function (found) {
      if (!found) { message('افتح متتبع التمارين أولاً لإنشاء نسخة تشمل البرامج.', true); return null; }
      return Promise.all(state.logs.map(function (l) {
      var copy = Object.assign({}, l);
      if (!l.audio) return Promise.resolve(copy);
      return blobToData(l.audio).then(function (data) { copy.audio = data; return copy; });
      }));
    }).then(function (logs) {
      if (!logs) return;
      var original = { programs: programs, days: days, exercises: exercises, dayExercises: links };
      var blob = new Blob([JSON.stringify({ version: 2, original: original, clients: state.clients, logs: logs })], { type: 'application/json' });
      var url = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = url; a.download = 'gym-coach-backup-' + new Date().toISOString().slice(0, 10) + '.json';
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
      message('تم تجهيز النسخة الاحتياطية.');
    }, function () { message('تعذر تجهيز النسخة.', true); });
  };
  function mergeOriginal(original) {
    if (!original) return Promise.resolve();
    var names = ['programs', 'days', 'exercises', 'dayExercises'];
    names.forEach(function (name) {
      if (!Array.isArray(original[name]) || original[name].some(function (x) {
        return !x || typeof x.id !== 'string' || !x.id;
      })) throw new Error('Invalid project data');
    });
    return new Promise(function (resolve, reject) {
      var req = indexedDB.open('gym-tracker');
      req.onupgradeneeded = function () { req.transaction.abort(); };
      req.onerror = reject;
      req.onsuccess = function () {
        var db = req.result, tx;
        try {
          tx = db.transaction(names, 'readwrite');
          names.forEach(function (name) {
            var store = tx.objectStore(name);
            original[name].forEach(function (item) {
              var get = store.get(item.id);
              get.onsuccess = function () { if (!get.result) store.add(item); };
            });
          });
          tx.oncomplete = function () { db.close(); resolve(); };
          tx.onerror = tx.onabort = function () { db.close(); reject(tx.error); };
        } catch (e) { db.close(); reject(e); }
      };
    });
  }
  $('import').onchange = function () {
    var file = this.files[0]; this.value = ''; if (!file || !ready) return;
    var r = new FileReader();
    r.onload = function () {
      try {
        var data = JSON.parse(r.result);
        if ([1, 2].indexOf(data.version) < 0 || !Array.isArray(data.clients) || !Array.isArray(data.logs)) throw new Error();
        var seen = {};
        data.clients.forEach(function (c) {
          if (!c || typeof c.id !== 'string' || seen[c.id] || typeof c.name !== 'string' ||
            ['مبتدئ', 'متوسط', 'متقدم'].indexOf(c.level) < 0 || typeof c.programId !== 'string') throw new Error();
          seen[c.id] = true;
        });
        var logIds = {};
        data.logs.forEach(function (l) {
          if (!l || typeof l.id !== 'string' || logIds[l.id] || !seen[l.clientId] || typeof l.exerciseId !== 'string' ||
            typeof l.exerciseName !== 'string' || typeof l.weight !== 'number' || !isFinite(l.weight) || l.weight < 0 || l.weight > 2000 ||
            typeof l.reps !== 'number' || l.reps < 1 || l.reps > 9999 || l.reps % 1 || !isFinite(l.date)) throw new Error();
          logIds[l.id] = true;
          if (l.audio) l.audio = dataToBlob(l.audio);
        });
        if (!confirm('ستستبدل بيانات المتدربين الحالية بهذه النسخة. ستضاف البرامج الناقصة دون تغيير الموجودة. هل تريد المتابعة؟')) return;
        mergeOriginal(data.version === 2 ? data.original : null).then(function () {
          return readPrograms();
        }).then(function () {
          commit(function (s) { s.clients = data.clients; s.logs = data.logs; }, function () {
            selected = ''; resetEdit(); stopVoice(); clearAudio(); message('تمت استعادة بيانات المتدربين.');
          });
        }, function () { message('تعذرت استعادة البرامج. افتح متتبع التمارين أولاً ثم أعد المحاولة.', true); });
      } catch (e) { message('الملف غير صالح أو غير متوافق.', true); }
    };
    r.onerror = function () { message('تعذر قراءة الملف.', true); }; r.readAsText(file);
  };
  openCoach().then(loadState).then(function (saved) {
    if (saved && Array.isArray(saved.clients) && Array.isArray(saved.logs)) state = saved;
    ready = true; return readPrograms();
  }).then(function (found) {
    render();
    if (!found) message('افتح متتبع التمارين أولاً لإنشاء برنامج، ثم ارجع لهذه الصفحة.', true);
  }, function () { message('تعذر فتح التخزين المحلي. لم يتم تغيير بياناتك.', true); });
}());
