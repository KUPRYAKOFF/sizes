const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const crypto = require('node:crypto');
const source = fs.readFileSync('apps-script/Code.gs', 'utf8');

function backend() {
  const rows = [
    ['ФИО', 'Размер одежды', 'Группа', 'Номер', 'Email'],
    ['Тестов Первый Студент', '', 'Группа А', '89990000001', 'private@example.test'],
    ['Тестов Второй Студент', '48', 'Группа Б', '89990000002', 'secret@example.test']
  ];
  const properties = { ACCESS_SALT: 'salt', ID_SECRET: 'test-identity-secret' };
  let released = 0, hasFormula = false;
  const sheet = {
    getSheetId: () => 0,
    getDataRange: () => ({ getDisplayValues: () => rows.map((row) => [...row]) }),
    getRange: (r, c) => ({
      getFormula: () => hasFormula ? '=1' : '',
      setNumberFormat: () => {},
      setValue: (value) => { rows[r - 1][c - 1] = value.startsWith("'") ? value.slice(1) : value; },
      getDisplayValue: () => rows[r - 1][c - 1]
    })
  };
  const context = vm.createContext({
    SpreadsheetApp: { openById: () => ({ getSheets: () => [sheet] }), getUi: () => ({}), flush() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (key) => properties[key], setProperties: (values) => Object.assign(properties, values) }) },
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      Charset: { UTF_8: 'utf8' }, DigestAlgorithm: { SHA_256: 'sha256' },
      computeDigest: (_, value) => crypto.createHash('sha256').update(value).digest(),
      computeHmacSha256Signature: (value, secret) => crypto.createHmac('sha256', secret).update(value).digest(),
      base64EncodeWebSafe: (buffer) => Buffer.from(buffer).toString('base64url')
    },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => { released++; } }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (value) => ({ setMimeType: () => JSON.parse(value) }) }
  });
  vm.runInContext(source, context);
  properties.ACCESS_HASH = context.digest_('saltvalid-code-123456');
  const call = (payload) => context.doPost({ parameter: { payload: JSON.stringify({ accessCode: 'valid-code-123456', ...payload }) } });
  return { call, rows, properties, context, released: () => released, setFormula: () => { hasFormula = true; } };
}

test('private list requires a valid code; emails and row numbers are excluded', () => {
  const b = backend();
  assert.equal(b.call({ action: 'list', accessCode: 'invalid-code-0000' }).code, 'UNAUTHORIZED');
  const result = b.call({ action: 'list' });
  assert.equal(result.students.length, 2);
  assert.deepEqual(Object.keys(result.students[0]).sort(), ['group', 'id', 'name', 'phone', 'size']);
  assert.equal(JSON.stringify(result).includes('@example.test'), false);
});
test('save resolves the correct student after spreadsheet sorting and changes only size', () => {
  const b = backend(), student = b.call({ action: 'list' }).students[0];
  [b.rows[1], b.rows[2]] = [b.rows[2], b.rows[1]];
  const before = JSON.stringify(b.rows[1]);
  assert.equal(b.call({ action: 'save', id: student.id, expectedSize: '', size: 'Куртка 52, рост 182' }).ok, true);
  assert.equal(b.rows[2][1], 'Куртка 52, рост 182');
  assert.equal(JSON.stringify(b.rows[1]), before);
  assert.equal(b.rows[2][4], 'private@example.test');
  assert.equal(b.released(), 1);
});
test('conflicting changes are preserved, identical retries succeed, and empty values clear sizes', () => {
  const b = backend(), student = b.call({ action: 'list' }).students[1];
  b.rows[2][1] = '50';
  assert.equal(b.call({ action: 'save', id: student.id, expectedSize: '48', size: '52' }).code, 'CONFLICT');
  assert.equal(b.rows[2][1], '50');
  assert.equal(b.call({ action: 'save', id: student.id, expectedSize: '48', size: '50' }).ok, true);
  assert.equal(b.call({ action: 'save', id: student.id, expectedSize: '50', size: '' }).size, '');
});
test('duplicate and changed identities cannot update an arbitrary student', () => {
  const b = backend(), student = b.call({ action: 'list' }).students[0];
  b.rows.push([...b.rows[1]]);
  assert.equal(b.call({ action: 'save', id: student.id, expectedSize: '', size: 'M' }).code, 'STUDENT_CHANGED');
  b.rows.pop(); b.rows[1][2] = 'Новая группа';
  assert.equal(b.call({ action: 'save', id: student.id, expectedSize: '', size: 'M' }).code, 'STUDENT_CHANGED');
});
test('free-form values cannot execute a formula and existing formulas are protected', () => {
  const b = backend(), student = b.call({ action: 'list' }).students[0];
  assert.equal(b.call({ action: 'save', id: student.id, expectedSize: '', size: '=IMPORTXML("test")' }).size, '=IMPORTXML("test")');
  b.setFormula();
  assert.equal(b.call({ action: 'save', id: student.id, expectedSize: '=IMPORTXML("test")', size: 'L' }).code, 'FORMULA_CELL');
  assert.equal(b.released(), 2);
});
test('malformed and oversized requests return controlled errors', () => {
  const b = backend();
  assert.equal(b.context.doPost({ parameter: { payload: '{' } }).ok, false);
  assert.equal(b.context.doPost({ parameter: { payload: 'x'.repeat(5000) } }).code, 'BAD_REQUEST');
  assert.equal(b.call({ action: 'save', id: 'id', expectedSize: '', size: 'x'.repeat(201) }).code, 'INVALID_SIZE');
  delete b.properties.ACCESS_HASH;
  assert.equal(b.call({ action: 'list' }).code, 'NOT_CONFIGURED');
});
test('dialog saves only a salted hash and rejects a short code', () => {
  const b = backend();
  assert.throws(() => b.context.configureAccess('short'), /12/);
  const identitySecret = b.properties.ID_SECRET;
  assert.equal(b.context.configureAccess('new-secret-code-123456').ok, true);
  assert.equal(b.properties.ID_SECRET, identitySecret);
  assert.equal(JSON.stringify(b.properties).includes('new-secret-code-123456'), false);
  assert.equal(b.call({ action: 'list', accessCode: 'new-secret-code-123456' }).ok, true);
  assert.equal(b.call({ action: 'list' }).code, 'UNAUTHORIZED');
});
