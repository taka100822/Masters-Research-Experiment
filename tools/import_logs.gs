/**
 * 実験ログの自動取り込み（README 6.9）
 *
 * Googleドライブの「実験ログ」フォルダにある本番ログのCSVを、
 * 分析シート「.実験分析」の「ログ」タブへ足す。
 *
 * 使い方（最初の1回だけ）：
 *   1. シートの「拡張機能 → Apps Script」にこのファイルの中身を貼って保存
 *   2. 関数 setup を1回実行し、権限の確認を許可する（1日1回のトリガーができる）
 *   3. シートを開き直すと、メニューに「ログ取り込み」が出る
 */

// 実験ログのフォルダ（別のフォルダに変えるときはここだけ直す）
const FOLDER_ID = '1iysFkpuL_McuwhGsFA25OjnO1rjAY1Bj';

const LOG_SHEET = 'ログ';
const RECORD_SHEET = '取り込み記録';
const TIME_ZONE = 'Asia/Tokyo';

// 6.6 の列
const HEADER = [
  'session_id', 'participant_id', 'condition', 'set', 'timestamp', 'play_time',
  'event_type', 'npc_id', 'node_id', 'text', 'player_input', 'choice_index',
  'clue_id', 'duration', 'is_error', 'detail',
];
// 数値として入れる列（set・play_time・node_id・choice_index・duration・is_error）
const NUMERIC_COLUMNS = [3, 5, 8, 11, 13, 14];

// 本番ログの名前：P001_A_S1_20261120_110540.csv（チュートリアル・T001・summary.csv は合わない）
const NAME_PATTERN = /^(P(\d{3}))_([AB])_S([12])_\d{8}_\d{6}\.csv$/;

const RECORD_HEADER = ['日時', 'ファイル名', 'session_id', '足した行数', '結果', 'ファイルID', 'ファイルの更新日時'];

/** シートを開いたときにメニューを出す */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('ログ取り込み')
    .addItem('今すぐ取り込む', 'importLogsFromMenu')
    .addToUi();
}

/** 最初に1回だけ実行する：1日1回のトリガーを作り、1回取り込む */
function setup() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'importLogs')
    .forEach(t => ScriptApp.deleteTrigger(t));
  // 1日1回、23時台（実験が終わったあと）に動かす。時刻は Google が23〜24時の間で決める
  ScriptApp.newTrigger('importLogs').timeBased().everyDays(1).atHour(23).inTimezone(TIME_ZONE).create();
  getRecordSheet_();
  importLogs();
}

/** メニューから実行したとき：結果を画面に出す */
function importLogsFromMenu() {
  const result = importLogs();
  if (result === null) {
    SpreadsheetApp.getUi().alert('ほかの取り込みが動いています。少し待ってからやり直してください。');
    return;
  }
  SpreadsheetApp.getUi().alert(
    '取り込んだファイル：' + result.imported + '件\n' +
    '取り込まなかったファイル：' + result.rejected + '件' +
    (result.rejected > 0 ? '（理由は「取り込み記録」タブ）' : ''));
}

/** 1日1回のトリガーとメニューから呼ばれる本体 */
function importLogs() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return null;
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const logSheet = ss.getSheetByName(LOG_SHEET);
    if (!logSheet) throw new Error('「' + LOG_SHEET + '」タブがありません');
    const recordSheet = getRecordSheet_();

    const existingSessions = readExistingSessions_(logSheet);
    const rejectedBefore = readRejectedFiles_(recordSheet);
    const result = { imported: 0, rejected: 0 };

    const files = [];
    const it = DriveApp.getFolderById(FOLDER_ID).getFiles();
    while (it.hasNext()) files.push(it.next());
    files.sort((a, b) => a.getName() < b.getName() ? -1 : 1);

    files.forEach(file => {
      const name = file.getName();
      const match = name.match(NAME_PATTERN);
      if (!match || Number(match[2]) === 0) return; // 本番ログではない・P000

      const updated = file.getLastUpdated().toISOString();
      // 前に「取り込まない」とした同じ版のファイルは、記録を増やさない
      if (rejectedBefore[file.getId()] === updated) return;

      const parsed = parseLog_(file, match);
      if (parsed.error) {
        appendRecord_(recordSheet, name, parsed.sessionId || '', 0, '取り込まない：' + parsed.error, file.getId(), updated);
        result.rejected++;
        return;
      }
      if (existingSessions.has(parsed.sessionId)) return; // 取り込み済み（記録しない）

      appendRows_(logSheet, parsed.rows);
      existingSessions.add(parsed.sessionId);
      appendRecord_(recordSheet, name, parsed.sessionId, parsed.rows.length, '取り込んだ', file.getId(), updated);
      result.imported++;
    });

    SpreadsheetApp.flush();
    return result;
  } finally {
    lock.releaseLock();
  }
}

/** CSVを読み、確かめて、「ログ」タブに入れる形にする */
function parseLog_(file, match) {
  const text = file.getBlob().getDataAsString('UTF-8')
    .replace(/^﻿/, '')
    .replace(/\r\n?/g, '\n');
  const table = Utilities.parseCsv(text).filter(r => r.some(c => c !== ''));
  if (table.length === 0) return { error: '中身が空' };

  const header = table[0];
  if (header.length !== HEADER.length || header.some((h, i) => h !== HEADER[i])) {
    return { error: '1行目の列が6.6と違う' };
  }
  const data = table.slice(1);
  if (data.length === 0) return { error: '中身が空' };

  const sessionId = data[0][0];
  const participant = match[1], condition = match[3], set = match[4];
  for (let i = 0; i < data.length; i++) {
    const r = data[i];
    if (r.length !== HEADER.length) return { sessionId, error: (i + 2) + '行目の列の数が違う' };
    if (r[0] !== sessionId) return { sessionId, error: 'session_idが2種類ある' };
    if (r[1] !== participant || r[2] !== condition || r[3] !== set) {
      return { sessionId, error: '中のparticipant_id・condition・set（' + r[1] + '・' + r[2] + '・' + r[3] + '）がファイル名と違う' };
    }
  }

  const rows = data
    .filter(r => r[6] !== 'npc_line')
    .map(r => r.map((v, col) => toCell_(v, col)));
  return { sessionId, rows };
}

/** 数値の列は数値、ほかは文字として入れる（日時・文章が化けないように先頭に ' を付ける） */
function toCell_(value, col) {
  if (value === '') return '';
  if (NUMERIC_COLUMNS.indexOf(col) >= 0) {
    const n = Number(value);
    if (!isNaN(n)) return n;
  }
  return "'" + value;
}

function readExistingSessions_(logSheet) {
  const last = logSheet.getLastRow();
  const set = new Set();
  if (last < 2) return set;
  logSheet.getRange(2, 1, last - 1, 1).getValues().forEach(r => { if (r[0] !== '') set.add(String(r[0])); });
  return set;
}

/** 前に「取り込まない」とした ファイルID → そのときのファイルの更新日時 */
function readRejectedFiles_(recordSheet) {
  const last = recordSheet.getLastRow();
  const map = {};
  if (last < 2) return map;
  recordSheet.getRange(2, 1, last - 1, RECORD_HEADER.length).getValues().forEach(r => {
    if (String(r[4]).indexOf('取り込まない') === 0) map[r[5]] = String(r[6]);
  });
  return map;
}

function appendRows_(logSheet, rows) {
  const start = logSheet.getLastRow() + 1;
  const need = start + rows.length - 1;
  const max = logSheet.getMaxRows();
  if (need > max) logSheet.insertRowsAfter(max, need - max + 500);
  logSheet.getRange(start, 1, rows.length, HEADER.length).setValues(rows);
}

function getRecordSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(RECORD_SHEET);
  if (!sheet) {
    sheet = ss.insertSheet(RECORD_SHEET);
    sheet.getRange(1, 1, 1, RECORD_HEADER.length).setValues([RECORD_HEADER]).setFontWeight('bold');
    sheet.setFrozenRows(1);
    sheet.setColumnWidth(1, 150);
    sheet.setColumnWidth(2, 260);
    sheet.setColumnWidth(3, 170);
    sheet.setColumnWidth(5, 360);
  }
  return sheet;
}

function appendRecord_(recordSheet, name, sessionId, count, result, fileId, updated) {
  const now = Utilities.formatDate(new Date(), TIME_ZONE, 'yyyy-MM-dd HH:mm:ss');
  recordSheet.appendRow(["'" + now, "'" + name, "'" + sessionId, count, "'" + result, "'" + fileId, "'" + updated]);
}
