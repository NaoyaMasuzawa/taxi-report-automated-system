// ============================================================
//  ハイヤー乗務日報 自動生成スクリプト v2.0 (GitHub公開用)
//  LINE Messaging API + Google Apps Script
//  ドライバーがリアルタイムで入力する方式
// ============================================================

// ===== 🔧 設定（環境変数からセキュアに取得） =====
const prop = PropertiesService.getScriptProperties();

const CONFIG = {
  LINE_ACCESS_TOKEN : prop.getProperty('LINE_ACCESS_TOKEN'),
  TEMPLATE_ID       : prop.getProperty('TEMPLATE_ID'),
  FOLDER_NAME       : prop.getProperty('FOLDER_NAME') || 'ハイヤー運転日報自動作成データ保管庫',
  ADMIN_EMAIL       : prop.getProperty('ADMIN_EMAIL'),
};

// ===== 📊 スプレッドシートのセル配置マッピング（保守性の向上） =====
const CELL_MAP = {
  COMPANY:        'A1', // 会社名
  DATE_YM:        'B3', // 年月
  DATE_D:         'C3', // 日
  DRIVER_NAME:    'F3', // 運転者名
  VEHICLE_PREFIX: 'B4', // 車両（地名・分類番号・かな）
  VEHICLE_NUMBER: 'C4', // 車両（一連指定番号）
  AFFILIATION:    'F4', // 営業所名
  DEPARTURE_TIME: 'C5', // 出庫時刻
  RETURN_TIME:    'E5', // 帰庫時刻
  TOTAL_TIME:     'G5', // 合計時間
  OD_DEPARTURE:   'G21',// 出庫メーター
  OD_RETURN:      'G22',// 帰庫メーター
  OD_TOTAL_KM:    'G23' // 走行キロ
};

// ============================================================
//  Webhook受信
// ============================================================
function doPost(e) {
  let body = '';
  try {
    body = e.postData.contents;
    const json   = JSON.parse(body);
    const events = json.events;
    events.forEach(event => {
      if (event.type !== 'message' || event.message.type !== 'text') return;
      handleMessage(
        event.source.userId,
        event.message.text.trim(),
        event.replyToken
      );
    });
  } catch (err) {
    Logger.log('doPost error: ' + err + ' body: ' + body);
  }
  return ContentService.createTextOutput('OK');
}

// ============================================================
//  メッセージハンドラ
// ============================================================
function handleMessage(userId, text, replyToken) {
  const stateKey = 'state_' + userId;
  const dataKey  = 'data_'  + userId;
  const userKey  = 'user_'  + userId;
  let   state    = prop.getProperty(stateKey) || 'idle';
  let   data     = JSON.parse(prop.getProperty(dataKey) || '{}');
  const userInfo = JSON.parse(prop.getProperty(userKey)  || '{}');
  const send     = (msg) => push(userId, msg);

  // ── 訂正コマンド（直前の入力を取り消す） ──
  if (text === '訂正' || text === 'テイセイ' || text === 'ていせい') {
    if (data.segments && data.segments.length > 0) {
      data.segments.pop();
      data.nextSegmentType = data.segments.length % 2 === 0 ? 'pickup' : 'destination';
      save(stateKey, dataKey, state, data);
      send('↩️ 直前の入力を取り消しました。\nもう一度入力してください。');
    } else {
      send('⚠️ 取り消せる入力がありません。');
    }
    return;
  }

  // ── やり直しコマンド（最初からリセット） ──
  if (text === 'やり直し' || text === 'リセット' || text === 'reset' || text === 'RESET') {
    state = 'idle';
    data  = {};
    save(stateKey, dataKey, state, data);
    send('🔄 入力をリセットしました。\n「出庫」から始めてください。');
    return;
  }

  // ── 未登録ユーザー ──
  const isRegistering = ['register_name','register_company','register_affiliation',
                         'register_vehicle_prefix','register_vehicle_number'].includes(state);
  if (!userInfo.name && !isRegistering) {
    state = 'register_name';
    data  = {};
    save(stateKey, dataKey, state, data);
    send(
      '🚖 ハイヤー乗務日報システムへようこそ！\n\n' +
      'はじめに登録をお願いします。\n\n' +
      '①お名前を入力してください\n例：令和太郎\n（全角・半角どちらでもOK）'
    );
    return;
  }

  // ── 初回登録フロー ──
  switch (state) {
    case 'register_name':
      data.name = text;
      state = 'register_company';
      save(stateKey, dataKey, state, data);
      send(`お名前：${text} ✅\n\n②会社名を入力してください\n例：○○ハイヤー株式会社`);
      return;

    case 'register_company':
      data.company = text;
      state = 'register_affiliation';
      save(stateKey, dataKey, state, data);
      send(`会社名：${text} ✅\n\n③営業所名を入力してください\n例：松子営業所`);
      return;

    case 'register_affiliation':
      data.affiliation = text;
      state = 'register_vehicle_prefix';
      save(stateKey, dataKey, state, data);
      send(`営業所名：${text} ✅\n\n④車両番号を入力してください\n例：成田330い`);
      return;

    case 'register_vehicle_prefix':
      data.vehiclePrefix = text.trim();
      state = 'register_vehicle_number';
      save(stateKey, dataKey, state, data);
      send(`車両番号：${text} ✅\n\n⑤ナンバーを入力してください\n例：708`);
      return;

    case 'register_vehicle_number':
      data.vehicleNumber = text.trim().replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
      const newUser = {
        name          : data.name,
        company       : data.company,
        affiliation   : data.affiliation,
        vehiclePrefix : data.vehiclePrefix,
        vehicleNumber : data.vehicleNumber,
      };
      prop.setProperty(userKey, JSON.stringify(newUser));
      state = 'idle';
      data  = {};
      save(stateKey, dataKey, state, data);
      send(
        '✅ 登録完了しました！\n\n' +
        `👤 名前：${newUser.name}\n` +
        `🏢 会社：${newUser.company}\n` +
        `🏠 営業所：${newUser.affiliation}\n` +
        `🚗 車旧：${newUser.vehiclePrefix} ${newUser.vehicleNumber}\n\n` +
        '「出庫」と送ると日報入力が始まります 🚖'
      );
      return;
  }

  // ── 日報入力フロー ──
  const isStart = ['開始','日報','出庫','start','START','スタート'].some(w => text.includes(w));
  const isReturn = text.startsWith('帰庫');

  if (state === 'idle' && isStart) {
    state = 'ask_inspection';
    data  = {};
    save(stateKey, dataKey, state, data);
    send('🚖 乗務日報入力を開始します！\n\n運行前点検はお済みですか？\n\n「はい」と入力してください');
    return;
  }

  switch (state) {

    // ── 運行前点検確認 ──
    case 'ask_inspection': {
      const answer = text.trim();
      if (!['はい', 'yes', 'YES', 'Yes', 'ハイ', 'おk', 'OK', 'ok'].includes(answer)) {
        send('⚠️ 運行前点検を完了してから「はい」と入力してください');
        return;
      }
      state = 'ask_date';
      save(stateKey, dataKey, state, data);
      send('✅ 確認しました！\n\n①運転日を入力してください\n例：2026/05/21');
      break;
    }

    // ── 運転日 ──
    case 'ask_date': {
      if (!/^\d{4}\/\d{1,2}\/\d{1,2}$/.test(text.trim())) {
        send('⚠️ 日付の形式が正しくありません\n\n例：2026/05/19\n（年/月/日 スラッシュあり）');
        return;
      }
      data.date = text.trim();
      state = 'ask_alcohol';
      save(stateKey, dataKey, state, data);
      send(`📅 運転日：${text} ✅\n\nアルコールチェックは問題ありませんね？\n\n「はい」と入力してください`);
      break;
    }

    // ── アルコールチェック確認 ──
    case 'ask_alcohol': {
      const ans = text.trim();
      if (!['はい', 'yes', 'YES', 'Yes', 'ハイ', 'OK', 'ok'].includes(ans)) {
        send('⚠️ アルコールチェックを確認してから「はい」と入力してください');
        return;
      }
      state = 'ask_departure_time';
      save(stateKey, dataKey, state, data);
      send('✅ 確認しました！\n\n②出庫時刻を入力してください\n例：0830');
      break;
    }

    // ── 出庫時刻 ──
    case 'ask_departure_time': {
      const t = normalizeTime(text.trim());
      if (!t) {
        send('⚠️ 時刻を4桁で入力してください\n例：0830');
        return;
      }
      data.departureTime    = t;
      data.departureMinutes = parseTime(t);
      data.segments         = [];
      data.nextSegmentType  = 'pickup';  
      data.lastBreakMinutes = data.departureMinutes; 

      const limitMin  = data.departureMinutes + 12 * 60;
      const limitTime = formatTime(limitMin);
      const breakMin  = data.departureMinutes + 3 * 60;
      const breakTime = formatTime(breakMin);

      state = 'ask_departure_od';
      save(stateKey, dataKey, state, data);
      send(
        `🕐 出庫時刻：${t} ✅\n\n` +
        `本日は ${limitTime} までに帰庫してください。\n` +
        `${breakTime} になったら30分休憩してください🛑\n\n` +
        `③出庫時のオドメーター（走行距離計の数字）を入力してください\n例：92531\n（半角数字で入力してください）`
      );
      break;
    }

    // ── 出庫OD ──
    case 'ask_departure_od': {
      const od = parseInt(text.replace(/[^0-9]/g, ''));
      if (isNaN(od)) {
        send('⚠️ 数字を入力してください\n例：92531');
        return;
      }
      data.departureOd = od;
      state = 'driving';
      save(stateKey, dataKey, state, data);
      send(
        `📏 出庫OD：${od} km ✅\n\n` +
        `安全運転でいってらっしゃい！🚖\n\n` +
        `迎車地に着いたら時刻と地点名を送ってください\n例：1300 成田空港T1`
      );
      break;
    }

    // ── 走行中（迎車地・目的地を交互に入力） ──
    case 'driving': {

      // 帰庫処理
      if (isReturn) {
        const parts = text.split(/\s+/);
        if (parts.length < 3) {
          send('⚠️ 形式が正しくありません\n例：帰庫 1845 92823');
          return;
        }
        const returnTime = normalizeTime(parts[1]);
        const returnOd   = parseInt(parts[2].replace(/[^0-9]/g, ''));
        if (!returnTime || isNaN(returnOd)) {
          send('⚠️ 形式が正しくありません\n例：帰庫 1845 92823');
          return;
        }
        if (returnOd <= data.departureOd) {
          send('⚠️ 帰庫ODは出庫ODより大きい数字を入力してください');
          return;
        }

        data.returnTime = returnTime;
        data.returnOd   = returnOd;
        data.totalKm    = returnOd - data.departureOd;

        const totalMin  = parseTime(returnTime) - data.departureMinutes;
        data.totalTime  = formatTotalTime(totalMin);

        try {
          const ss = getOrCreateSpreadsheet(userId, data.date);
          writeToSheet(ss, data, userInfo);
          send(
            '✅ 乗務日報を記録しました！\n\n' +
            `📅 ${data.date}\n` +
            `🕐 出庫：${data.departureTime} 帰庫：${data.returnTime}\n` +
            `⏱ 総稼働：${data.totalTime}\n` +
            `🛣 走行距離：${data.totalKm} km\n\n` +
            'おつかれさまでした！\n明日に備えて車内外の清掃を！🧹'
          );
        } catch(e) {
          Logger.log('書き込みエラー: ' + e);
          send('❌ 書き込みエラー: ' + e.toString());
        }

        state = 'idle';
        data  = {};
        save(stateKey, dataKey, state, data);
        return;
      }

      // 地点入力
      const parts = text.split(/\s+/);
      if (parts.length < 2) {
        send(
          '⚠️ 形式が正しくありません\n\n' +
          '地点入力例：1300 成田空港T1\n' +
          '帰庫の場合：帰庫 1845 92823'
        );
        return;
      }

      const timeStr = normalizeTime(parts[0]);
      const place   = parts.slice(1).join(' ');

      if (!timeStr) {
        send('⚠️ 時刻を4桁で入力してください\n例：1300 成田空港T1');
        return;
      }

      const currentMinutes = parseTime(timeStr);

      // 3時間休憩チェック
      if (currentMinutes - data.lastBreakMinutes >= 3 * 60) {
        data.breakStartTime = timeStr;
        data.breakStartMinutes = currentMinutes;
        state = 'on_break';
        save(stateKey, dataKey, state, data);
        send(
          `🛑 3時間経過しました！\n` +
          `30分間休憩を取ってください。\n\n` +
          `休憩が終わったら「休憩終了」と送ってください。\n` +
          `※休憩中は何も入力しないでください。`
        );
        return;
      }

      const segmentType = data.nextSegmentType; 

      if (segmentType === 'pickup') {
        const lastSegment = data.segments.length > 0 ? data.segments[data.segments.length - 1] : null;
        const fromPlace   = lastSegment ? lastSegment.to : '車庫';
        const fromTime    = lastSegment ? lastSegment.alightTime : data.departureTime;

        data.segments.push({
          boardTime  : fromTime,
          from       : fromPlace,
          to         : place,
          alightTime : timeStr,
          status     : '迎',
          persons    : '',
          breakMin   : '',
        });
        data.nextSegmentType = 'destination';
        data.lastPickupPlace = place;
        data.lastPickupTime  = timeStr;

        const nextBreakTime = formatTime(data.lastBreakMinutes + 3 * 60);
        save(stateKey, dataKey, state, data);
        send(
          `🚗 迎車地：${place}（${timeStr}）✅\n\n` +
          `次の休憩目安：${nextBreakTime}\n\n` +
          `お客様を降ろしたら目的地と時刻を送ってください\n例：1400 ヒルトン東京`
        );

      } else {
        // 【ポートフォリオ補足】実務運用時はメッセージ解析等から抽出を想定。デモ用に現在はランダム生成
        const demoPersons = String(randomInt(1, 5));

        data.segments.push({
          boardTime  : data.lastPickupTime,
          from       : data.lastPickupPlace,
          to         : place,
          alightTime : timeStr,
          status     : '実車',
          persons    : demoPersons,
          breakMin   : '',
        });
        data.nextSegmentType = 'pickup';

        const nextBreakTime = formatTime(data.lastBreakMinutes + 3 * 60);
        save(stateKey, dataKey, state, data);
        send(
          `🏨 目的地：${place}（${timeStr}）✅\n\n` +
          `次の休憩目安：${nextBreakTime}\n\n` +
          `次の迎車地に着いたら送ってください\n例：1500 成田空港T2\n\n` +
          `帰庫する場合：帰庫 1845 92823`
        );
      }
      break;
    }

    // ── 休憩中 ──
    case 'on_break': {
      if (text.includes('休憩終了') || text.includes('終了') || text.includes('再開')) {
        const breakEndTime = formatTime(new Date().getHours() * 60 + new Date().getMinutes());
        
        data.segments.push({
          boardTime  : data.breakStartTime,
          from       : '休憩',
          to         : '休憩',
          alightTime : breakEndTime,
          status     : '休憩',
          persons    : '',
          breakMin   : '00:30',
        });
        data.lastBreakMinutes = data.breakStartMinutes + 30;
        state = 'driving';
        
        const nextBreakTime = formatTime(data.lastBreakMinutes + 3 * 60);
        save(stateKey, dataKey, state, data);
        send(
          `✅ 休憩終了（${breakEndTime}）を記録しました。\n\n` +
          `次の休憩目安：${nextBreakTime}\n\n` +
          `迎車地に着いたら時刻と場所名を送ってください。\n` +
          `帰庫する場合：帰庫 時刻4桁 オドメーター\n例：帰庫 1845 92823`
        );
      } else {
        send('🛑 休憩中です。\n休憩が終わったら「休憩終了」と送ってください。');
      }
      break;
    }

    default:
      send('「出庫」と送ると日報入力が始まります 🚖');
      state = 'idle';
      save(stateKey, dataKey, state, data);
  }
}

// ============================================================
//  スプレッドシートを取得または新規作成
// ============================================================
function getOrCreateSpreadsheet(userId, dateStr) {
  const userKey  = 'user_' + userId;
  const userInfo = JSON.parse(prop.getProperty(userKey) || '{}');
  const dateParts = parseDate(dateStr);

  const fileName = `乗務日報_${userInfo.name}_${dateParts.year}年${dateParts.month}月`;
  const ssKey    = `ss_${userId}_${dateParts.year}_${dateParts.month}`;
  const cachedId = prop.getProperty(ssKey);

  if (cachedId) {
    try {
      return SpreadsheetApp.openById(cachedId);
    } catch(e) {}
  }

  let folder;
  const folders = DriveApp.getFoldersByName(CONFIG.FOLDER_NAME);
  folder = folders.hasNext() ? folders.next() : DriveApp.createFolder(CONFIG.FOLDER_NAME);

  let driverFolder;
  const driverFolders = folder.getFoldersByName(userInfo.name);
  driverFolder = driverFolders.hasNext() ? driverFolders.next() : folder.createFolder(userInfo.name);

  const templateFile = DriveApp.getFileById(CONFIG.TEMPLATE_ID);
  const newFile      = templateFile.makeCopy(fileName, driverFolder);
  const newSS        = SpreadsheetApp.open(newFile);

  if (CONFIG.ADMIN_EMAIL) {
    newFile.addEditor(CONFIG.ADMIN_EMAIL);
  }

  prop.setProperty(ssKey, newSS.getId());

  newSS.getSheets().forEach(sheet => {
    sheet.getProtections(SpreadsheetApp.ProtectionType.SHEET).forEach(p => { if (p.canEdit()) p.remove(); });
    sheet.getProtections(SpreadsheetApp.ProtectionType.RANGE).forEach(p => { if (p.canEdit()) p.remove(); });
  });

  setupMonthlySheets(newSS, dateParts.year, dateParts.month);

  return newSS;
}

// ============================================================
//  月次シートのセットアップ（1〜31日）
// ============================================================
function setupMonthlySheets(ss, year, month) {
  const daysInMonth = new Date(year, month, 0).getDate();
  const sheets      = ss.getSheets();
  const existingNames = sheets.map(s => s.getName());

  let templateSheet = null;
  sheets.forEach(s => {
    if (s.getName() === '1' || (!['合計'].includes(s.getName()) && templateSheet === null)) {
      templateSheet = s;
    }
  });

  for (let day = 1; day <= daysInMonth; day++) {
    const sheetName = String(day);
    if (!existingNames.includes(sheetName)) {
      const newSheet = templateSheet.copyTo(ss);
      newSheet.setName(sheetName);
    }
  }

  ss.getSheets().forEach(s => {
    const name = s.getName();
    if (name !== '合計' && isNaN(parseInt(name))) {
      ss.deleteSheet(s);
    }
  });

  const summary = ss.getSheetByName('合計');
  if (summary) ss.setActiveSheet(summary);
}

// ============================================================
//  スプレッドシート書き込み
// ============================================================
function writeToSheet(ss, data, userInfo) {
  const sheetName = formatSheetName(data.date);
  const sheet     = ss.getSheetByName(sheetName);
  if (!sheet) {
    Logger.log(`シート "${sheetName}" が見つかりません`);
    return;
  }

  const dateParts = parseDate(data.date);

  // マッピング定義からセルの入力規則をクリア
  Object.values(CELL_MAP).forEach(cellAddr => {
    sheet.getRange(cellAddr).clearDataValidations();
  });

  // ヘッダー書き込み（共通定義マッピングを使用）
  sheet.getRange(CELL_MAP.COMPANY).setValue(userInfo.company     || '');
  sheet.getRange(CELL_MAP.DATE_YM).setValue(`${dateParts.year}年${dateParts.month}月`);
  sheet.getRange(CELL_MAP.DATE_D).setValue(`${dateParts.day}日`);
  sheet.getRange(CELL_MAP.DRIVER_NAME).setValue(userInfo.name        || '');
  sheet.getRange(CELL_MAP.VEHICLE_PREFIX).setValue(userInfo.vehiclePrefix || '');
  sheet.getRange(CELL_MAP.VEHICLE_NUMBER).setValue(userInfo.vehicleNumber || '');
  sheet.getRange(CELL_MAP.AFFILIATION).setValue(userInfo.affiliation || '');
  sheet.getRange(CELL_MAP.DEPARTURE_TIME).setValue(data.departureTime);
  sheet.getRange(CELL_MAP.RETURN_TIME).setValue(data.returnTime);
  sheet.getRange(CELL_MAP.TOTAL_TIME).setValue(data.totalTime);

  // 区間データ（8行目から最大19行目まで）
  const START_ROW = 8;
  const MAX_ROWS  = 12; 
  data.segments.slice(0, MAX_ROWS).forEach((seg, i) => {
    const row = START_ROW + i;
    sheet.getRange(row, 1, 1, 8).clearDataValidations();
    sheet.getRange(row, 1).setValue(seg.boardTime);
    sheet.getRange(row, 2).setValue(seg.from);
    sheet.getRange(row, 3).setValue(seg.to);
    sheet.getRange(row, 4).setValue(seg.alightTime);
    sheet.getRange(row, 5).setValue(seg.status);
    sheet.getRange(row, 6).setValue(seg.persons);
    sheet.getRange(row, 7).setValue(seg.breakMin);
  });

  // 走行距離・OD書き込み
  sheet.getRange(CELL_MAP.OD_DEPARTURE).setValue(data.departureOd);
  sheet.getRange(CELL_MAP.OD_RETURN).setValue(data.returnOd);
  sheet.getRange(CELL_MAP.OD_TOTAL_KM).setValue(data.totalKm);

  updateSummarySheet(ss, dateParts.day, data);
}

// ============================================================
//  集計シート更新
// ============================================================
function updateSummarySheet(ss, day, data) {
  const summary = ss.getSheetByName('合計');
  if (!summary) return;

  const totalPersons = data.segments
    .filter(s => s.status === '実車' && s.persons)
    .reduce((sum, s) => sum + parseInt(s.persons || 0), 0);

  const row = day + 3;
  summary.getRange(row, 3).setValue(totalPersons);  // C列：乗車人数
  summary.getRange(row, 4).setValue(data.totalKm);  // D列：走行距離
}

// ============================================================
//  ユーティリティ
// ============================================================
function parseTime(str) {
  const [h, m] = str.split(':').map(Number);
  return h * 60 + m;
}
function formatTime(totalMin) {
  const h = Math.floor(totalMin / 60) % 24;
  const m = totalMin % 60;
  return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}`;
}
function formatTotalTime(min) {
  return `${Math.floor(min/60)}時間${String(min%60).padStart(2,'0')}分`;
}
function normalizeTime(str) {
  let s = str.trim()
    .replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
    .replace(/：/g, ':');
  if (/^\d{4}$/.test(s)) s = s.slice(0,2) + ':' + s.slice(2);
  if (!/^\d{1,2}:\d{2}$/.test(s)) return null;
  return s;
}
function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}
function parseDate(str) {
  const parts = str.split('/');
  return { year: parseInt(parts[0]), month: parseInt(parts[1]), day: parseInt(parts[2]) };
}
function formatSheetName(dateStr) {
  return String(parseDate(dateStr).day);
}
function save(stateKey, dataKey, state, data) {
  prop.setProperty(stateKey, state);
  prop.setProperty(dataKey, JSON.stringify(data));
}

// ===== LINE Push送信 =====
function push(userId, message) {
  if (!CONFIG.LINE_ACCESS_TOKEN) return;
  UrlFetchApp.fetch('https://api.line.me/v2/bot/message/push', {
    method      : 'post',
    contentType : 'application/json',
    headers     : { Authorization: `Bearer ${CONFIG.LINE_ACCESS_TOKEN}` },
    payload     : JSON.stringify({
      to       : userId,
      messages : [{ type: 'text', text: message }],
    }),
    muteHttpExceptions: true,
  });
}

// ===== 毎月1日に翌月スプレッドシートを自動生成 =====
function createNextMonthSheets() {
  const all   = prop.getProperties();
  const users = Object.keys(all).filter(k => k.startsWith('user_'));
  const now   = new Date();
  const nextMonth  = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const dateStr    = `${nextMonth.getFullYear()}/${nextMonth.getMonth()+1}/1`;

  users.forEach(key => {
    const userId   = key.replace('user_', '');
    const userInfo = JSON.parse(all[key]);
    try {
      getOrCreateSpreadsheet(userId, dateStr);
      Logger.log(`${userInfo.name} の翌月シート作成完了`);
    } catch(e) {
      Logger.log(`${userInfo.name} のシート作成エラー: ` + e);
    }
  });
}

// ===== ユーザー一覧確認（デバッグ用） =====
function checkUsers() {
  const all  = prop.getProperties();
  Object.keys(all).filter(k => k.startsWith('user_')).forEach(key => {
    Logger.log(key + ': ' + all[key]);
  });
}