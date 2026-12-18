(function () {
  'use strict';
  var app = document.getElementById('app'), db, current = '', screen = 'home';
  function id() { return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12); }
  function el(tag, text) { var n = document.createElement(tag); if (text != null) n.textContent = text; return n; }
  function add(parent, tag, text) { var n = el(tag, text); parent.appendChild(n); return n; }
  function btn(parent, text, action) { var n = add(parent, 'button', text); n.type = 'button'; n.onclick = action; return n; }
  function field(parent, label, value, type) {
    var l = add(parent, 'label', label), n = add(l, 'input'); n.type = type || 'text'; n.value = value || ''; return n;
  }
  function section() { return add(app, 'section'); }
  function fail() { alert('تعذر حفظ البيانات. تحقق من مساحة التخزين.'); }
  function readAll(names) {
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(names, 'readonly'), result = {};
      names.forEach(function (name) { var r = tx.objectStore(name).getAll(); r.onsuccess = function () { result[name] = r.result; }; });
      tx.oncomplete = function () { resolve(result); }; tx.onerror = tx.onabort = reject;
    });
  }
  function write(names, fn) {
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(names, 'readwrite'); fn(tx);
      tx.oncomplete = resolve; tx.onerror = tx.onabort = reject;
    });
  }
  function go(where, key) { screen = where; current = key || ''; render(); }
  function nav() {
    app.textContent = ''; var n = section();
    btn(n, 'الرئيسية', function () { go('home'); });
    btn(n, 'البرامج', function () { go('programs'); });
    btn(n, 'مكتبة التمارين', function () { go('exercises'); });
  }
  function render() {
    nav();
    readAll(['programs', 'days', 'exercises', 'dayExercises']).then(function (d) {
      var s = section();
      if (screen === 'home') {
        add(s, 'h2', 'أهلاً بك');
        var active = d.programs.filter(function (p) { return p.status === 'active'; })[0];
        add(s, 'p', active ? 'البرنامج الحالي · ' + active.name : 'أنشئ برنامجك الأول.');
        btn(s, 'عرض البرامج', function () { go('programs'); }); return;
      }
      if (screen === 'programs') {
        add(s, 'h2', 'البرامج'); var name = field(s, 'اسم البرنامج');
        btn(s, 'إنشاء برنامج', function () {
          if (!name.value.trim()) return;
          var now = Date.now(), key = id(), active = d.programs.some(function (p) { return p.status === 'active'; });
          write(['programs'], function (tx) {
            tx.objectStore('programs').add({ id: key, name: name.value.trim(), status: active ? 'draft' : 'active',
              createdAt: now, activatedAt: active ? null : now, archivedAt: null });
          }).then(function () { go('program', key); }, fail);
        });
        d.programs.forEach(function (p) { var row = add(s, 'div'); row.className = 'item';
          btn(row, p.name + ' · ' + ({ active: 'فعّال', draft: 'مسودة', archived: 'موقوف' }[p.status] || ''), function () { go('program', p.id); });
        }); return;
      }
      if (screen === 'program') {
        var p = d.programs.filter(function (x) { return x.id === current; })[0]; if (!p) return;
        add(s, 'h2', p.name); var edit = field(s, 'اسم البرنامج', p.name);
        btn(s, 'حفظ الاسم', function () { if (!edit.value.trim()) return;
          p.name = edit.value.trim(); write(['programs'], function (tx) { tx.objectStore('programs').put(p); }).then(render, fail);
        });
        if (p.status !== 'active') btn(s, 'تفعيل البرنامج', function () {
          if (!confirm('تفعيل البرنامج وإيقاف البرنامج الفعّال الحالي؟')) return;
          var now = Date.now();
          write(['programs'], function (tx) {
            var store = tx.objectStore('programs');
            d.programs.forEach(function (x) { if (x.status === 'active') { x.status = 'archived'; x.archivedAt = now; store.put(x); } });
            p.status = 'active'; p.activatedAt = now; p.archivedAt = null; store.put(p);
          }).then(render, fail);
        });
        if (p.status === 'active') btn(s, 'إيقاف البرنامج', function () {
          if (!confirm('إيقاف البرنامج مع الاحتفاظ به؟')) return;
          p.status = 'archived'; p.archivedAt = Date.now();
          write(['programs'], function (tx) { tx.objectStore('programs').put(p); }).then(render, fail);
        });
        else btn(s, 'حذف البرنامج', function () {
          if (!confirm('حذف البرنامج وأيامه وتمارينه نهائياً؟ سيبقى سجل المتدربين محفوظاً.')) return;
          var dayIds = d.days.filter(function (x) { return x.programId === p.id; }).map(function (x) { return x.id; });
          write(['programs', 'days', 'dayExercises'], function (tx) {
            tx.objectStore('programs').delete(p.id);
            dayIds.forEach(function (key) { tx.objectStore('days').delete(key); });
            d.dayExercises.forEach(function (x) { if (dayIds.indexOf(x.dayId) >= 0) tx.objectStore('dayExercises').delete(x.id); });
          }).then(function () { go('programs'); }, fail);
        });
        var dayName = field(s, 'اسم اليوم');
        btn(s, 'إضافة يوم', function () {
          if (!dayName.value.trim()) return;
          var list = d.days.filter(function (x) { return x.programId === p.id; });
          write(['days'], function (tx) { tx.objectStore('days').add({ id: id(), programId: p.id,
            name: dayName.value.trim(), isRest: false, order: list.length }); }).then(render, fail);
        });
        btn(s, 'إضافة يوم راحة', function () {
          var list = d.days.filter(function (x) { return x.programId === p.id; });
          write(['days'], function (tx) { tx.objectStore('days').add({ id: id(), programId: p.id,
            name: 'راحة', isRest: true, order: list.length }); }).then(render, fail);
        });
        d.days.filter(function (x) { return x.programId === p.id; }).sort(function (a,b) { return a.order-b.order; }).forEach(function (day) {
          var row = add(s, 'div'); row.className = 'item'; add(row, 'h3', day.name);
          var dn = field(row, 'اسم اليوم', day.name);
          btn(row, 'حفظ اسم اليوم', function () { if (!dn.value.trim()) return;
            day.name = dn.value.trim(); write(['days'], function (tx) { tx.objectStore('days').put(day); }).then(render, fail);
          });
          btn(row, 'حذف اليوم', function () {
            if (!confirm('حذف اليوم وتمارينه من البرنامج؟')) return;
            write(['days', 'dayExercises'], function (tx) {
              tx.objectStore('days').delete(day.id);
              d.dayExercises.forEach(function (x) { if (x.dayId === day.id) tx.objectStore('dayExercises').delete(x.id); });
            }).then(render, fail);
          });
          if (day.isRest) return;
          var items = d.dayExercises.filter(function (x) { return x.dayId === day.id; }).sort(function (a,b) { return a.order-b.order; });
          items.forEach(function (item) {
            var ex = d.exercises.filter(function (x) { return x.id === item.exerciseId; })[0];
            var box = add(row, 'div'); box.className = 'item'; add(box, 'strong', ex ? ex.nameAr : 'تمرين');
            var sets = field(box, 'المجموعات', item.targetSets || '', 'number'), reps = field(box, 'التكرارات', item.targetReps || '');
            var note = field(box, 'ملاحظات', item.note || '');
            btn(box, 'حفظ', function () { item.targetSets = sets.value ? Number(sets.value) : null; item.targetReps = reps.value; item.note = note.value;
              write(['dayExercises'], function (tx) { tx.objectStore('dayExercises').put(item); }).then(render, fail);
            });
            btn(box, 'إزالة من اليوم', function () { if (!confirm('إزالة التمرين من هذا اليوم؟')) return;
              write(['dayExercises'], function (tx) { tx.objectStore('dayExercises').delete(item.id); }).then(render, fail);
            });
          });
          var select = add(row, 'select');
          d.exercises.filter(function (x) { return !x.archived; }).forEach(function (x) {
            var o = add(select, 'option', x.nameAr || x.nameEn); o.value = x.id;
          });
          btn(row, 'إضافة تمرين', function () { if (!select.value) return;
            var order = items.reduce(function (m, x) { return Math.max(m, x.order + 1); }, 0);
            write(['dayExercises'], function (tx) { tx.objectStore('dayExercises').add({ id: id(), dayId: day.id,
              exerciseId: select.value, order: order, targetSets: null, targetReps: '', note: '' }); }).then(render, fail);
          });
        }); return;
      }
      if (screen === 'exercises') {
        add(s, 'h2', 'مكتبة التمارين'); var ar = field(s, 'الاسم بالعربية'), en = field(s, 'الاسم بالإنجليزية');
        btn(s, 'إضافة تمرين', function () {
          if (!ar.value.trim() && !en.value.trim()) return;
          var ex = { id: id(), nameAr: ar.value.trim(), nameEn: en.value.trim(), primaryMuscle: 'chest', secondaryMuscles: [],
            kind: 'compound', equipment: 'other', measure: 'weight_reps', notes: '', mediaUrl: '', isDefault: false, archived: false, createdAt: Date.now() };
          write(['exercises'], function (tx) { tx.objectStore('exercises').add(ex); }).then(render, fail);
        });
        d.exercises.forEach(function (x) {
          var row = add(s, 'div'); row.className = 'item'; add(row, 'strong', (x.nameAr || x.nameEn) + (x.archived ? ' · مؤرشف' : ''));
          var a = field(row, 'الاسم بالعربية', x.nameAr), b = field(row, 'الاسم بالإنجليزية', x.nameEn);
          btn(row, 'حفظ الاسم', function () { if (!a.value.trim() && !b.value.trim()) return;
            x.nameAr = a.value.trim(); x.nameEn = b.value.trim();
            write(['exercises'], function (tx) { tx.objectStore('exercises').put(x); }).then(render, fail);
          });
          btn(row, x.archived ? 'استرجاع' : 'أرشفة', function () { x.archived = !x.archived;
            write(['exercises'], function (tx) { tx.objectStore('exercises').put(x); }).then(render, fail);
          });
        });
      }
    }, fail);
  }
  var req = indexedDB.open('gym-tracker', 10);
  req.onupgradeneeded = function () {
    var d = req.result;
    var schema = { exercises: ['primaryMuscle', 'archived', 'isDefault'], programs: ['status'],
      days: ['programId', 'order'], dayExercises: ['dayId', 'exerciseId', 'order'], settings: [] };
    Object.keys(schema).forEach(function (name) {
      if (d.objectStoreNames.contains(name)) return;
      var store = d.createObjectStore(name, { keyPath: name === 'settings' ? 'key' : 'id' });
      schema[name].forEach(function (index) { store.createIndex(index, index, { unique: false }); });
    });
  };
  req.onerror = fail;
  req.onsuccess = function () {
    db = req.result; db.onversionchange = function () { db.close(); };
    readAll(['exercises']).then(function (data) {
      var present = {}; data.exercises.forEach(function (x) { present[x.id] = true; });
      return write(['exercises'], function (tx) {
        gymSeed.forEach(function (a) {
          if (present['def:' + a[0]]) return;
          tx.objectStore('exercises').add({ id: 'def:' + a[0], nameAr: a[1], nameEn: a[2], primaryMuscle: a[3],
            secondaryMuscles: a[4], kind: a[5], equipment: a[6], measure: a[7] || 'weight_reps',
            notes: '', mediaUrl: '', isDefault: true, archived: false, createdAt: 0 });
        });
      });
    }).then(render, fail);
  };
}());
