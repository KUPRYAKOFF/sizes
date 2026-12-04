/** Backend for KUPRYAKOFF/sizes. Student data must never be committed to GitHub. */
const SPREADSHEET_ID = '1N8NeMvV5pnjrFfIWST9k5Y_9rdY5421fa1ls5HXFi1E';
const SHEET_ID = 0;
const MAX_SIZE_LENGTH = 200;

/** Available to spreadsheet editors after opening or reloading the spreadsheet. */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('Размеры одежды').addItem('Код доступа', 'setup').addToUi();
}

/** Run from the bound spreadsheet's Apps Script editor once before deployment. */
function setup() {
  const html = HtmlService.createHtmlOutput(`<!doctype html><html lang="ru"><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>
  body{font:15px/1.5 system-ui,sans-serif;color:#172338;margin:24px}label{display:block;margin:16px 0 6px;font-weight:600}input,button{font:inherit;width:100%;box-sizing:border-box;padding:12px;border-radius:9px}input{border:1px solid #ccd4e2}button{margin-top:22px;border:0;background:#375de7;color:white;cursor:pointer}button:disabled{opacity:.6}p{color:#65738a}#error{color:#b13939}#success{padding:16px;background:#edf5f0;border-radius:10px}
  </style></head><body><form id="form"><p>Задайте код для входа в приложение. От 12 до 256 символов. Код не нужно публиковать в GitHub.</p>
  <label for="code">Код доступа</label><input id="code" type="password" minlength="12" maxlength="256" required autocomplete="new-password">
  <label for="confirm">Повторите код</label><input id="confirm" type="password" minlength="12" maxlength="256" required autocomplete="new-password">
  <p id="error" role="alert"></p><button id="save" type="submit">Сохранить код</button></form>
  <div id="success" hidden><strong>Код доступа сохранён.</strong><p>Теперь можно войти в приложение. Это окно можно закрыть.</p></div>
  <script>document.getElementById('form').addEventListener('submit',function(e){e.preventDefault();var code=document.getElementById('code').value;var error=document.getElementById('error');if(code!==document.getElementById('confirm').value){error.textContent='Коды не совпадают.';return;}error.textContent='';var button=document.getElementById('save');button.disabled=true;button.textContent='Сохраняем…';google.script.run.withSuccessHandler(function(){document.getElementById('form').reset();document.getElementById('form').hidden=true;document.getElementById('success').hidden=false;}).withFailureHandler(function(err){error.textContent=err.message||'Не удалось сохранить код.';button.disabled=false;button.textContent='Сохранить код';}).configureAccess(code);});</script></body></html>`).setWidth(440).setHeight(480);
  SpreadsheetApp.getUi().showModalDialog(html, 'Код доступа к размерам');
}

/** Called by the bound spreadsheet's settings dialog, not by the public JSON API. */
function configureAccess(code) {
  SpreadsheetApp.getUi(); // Settings may only run in the bound spreadsheet UI.
  if (typeof code !== 'string' || code.length < 12 || code.length > 256) throw new Error('Нужно от 12 до 256 символов.');
  const properties = PropertiesService.getScriptProperties();
  const salt = Utilities.getUuid();
  properties.setProperties({ ACCESS_SALT: salt, ACCESS_HASH: digest_(salt + code), ID_SECRET: properties.getProperty('ID_SECRET') || Utilities.getUuid() + Utilities.getUuid() });
  return { ok: true };
}

function doGet() { return json_({ ok: true, service: 'sizes', version: 1 }); }

function doPost(event) {
  try {
    const raw = event && event.parameter && event.parameter.payload;
    if (typeof raw !== 'string' || raw.length > 4096) return json_({ ok: false, code: 'BAD_REQUEST', error: 'Некорректный запрос.' });
    const payload = JSON.parse(raw);
    if (!payload || typeof payload !== 'object') throw new Error('Некорректный запрос.');
    authorize_(payload.accessCode);
    if (payload.action === 'list') return json_({ ok: true, students: readStudents_().students.map(publicStudent_) });
    if (payload.action === 'save') return json_(saveSize_(payload));
    return json_({ ok: false, code: 'BAD_REQUEST', error: 'Неизвестное действие.' });
  } catch (error) {
    return json_({ ok: false, code: error.code || 'SERVER_ERROR', error: error.publicMessage || 'Не удалось обработать запрос. Проверьте настройки скрипта и структуру таблицы.' });
  }
}

function authorize_(code) {
  const properties = PropertiesService.getScriptProperties();
  const salt = properties.getProperty('ACCESS_SALT'), hash = properties.getProperty('ACCESS_HASH');
  if (!salt || !hash || !properties.getProperty('ID_SECRET')) fail_('NOT_CONFIGURED', 'Код доступа ещё не сохранён. В Google Таблице выберите «Размеры одежды → Код доступа», введите код дважды и нажмите «Сохранить код». Если меню не видно, обновите вкладку таблицы.');
  if (typeof code !== 'string' || code.length < 12 || code.length > 256 || !equal_(digest_(salt + code), hash)) fail_('UNAUTHORIZED', 'Неверный код доступа.');
}

function readStudents_() {
  const sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheets().find((item) => item.getSheetId() === SHEET_ID);
  if (!sheet) fail_('SHEET_MISSING', 'Не найден лист таблицы с gid=0.');
  const rows = sheet.getDataRange().getDisplayValues();
  const headers = (rows[0] || []).map((value) => value.trim().toLocaleLowerCase('ru'));
  const columns = { name: headers.indexOf('фио'), size: headers.indexOf('размер одежды'), group: headers.indexOf('группа'), phone: headers.indexOf('номер') };
  if (Object.keys(columns).some((key) => columns[key] < 0)) fail_('HEADERS_MISSING', 'В первой строке нужны столбцы: ФИО, Размер одежды, Группа, Номер.');
  const secret = PropertiesService.getScriptProperties().getProperty('ID_SECRET');
  const students = [];
  for (let index = 1; index < rows.length; index++) {
    const row = rows[index], name = String(row[columns.name] || '').trim();
    if (!name) continue;
    const group = String(row[columns.group] || '').trim(), phone = String(row[columns.phone] || '').trim();
    const identity = JSON.stringify([name, group, phone]);
    const id = Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(identity, secret, Utilities.Charset.UTF_8));
    students.push({ id, name, group, phone, size: String(row[columns.size] || ''), row: index + 1 });
  }
  return { sheet, columns, students };
}

function publicStudent_(student) {
  return { id: student.id, name: student.name, group: student.group, phone: student.phone, size: student.size };
}

function saveSize_(payload) {
  if (typeof payload.id !== 'string' || payload.id.length > 100 || typeof payload.size !== 'string' || typeof payload.expectedSize !== 'string') fail_('BAD_REQUEST', 'Некорректные данные размера.');
  const size = payload.size.trim();
  if (size.length > MAX_SIZE_LENGTH || /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(size)) fail_('INVALID_SIZE', 'Размер должен содержать не более 200 символов без служебных знаков.');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) fail_('BUSY', 'Таблица занята. Повторите сохранение.');
  try {
    // Re-resolve the identity from current rows; sorting between list and save is safe.
    const data = readStudents_();
    const matches = data.students.filter((student) => student.id === payload.id);
    if (matches.length !== 1) fail_('STUDENT_CHANGED', 'Студент удалён, его данные изменены или найдены дубликаты. Обновите список.');
    const student = matches[0];
    // An identical retry after a timeout is successful without overwriting anything.
    if (student.size === size) return { ok: true, size: student.size };
    if (student.size !== payload.expectedSize) return { ok: false, code: 'CONFLICT', error: 'Размер уже изменён другим пользователем.', current: student.size };
    const cell = data.sheet.getRange(student.row, data.columns.size + 1);
    if (cell.getFormula()) fail_('FORMULA_CELL', 'Поле содержит формулу. Удалите её в таблице перед редактированием размера.');
    cell.setNumberFormat('@');
    // A leading apostrophe prevents a free-form value from executing as a formula.
    cell.setValue(size.startsWith('=') || size.startsWith("'") ? "'" + size : size);
    SpreadsheetApp.flush();
    return { ok: true, size: cell.getDisplayValue() };
  } finally { lock.releaseLock(); }
}

function digest_(value) { return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, value, Utilities.Charset.UTF_8)); }
function equal_(left, right) { if (left.length !== right.length) return false; let difference = 0; for (let i = 0; i < left.length; i++) difference |= left.charCodeAt(i) ^ right.charCodeAt(i); return difference === 0; }
function fail_(code, message) { const error = new Error(message); error.code = code; error.publicMessage = message; throw error; }
function json_(value) { return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON); }
