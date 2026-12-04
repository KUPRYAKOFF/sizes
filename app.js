const $ = (id) => document.getElementById(id);
const demo = new URLSearchParams(location.search).get('demo') === '1';
const collator = new Intl.Collator('ru', { sensitivity: 'base', numeric: true });
let students = [], accessCode = '', selectedStudent = null, saving = false, loading = false, sessionVersion = 0, toastTimer;
const demoStudents = [
  ['Александров Михаил Сергеевич', '3ЭС 1-24', '50–52, рост 182'],
  ['Белова Анна Дмитриевна', '3ЭС 1-24', ''],
  ['Васильев Артём Андреевич', '3РЗ-24', 'Куртка 48, брюки 46'],
  ['Громова Софья Игоревна', '3РЗ-24', '44, рост 170'],
  ['Данилов Иван Олегович', '3ЭС 1-24', ''],
  ['Егорова Мария Алексеевна', '3РЗ-24', '42–44'],
  ['Жуков Максим Павлович', '3ЭС 1-24', ''],
  ['Захарова Дарья Романовна', '3РЗ-24', '46']
].map(([name, group, size], index) => ({ id: `demo-${index}`, name, group, size, phone: '' }));

function storageGet(key) { try { return localStorage.getItem(key) || ''; } catch { return ''; } }
function endpoint() { return window.SIZES_CONFIG?.API_URL || storageGet('sizes-endpoint'); }
function validEndpoint(value) { return /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(value); }
function showError(id, message = '') { $(id).textContent = message; $(id).hidden = !message; }
function toast(message) { clearTimeout(toastTimer); $('toast').textContent = message; $('toast').hidden = false; toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3500); }
function normalize(value) { return String(value).toLocaleLowerCase('ru').replaceAll('ё', 'е').trim(); }
function phoneLink(value) {
  let digits = String(value).replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('8')) digits = `7${digits.slice(1)}`;
  return digits.length >= 10 && digits.length <= 15 ? `tel:+${digits}` : '';
}

async function request(action, data = {}) {
  const url = endpoint();
  if (!validEndpoint(url)) throw new Error('Сначала настройте подключение к Google Таблице.');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45000);
  try {
    const response = await fetch(url, {
      method: 'POST', credentials: 'omit', redirect: 'follow', signal: controller.signal,
      body: new URLSearchParams({ payload: JSON.stringify({ action, accessCode, ...data }) })
    });
    if (!response.ok) throw new Error('Google Таблица недоступна. Проверьте подключение и повторите попытку.');
    let result;
    try { result = await response.json(); } catch { throw new Error('Сервер не вернул данные. Проверьте адрес /exec и доступ «Все» при публикации Apps Script.'); }
    if (!result.ok) {
      const error = new Error(result.error || 'Не удалось выполнить запрос.');
      error.code = result.code;
      error.current = result.current;
      throw error;
    }
    return result;
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('Ответ не получен вовремя. При сохранении запись могла пройти: повторное нажатие безопасно.');
    if (error instanceof TypeError) throw new Error('Нет связи с таблицей. Проверьте интернет и настройки подключения.');
    throw error;
  } finally { clearTimeout(timer); }
}

function updateGroups() {
  const previous = $('group').value;
  $('group').replaceChildren(new Option('Все группы', ''));
  [...new Set(students.map((s) => s.group))].sort(collator.compare).forEach((group) => $('group').add(new Option(group || 'Без группы', group || '__ungrouped__')));
  if ([...$('group').options].some((o) => o.value === previous)) $('group').value = previous;
}

function render() {
  const group = $('group').value;
  const terms = normalize($('search').value).split(/\s+/).filter(Boolean);
  const filtered = students.filter((s) => (!group || (group === '__ungrouped__' ? !s.group : s.group === group)) && terms.every((term) => normalize(s.name).includes(term)));
  const groupStudents = students.filter((s) => !group || (group === '__ungrouped__' ? !s.group : s.group === group));
  const filled = groupStudents.filter((s) => s.size.trim()).length;
  const percent = groupStudents.length ? Math.round(filled / groupStudents.length * 100) : 0;
  $('filled-count').textContent = filled;
  $('total-label').textContent = `из ${groupStudents.length}`;
  $('progress-label').textContent = `${percent}%`;
  $('progress-bar').style.width = `${percent}%`;
  $('visible-count').textContent = filtered.length;
  $('empty').hidden = filtered.length > 0;
  if (!students.length) $('empty').querySelector('p').textContent = 'В таблице пока нет студентов. Добавьте строки в Google Таблице и обновите список.';
  else $('empty').querySelector('p').textContent = 'Измените имя в поиске или выберите другую группу.';
  const fragment = document.createDocumentFragment();
  filtered.forEach((student) => {
    const card = document.createElement('article'); card.className = 'student-card';
    const main = document.createElement('button'); main.className = 'student-main'; main.type = 'button';
    main.setAttribute('aria-label', `${student.name}. ${student.size || 'Размер не указан'}. Изменить размер`);
    const avatar = document.createElement('span'); avatar.className = 'avatar'; avatar.ariaHidden = 'true';
    avatar.textContent = student.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
    const info = document.createElement('span'); info.className = 'student-info';
    const name = document.createElement('span'); name.className = 'student-name'; name.textContent = student.name;
    const meta = document.createElement('span'); meta.className = 'student-meta';
    const groupLabel = document.createElement('span'); groupLabel.className = 'group-badge'; groupLabel.textContent = student.group || 'Без группы';
    const divider = document.createElement('span'); divider.className = 'meta-divider'; divider.textContent = '·';
    const size = document.createElement('span'); size.className = `size-badge${student.size ? '' : ' missing'}`; size.textContent = student.size || 'Размер не указан';
    meta.append(groupLabel, divider, size); info.append(name, meta); main.append(avatar, info);
    main.addEventListener('click', () => openStudent(student)); card.append(main);
    const phone = phoneLink(student.phone);
    if (phone) {
      const call = document.createElement('a'); call.className = 'call-button'; call.href = phone; call.setAttribute('aria-label', `Позвонить: ${student.name}`);
      call.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3H4a1 1 0 0 0-1 1c0 9.4 7.6 17 17 17a1 1 0 0 0 1-1v-3l-5-2-2 2a14 14 0 0 1-7-7l2-2-2-5Z"/></svg><span>Позвонить</span>';
      card.append(call);
    } else {
      const missing = document.createElement('span'); missing.className = 'no-phone'; missing.textContent = 'Нет телефона'; card.append(missing);
    }
    fragment.append(card);
  });
  $('student-list').replaceChildren(fragment);
}

async function loadStudents() {
  if (loading) return;
  const version = sessionVersion;
  loading = true; $('refresh').disabled = true; showError('list-error');
  try {
    const result = demo ? { students: demoStudents } : await request('list');
    if (version !== sessionVersion) return;
    if (!Array.isArray(result.students)) throw new Error('Сервер вернул неверный формат списка студентов.');
    students = result.students.sort((a, b) => collator.compare(a.name, b.name));
    updateGroups(); render();
    $('login-panel').hidden = true; $('app-panel').hidden = false; $('logout').hidden = false;
    $('demo-banner').hidden = !demo;
    $('list-footer').textContent = demo ? 'Пример интерфейса · данные вымышлены' : 'Размеры сохраняются в Google Таблицу';
  } finally { loading = false; $('refresh').disabled = false; }
}

function openStudent(student) {
  selectedStudent = { ...student };
  $('edit-title').textContent = student.name;
  $('edit-group').textContent = student.group || 'Без группы';
  $('size-input').value = student.size;
  showError('save-error'); $('edit-dialog').showModal();
  $('size-input').focus();
}
function closeEdit() { if (!saving) $('edit-dialog').close(); }

$('login-form').addEventListener('submit', async (event) => {
  event.preventDefault(); accessCode = $('access-code').value;
  $('login-button').disabled = true; $('login-button').textContent = 'Загружаем список…'; showError('login-error'); $('setup-link').hidden = true;
  try { await loadStudents(); $('access-code').value = ''; }
  catch (error) { accessCode = ''; showError('login-error', error.message); $('setup-link').hidden = error.code !== 'NOT_CONFIGURED'; }
  finally { $('login-button').disabled = false; $('login-button').textContent = 'Открыть список'; }
});
$('search').addEventListener('input', render);
$('group').addEventListener('change', render);
$('reset-filters').addEventListener('click', () => { $('search').value = ''; $('group').value = ''; render(); });
$('refresh').addEventListener('click', async () => { try { await loadStudents(); toast('Список обновлён'); } catch (error) { showError('list-error', error.message); } });
$('logout').addEventListener('click', () => {
  sessionVersion++;
  accessCode = ''; students = []; selectedStudent = null;
  $('student-list').replaceChildren(); $('app-panel').hidden = true; $('login-panel').hidden = false; $('logout').hidden = true;
  $('edit-dialog').close(); $('size-input').value = ''; $('search').value = ''; $('group').replaceChildren(new Option('Все группы', ''));
  showError('login-error'); $('access-code').focus();
});
$('close-edit').addEventListener('click', closeEdit); $('cancel-edit').addEventListener('click', closeEdit);
$('edit-dialog').addEventListener('cancel', (event) => { if (saving) event.preventDefault(); });
$('edit-dialog').addEventListener('close', () => { $('size-input').value = ''; selectedStudent = null; });
$('edit-form').addEventListener('submit', async (event) => {
  event.preventDefault(); if (saving || !selectedStudent) return;
  const size = $('size-input').value.trim();
  saving = true; $('save-button').disabled = true; $('size-input').disabled = true; $('cancel-edit').disabled = true; $('close-edit').disabled = true;
  $('save-button').textContent = 'Сохраняем…'; showError('save-error');
  try {
    const result = demo ? { size } : await request('save', { id: selectedStudent.id, expectedSize: selectedStudent.size, size });
    const found = students.find((student) => student.id === selectedStudent.id);
    if (found) found.size = result.size;
    render(); $('edit-dialog').close(); toast(demo ? 'Размер изменён в примере' : 'Размер сохранён в таблицу');
  } catch (error) {
    if (error.code === 'CONFLICT' && typeof error.current === 'string') {
      selectedStudent.size = error.current;
      const found = students.find((student) => student.id === selectedStudent.id); if (found) found.size = error.current;
      render();
      showError('save-error', `В таблице размер уже изменён: «${error.current || 'не указан'}». Ваш ввод сохранён в поле. Проверьте его и нажмите «Сохранить» ещё раз для замены.`);
    } else showError('save-error', error.message);
  } finally {
    saving = false; $('save-button').disabled = false; $('size-input').disabled = false; $('cancel-edit').disabled = false; $('close-edit').disabled = false;
    $('save-button').textContent = 'Сохранить размер';
  }
});
$('connection-button').addEventListener('click', () => { $('endpoint').value = endpoint(); showError('connection-error'); $('connection-dialog').showModal(); });
$('close-connection').addEventListener('click', () => $('connection-dialog').close());
$('connection-form').addEventListener('submit', (event) => {
  event.preventDefault(); const value = $('endpoint').value.trim();
  if (!validEndpoint(value)) { showError('connection-error', 'Нужен адрес https://script.google.com/macros/s/…/exec'); return; }
  if (window.SIZES_CONFIG?.API_URL && window.SIZES_CONFIG.API_URL !== value) { showError('connection-error', 'Адрес задан в config.js. Измените его в репозитории.'); return; }
  try { localStorage.setItem('sizes-endpoint', value); } catch { showError('connection-error', 'Браузер запретил сохранение настроек. Укажите адрес в config.js.'); return; }
  $('connection-dialog').close(); toast('Подключение сохранено');
});
if (demo) loadStudents().catch((error) => showError('login-error', error.message));
