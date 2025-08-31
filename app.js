/* =========================
   PWA + UI + LÓGICA APP
   ========================= */

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

const KEYS = {
  reminders: 'reminders_v1',
  notes: 'notes_v1',
  onboarding: 'onboarding_done_v1'
};

let reminders = load(KEYS.reminders, []);
let notes = load(KEYS.notes, []);
let editingId = null;
let dueTimers = new Map(); // id -> timeoutId
let deferredInstallPrompt = null;

/* ============ UTIL ============ */
function load(key, fallback){
  try{ return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch{ return fallback; }
}
function save(key, value){
  localStorage.setItem(key, JSON.stringify(value));
}
function uid(){ return 'id' + Math.random().toString(36).slice(2) + Date.now(); }
function toISO(dateStr, timeStr){
  // Retorna ISO local (sin zona) para comparaciones sencillas
  return `${dateStr}T${timeStr}`;
}
function fmtDateTime(iso){
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Fecha inválida';
  return d.toLocaleString([], { dateStyle:'medium', timeStyle:'short' });
}
function nowISO(){
  const d = new Date();
  // formateo yyyy-mm-ddThh:mm de forma simple
  const pad = (n)=> String(n).padStart(2,'0');
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/* ============ TABS ============ */
$$('.tab[data-tab]').forEach(btn=>{
  btn.addEventListener('click', ()=>{
    $$('.tab').forEach(b=>{ b.classList.remove('active'); b.setAttribute('aria-selected','false'); });
    btn.classList.add('active'); btn.setAttribute('aria-selected','true');
    const tab = btn.dataset.tab;
    $$('.view').forEach(v=> v.classList.remove('active'));
    $(`#view-${tab}`).classList.add('active');
  });
});
$('#btnHelp').addEventListener('click', openOnboarding);

/* ============ ONBOARDING ============ */
const onboardingEl = $('#onboarding');
const slides = Array.from($('#obSlides').children);
let obIndex = 0;
function openOnboarding(){
  obIndex = 0; updateSlides();
  onboardingEl.hidden = false;
  $('#obPrev').disabled = true;
  $('#obNext').textContent = 'Siguiente';
}
function closeOnboarding(){
  onboardingEl.hidden = true;
  localStorage.setItem(KEYS.onboarding, '1');
}
function updateSlides(){
  slides.forEach((s,i)=> s.classList.toggle('active', i===obIndex));
  $('#obPrev').disabled = obIndex===0;
  $('#obNext').textContent = (obIndex===slides.length-1) ? 'Finalizar' : 'Siguiente';
}
$('#obSkip').addEventListener('click', closeOnboarding);
$('#obPrev').addEventListener('click', ()=>{ if(obIndex>0){ obIndex--; updateSlides(); } });
$('#obNext').addEventListener('click', ()=>{
  if (obIndex < slides.length-1){ obIndex++; updateSlides(); }
  else { closeOnboarding(); }
});
if (!localStorage.getItem(KEYS.onboarding)) openOnboarding();

/* ============ FORM RECORDATORIOS ============ */
const remForm = $('#reminderForm');
const remTitle = $('#remTitle');
const remDate = $('#remDate');
const remTime = $('#remTime');
const remNote = $('#remNote');
const cancelEditBtn = $('#cancelEditBtn');

remForm.addEventListener('submit', (e)=>{
  e.preventDefault();
  const title = remTitle.value.trim();
  const date = remDate.value;
  const time = remTime.value;
  if (!title || !date || !time){
    toast('Por favor completa título, fecha y hora.');
    return;
  }
  const iso = toISO(date, time);

  if (editingId){
    reminders = reminders.map(r => r.id===editingId ? {...r, title, datetimeISO: iso, note: remNote.value.trim(), done:false, updatedAt: Date.now(), deliveredAt: null } : r);
    editingId = null;
    $('#formTitle').textContent = 'Nuevo recordatorio';
    $('#saveReminderBtn').textContent = 'Guardar';
    cancelEditBtn.hidden = true;
  }else{
    reminders.push({
      id: uid(),
      title, datetimeISO: iso,
      note: remNote.value.trim() || null,
      done: false,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      deliveredAt: null  // se marca cuando se notifica
    });
  }

  save(KEYS.reminders, reminders);
  renderReminders();
  scheduleAll();
  remForm.reset();
  // Para usabilidad, dejar fecha/hora con valor actual:
  const n = new Date();
  remDate.valueAsDate = new Date(n.getFullYear(), n.getMonth(), n.getDate());
  remTime.value = `${String(n.getHours()).padStart(2,'0')}:${String(n.getMinutes()).padStart(2,'0')}`;
  toast('¡Guardado!');
});

cancelEditBtn.addEventListener('click', ()=>{
  editingId = null;
  remForm.reset();
  $('#formTitle').textContent = 'Nuevo recordatorio';
  $('#saveReminderBtn').textContent = 'Guardar';
  cancelEditBtn.hidden = true;
});

function editReminder(id){
  const r = reminders.find(x=> x.id===id);
  if(!r) return;
  editingId = id;
  $('#formTitle').textContent = 'Editar recordatorio';
  $('#saveReminderBtn').textContent = 'Actualizar';
  cancelEditBtn.hidden = false;

  remTitle.value = r.title;
  const d = new Date(r.datetimeISO);
  remDate.value = r.datetimeISO.slice(0,10);
  remTime.value = r.datetimeISO.slice(11,16);
  remNote.value = r.note || '';
  // Cambiar a la pestaña Recordatorios por si no está allí
  document.querySelector('.tab[data-tab="reminders"]').click();
}

function toggleDone(id){
  reminders = reminders.map(r => r.id===id ? {...r, done: !r.done, updatedAt: Date.now()} : r);
  save(KEYS.reminders, reminders);
  renderReminders();
  scheduleAll();
}

function deleteReminder(id){
  reminders = reminders.filter(r=> r.id!==id);
  save(KEYS.reminders, reminders);
  clearTimer(id);
  renderReminders();
}

function renderReminders(){
  const upcoming = [];
  const doneOrPast = [];
  const now = new Date();

  reminders
    .slice()
    .sort((a,b)=> new Date(a.datetimeISO)-new Date(b.datetimeISO))
    .forEach(r=>{
      const due = new Date(r.datetimeISO);
      const isPast = due < now;
      (r.done || isPast ? doneOrPast : upcoming).push(r);
    });

  $('#upcomingList').innerHTML = upcoming.map(renderItem).join('');
  $('#doneList').innerHTML = doneOrPast.map(renderItem).join('');

  // Foco accesible
  $('#ariaStatus').textContent = `Lista actualizada: ${upcoming.length} próximos, ${doneOrPast.length} hechos o vencidos.`;
}

function renderItem(r){
  const due = new Date(r.datetimeISO);
  const isPast = due < new Date();
  const overdueBadge = (!r.done && isPast) ? `<span class="badge overdue">Vencido</span>` : '';
  const doneBadge = r.done ? `<span class="badge done">Hecho</span>` : '';
  const note = r.note ? `<div class="item-meta">📌 ${r.note}</div>` : '';

  return `
  <li class="item" data-id="${r.id}">
    <div class="item-top">
      <div class="item-title">${escapeHTML(r.title)}</div>
      <div>${overdueBadge}${doneBadge}</div>
    </div>
    <div class="item-meta">🕒 ${fmtDateTime(r.datetimeISO)}</div>
    ${note}
    <div class="item-actions">
      <button class="btn success" onclick="toggleDone('${r.id}')">${r.done ? 'Marcar pendiente' : 'Marcar hecho'}</button>
      <button class="btn" onclick="editReminder('${r.id}')">Editar</button>
      <button class="btn danger" onclick="deleteReminder('${r.id}')">Borrar</button>
    </div>
  </li>`;
}

function escapeHTML(str){
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

/* ============ NOTAS ============ */
const noteForm = $('#noteForm');
const noteText = $('#noteText');
noteForm.addEventListener('submit', (e)=>{
  e.preventDefault();
  const txt = noteText.value.trim();
  if(!txt){ toast('Escribe algo en la nota.'); return; }
  notes.push({ id: uid(), text: txt, createdAt: Date.now() });
  save(KEYS.notes, notes);
  noteText.value = '';
  renderNotes();
  toast('Nota guardada.');
});

function deleteNote(id){
  notes = notes.filter(n=> n.id!==id);
  save(KEYS.notes, notes);
  renderNotes();
}
function renderNotes(){
  $('#notesList').innerHTML = notes
    .slice().sort((a,b)=> b.createdAt - a.createdAt)
    .map(n=>`
      <li class="item">
        <div class="item-meta">${new Date(n.createdAt).toLocaleString()}</div>
        <div>${escapeHTML(n.text)}</div>
        <div class="item-actions">
          <button class="btn danger" onclick="deleteNote('${n.id}')">Borrar</button>
        </div>
      </li>
    `).join('');
}

/* ============ NOTIFICACIONES ============ */
const notifBtn = $('#btnEnableNotifications');
const notifStatus = $('#notifStatus');

notifBtn.addEventListener('click', async ()=>{
  try{
    const perm = await Notification.requestPermission();
    updateNotifUI();
    if(perm==='granted'){
      toast('Notificaciones activadas.');
      // Registro SW listo
      const reg = await navigator.serviceWorker.ready;
      // Opcional: muestra una de prueba
      await reg.showNotification('¡Listo!',{
        body:'Se activaron las notificaciones.',
        icon:'icons/icon-192.png',
        tag:'welcome'
      });
    }else{
      toast('No se activaron notificaciones.');
    }
  }catch(err){
    console.error(err);
    toast('No fue posible solicitar permisos.');
  }
});

function updateNotifUI(){
  const perm = Notification.permission;
  if(perm==='granted'){
    notifBtn.textContent = '🔕 Desactivar (desde ajustes del navegador)';
    notifBtn.disabled = true;
    notifStatus.textContent = 'Notificaciones activas.';
  }else if(perm==='denied'){
    notifBtn.textContent = 'Permiso denegado';
    notifBtn.disabled = true;
    notifStatus.textContent = 'Abre Ajustes del navegador para permitir.';
  }else{
    notifBtn.textContent = '🔔 Activar notificaciones';
    notifBtn.disabled = false;
    notifStatus.textContent = '';
  }
}

async function notifyDue(r){
  try{
    const reg = await navigator.serviceWorker.ready;
    await reg.showNotification('Recordatorio', {
      body: `${r.title} — ${fmtDateTime(r.datetimeISO)}`,
      icon: 'icons/icon-192.png',
      tag: `reminder-${r.id}`,
      data: { id: r.id },
      vibrate: [100, 30, 100],
      requireInteraction: false
    });
    // marca entregado
    reminders = reminders.map(x=> x.id===r.id ? {...x, deliveredAt: Date.now()} : x);
    save(KEYS.reminders, reminders);
  }catch(e){
    console.warn('No se pudo notificar:', e);
  }
}

/* ============ SCHEDULER LOCAL ============ */
// Programa timeouts mientras la app está abierta (web o PWA).
function clearTimer(id){
  const t = dueTimers.get(id);
  if(t){ clearTimeout(t); dueTimers.delete(id); }
}
function scheduleOne(r){
  clearTimer(r.id);
  if(r.done) return;
  const due = new Date(r.datetimeISO).getTime();
  const delta = due - Date.now();
  if (delta <= 0){
    // vencido: notifica una vez al arrancar si aún no se notificó
    if(!r.deliveredAt){
      notifyDue(r);
    }
    return;
  }
  // máximo setTimeout fiable (24 días aprox) pero aquí serán horas/días
  const t = setTimeout(()=> notifyDue(r), delta);
  dueTimers.set(r.id, t);
}
function scheduleAll(){
  // limpia timers
  for(const [id,t] of dueTimers){ clearTimeout(t); }
  dueTimers.clear();
  // reprograma
  reminders.forEach(scheduleOne);
}
// Re-chequeo periódico (por si el SO pausa timeouts largos)
setInterval(()=>{
  reminders.forEach(r=>{
    if(!r.done && !r.deliveredAt && new Date(r.datetimeISO) <= new Date()){
      notifyDue(r);
    }
  });
}, 60 * 1000);

/* ============ BOTÓN INSTALAR PWA ============ */
window.addEventListener('beforeinstallprompt', (e)=>{
  e.preventDefault();
  deferredInstallPrompt = e;
  $('#btnInstall').hidden = false;
});
$('#btnInstall').addEventListener('click', async ()=>{
  if(!deferredInstallPrompt) return;
  deferredInstallPrompt.prompt();
  await deferredInstallPrompt.userChoice;
  $('#btnInstall').hidden = true;
  deferredInstallPrompt = null;
});

/* ============ REGISTRO SERVICE WORKER ============ */
if('serviceWorker' in navigator){
  navigator.serviceWorker.register('service-worker.js')
    .then(()=> console.log('SW registrado'))
    .catch(console.error);
}

/* ============ TOAST / FEEDBACK ============ */
function toast(msg){
  $('#ariaStatus').textContent = msg;
  // También como hint visual simple:
  notifStatus.textContent = msg;
  setTimeout(()=>{ notifStatus.textContent = (Notification.permission==='granted'?'Notificaciones activas.':''); }, 2500);
}

/* ============ INICIALIZACIÓN ============ */
function setDefaultDateTimeInputs(){
  const n = new Date();
  remDate.valueAsDate = new Date(n.getFullYear(), n.getMonth(), n.getDate());
  remTime.value = `${String(n.getHours()).padStart(2,'0')}:${String(n.getMinutes()).padStart(2,'0')}`;
}
setDefaultDateTimeInputs();
renderReminders();
renderNotes();
updateNotifUI();
scheduleAll();

/* ============ EXPOSE (para inline onclick) ============ */
window.editReminder = editReminder;
window.deleteReminder = deleteReminder;
window.toggleDone = toggleDone;
