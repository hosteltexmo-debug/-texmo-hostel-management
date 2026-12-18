import htmlApp from './app.html';

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
  });


async function makeQrToken(secret, attDate, shift, cabNo, slot) {
  const raw = `${secret}|${attDate}|${shift}|${cabNo}|${slot}`;
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
  return Array.from(new Uint8Array(buf)).slice(0, 6).map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}

async function hashPassword(pw) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pw));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

async function signSessionToken(secret, userId, role) {
  const exp = Date.now() + 7 * 24 * 3600 * 1000;
  const payload = btoa(JSON.stringify({ id: userId, role, exp })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sigBuf = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  const sig = Array.from(new Uint8Array(sigBuf)).map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${payload}.${sig}`;
}

async function verifySessionToken(request, secret) {
  const auth = request.headers.get('Authorization') || '';
  if (!auth.startsWith('Bearer ')) return null;
  const raw = auth.slice(7).trim();
  const parts = raw.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sigBuf = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  const expected = Array.from(new Uint8Array(sigBuf)).map((b) => b.toString(16).padStart(2, '0')).join('');
  if (sig !== expected) return null;
  try {
    const padded = payload.replace(/-/g, '+').replace(/_/g, '/');
    const data = JSON.parse(atob(padded));
    if (!data.id || !data.role || !data.exp || data.exp < Date.now()) return null;
    return data;
  } catch (e) {
    return null;
  }
}

function getDefaultRooms() {
  const list = [];
  for (let i = 1; i <= 8; i++) {
    list.push({ id: `VADA_Room ${i}`, hostel: 'Vada Madurai', block: 'Main', room_name: `Room ${i}`, base_capacity: i <= 6 ? 2 : 3 });
  }
  for (let i = 1; i <= 4; i++) list.push({ id: `NEWLAND_A${i}`, hostel: 'New Land Hostel', block: 'A Block', room_name: `A${i}`, base_capacity: 9 });
  for (let i = 1; i <= 8; i++) list.push({ id: `NEWLAND_B${i}`, hostel: 'New Land Hostel', block: 'B Block', room_name: `B${i}`, base_capacity: 9 });
  for (let i = 1; i <= 5; i++) list.push({ id: `NEWLAND_C${i}`, hostel: 'New Land Hostel', block: 'C Block (Hall)', room_name: `C${i}`, base_capacity: 25 });
  for (let i = 1; i <= 4; i++) list.push({ id: `NEWLAND_D${i}`, hostel: 'New Land Hostel', block: 'D Block (Hall)', room_name: `D${i}`, base_capacity: 25 });
  ['G1', 'G2', 'G3'].forEach((r) => list.push({ id: `AISH_${r}`, hostel: 'Aishwarya Apartment (PDN2)', block: 'Ground Floor', room_name: r, base_capacity: 10 }));
  ['F1', 'F2', 'F3'].forEach((r) => list.push({ id: `AISH_${r}`, hostel: 'Aishwarya Apartment (PDN2)', block: 'First Floor', room_name: r, base_capacity: 10 }));
  ['S1', 'S2', 'S3'].forEach((r) => list.push({ id: `AISH_${r}`, hostel: 'Aishwarya Apartment (PDN2)', block: 'Second Floor', room_name: r, base_capacity: 10 }));
  return list;
}

let schemaReady = false;
async function ensureSchema(db) {
  if (schemaReady || !db) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS hostels (name TEXT PRIMARY KEY, created_at TEXT DEFAULT CURRENT_TIMESTAMP)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS rooms (id TEXT PRIMARY KEY, hostel TEXT NOT NULL, block TEXT NOT NULL, room_name TEXT NOT NULL, base_capacity INTEGER NOT NULL, extra_beds INTEGER NOT NULL DEFAULT 0)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL, password_hash TEXT NOT NULL, hostel TEXT, dept TEXT NOT NULL, shift TEXT NOT NULL, room TEXT, status TEXT NOT NULL DEFAULT 'IN', phone TEXT DEFAULT '-', last_update TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS leaves (id TEXT PRIMARY KEY, hostel TEXT NOT NULL DEFAULT 'Vada Madurai', emp_id TEXT NOT NULL, emp_name TEXT NOT NULL, dept TEXT NOT NULL, leave_type TEXT NOT NULL, from_date TEXT NOT NULL, to_date TEXT NOT NULL, reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'Pending', remark TEXT DEFAULT '', created_at TEXT DEFAULT CURRENT_TIMESTAMP)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS attendance (id TEXT PRIMARY KEY, att_date TEXT NOT NULL, hostel TEXT NOT NULL, emp_id TEXT NOT NULL, emp_name TEXT NOT NULL, dept TEXT NOT NULL, shift TEXT NOT NULL, att_status TEXT NOT NULL, marked_by TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS messages (id TEXT PRIMARY KEY, hostel TEXT NOT NULL DEFAULT 'All Hostels', sender_id TEXT NOT NULL, sender_name TEXT NOT NULL, sender_role TEXT NOT NULL, category TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS gate_passes (id TEXT PRIMARY KEY, hostel TEXT NOT NULL, emp_id TEXT NOT NULL, emp_name TEXT NOT NULL, emp_role TEXT NOT NULL, dept TEXT NOT NULL, req_type TEXT NOT NULL, leave_date TEXT NOT NULL, return_date TEXT DEFAULT '', reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'Pending', remark TEXT DEFAULT '', created_at TEXT DEFAULT CURRENT_TIMESTAMP)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS resident_history (id TEXT PRIMARY KEY, emp_id TEXT NOT NULL, name TEXT NOT NULL, phone TEXT NOT NULL, role TEXT NOT NULL, hostel TEXT NOT NULL, dept TEXT NOT NULL, exit_type TEXT NOT NULL, reason TEXT NOT NULL, is_red_flag INTEGER NOT NULL DEFAULT 0, exit_date TEXT NOT NULL, attempt_count INTEGER NOT NULL DEFAULT 0, last_attempt TEXT DEFAULT '', created_at TEXT DEFAULT CURRENT_TIMESTAMP)`),
  ]);

  for (const sql of [
    "ALTER TABLE users ADD COLUMN hostel TEXT DEFAULT 'Vada Madurai'",
    "ALTER TABLE leaves ADD COLUMN hostel TEXT DEFAULT 'Vada Madurai'",
    "ALTER TABLE messages ADD COLUMN hostel TEXT DEFAULT 'All Hostels'",
    "ALTER TABLE attendance ADD COLUMN cab_no TEXT DEFAULT 'Cab 1'",
    "ALTER TABLE users ADD COLUMN last_shift_week TEXT DEFAULT ''",
    "ALTER TABLE users ADD COLUMN week_off TEXT DEFAULT 'Sunday'",
    "ALTER TABLE leaves ADD COLUMN approved_at TEXT DEFAULT ''",
  ]) {
    try { await db.prepare(sql).run(); } catch (e) {}
  }

  const { results: hCnt } = await db.prepare('SELECT COUNT(*) as cnt FROM hostels').all();
  if ((hCnt[0]?.cnt || 0) === 0) {
    await db.batch([
      'Vada Madurai', 'New Land Hostel', 'Aishwarya Apartment (PDN2)', 'AndiThottam'
    ].map((name) => db.prepare('INSERT OR IGNORE INTO hostels (name) VALUES (?)').bind(name)));
  }

  const { results: rCnt } = await db.prepare('SELECT COUNT(*) as cnt FROM rooms').all();
  if ((rCnt[0]?.cnt || 0) === 0) {
    await db.batch(
      getDefaultRooms().map((r) =>
        db.prepare('INSERT OR IGNORE INTO rooms (id, hostel, block, room_name, base_capacity, extra_beds) VALUES (?, ?, ?, ?, ?, 0)')
          .bind(r.id, r.hostel, r.block, r.room_name, r.base_capacity)
      )
    );
  }
  schemaReady = true;
}


function todayIST() { return new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10); }
function isShiftEndedIST(attDate, shift) {
  if (!attDate || !shift) return false;
  const istNow = new Date(Date.now() + 5.5 * 3600 * 1000);
  const todayIST = istNow.toISOString().slice(0, 10);
  const yestIST = new Date(istNow.getTime() - 86400000).toISOString().slice(0, 10);
  const mins = istNow.getUTCHours() * 60 + istNow.getUTCMinutes();
  if (attDate < yestIST) return true;
  if (attDate === yestIST) {
    if (shift === '4.00 to 12.30') return mins >= 30;
    return true;
  }
  if (attDate === todayIST) {
    if (shift === '7.30 to 4.00') return mins >= 16 * 60;
    if (shift === '12.30 to 7.30') return mins >= 7 * 60 + 30;
    return false;
  }
  return false;
}

async function autoReturnShiftWorkers(db) {
  const { results: outUsers } = await db.prepare(
    "SELECT id FROM users WHERE status = 'OUT' AND last_update LIKE 'Cab Scanned%'"
  ).all();
  if (!outUsers.length) return;
  const stmts = [];
  for (const u of outUsers) {
    const { results: att } = await db.prepare(
      "SELECT att_date, shift FROM attendance WHERE emp_id = ? AND att_status = 'Present' AND marked_by = 'Cab QR Scan' ORDER BY att_date DESC, created_at DESC LIMIT 1"
    ).bind(u.id).all();
    if (att.length && isShiftEndedIST(att[0].att_date, att[0].shift)) {
      stmts.push(
        db.prepare("UPDATE users SET status = 'IN', last_update = 'Auto IN (Shift End)' WHERE id = ? AND status = 'OUT'").bind(u.id)
      );
    }
  }
  if (stmts.length) await db.batch(stmts);
}


async function autoMarkSilentLeave(db) {
  const istNow = new Date(Date.now() + 5.5 * 3600 * 1000);
  const todayDayName = DAY_NAMES[istNow.getUTCDay()];
  const today = istNow.toISOString().slice(0, 10);
  const mins = istNow.getUTCHours() * 60 + istNow.getUTCMinutes();
  const startedShifts = [];
  if (mins >= 8 * 60) startedShifts.push('7.30 to 4.00');       // 8:00 AM IST (30m grace)
  if (mins >= 16 * 60 + 30) startedShifts.push('4.00 to 12.30'); // 4:30 PM IST (30m grace)
  if (mins >= 1 * 60) startedShifts.push('12.30 to 7.30');     // 1:00 AM IST (30m grace)
  if (!startedShifts.length) return;

  const [usersRes, attRes, leavesRes] = await Promise.all([
    db.prepare("SELECT id, name, hostel, dept, shift, week_off FROM users WHERE role IN ('employee', 'intern') AND status != 'VACATED'").all(),
    db.prepare("SELECT emp_id FROM attendance WHERE att_date = ?").bind(today).all(),
    db.prepare("SELECT emp_id FROM leaves WHERE status = 'Approved' AND from_date <= ? AND to_date >= ?").bind(today, today).all(),
  ]);
  const hasAtt = new Set(attRes.results.map((a) => a.emp_id));
  const hasLeave = new Set(leavesRes.results.map((l) => l.emp_id));
  const stmts = [];
  for (const u of usersRes.results) {
    const empOff = (u.week_off || 'Sunday').trim();
    if (empOff !== 'None' && empOff.toLowerCase() === todayDayName.toLowerCase()) continue;
    if (!hasAtt.has(u.id) && !hasLeave.has(u.id) && startedShifts.includes(u.shift)) {
      stmts.push(
        db.prepare(
          "INSERT OR IGNORE INTO attendance (id, att_date, hostel, emp_id, emp_name, dept, shift, cab_no, att_status, marked_by) VALUES (?, ?, ?, ?, ?, ?, ?, '-', 'Silent Leave', 'Auto (Shift Start)')"
        ).bind(`${today}__${u.id}`, today, u.hostel || 'Vada Madurai', u.id, u.name, u.dept, u.shift)
      );
    }
  }
  if (stmts.length) await db.batch(stmts);
}


const SHIFT_CYCLE = ['7.30 to 4.00', '4.00 to 12.30', '12.30 to 7.30'];
function currentMondayIST() {
  const ist = new Date(Date.now() + 5.5 * 3600 * 1000);
  const day = ist.getUTCDay();
  const diff = day === 0 ? -6 : 1 - day;
  return new Date(ist.getTime() + diff * 86400000).toISOString().slice(0, 10);
}

async function autoRotateWeeklyShifts(db) {
  const mon = currentMondayIST();
  const { results } = await db.prepare(
    "SELECT id, shift, last_shift_week FROM users WHERE role IN ('employee', 'intern') AND status != 'VACATED'"
  ).all();
  const stmts = [];
  for (const u of results) {
    if (!u.last_shift_week) {
      stmts.push(db.prepare("UPDATE users SET last_shift_week = ? WHERE id = ?").bind(mon, u.id));
    } else if (u.last_shift_week !== mon) {
      const idx = SHIFT_CYCLE.indexOf(u.shift);
      const nextShift = SHIFT_CYCLE[(idx >= 0 ? idx + 1 : 0) % SHIFT_CYCLE.length];
      stmts.push(
        db.prepare("UPDATE users SET shift = ?, last_shift_week = ?, last_update = 'Auto Shift Rotate' WHERE id = ?")
          .bind(nextShift, mon, u.id)
      );
    }
  }
  if (stmts.length) await db.batch(stmts);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    const authSecret = env.HR_MASTER_KEY || 'TEXMO2026';
    const session = await verifySessionToken(request, authSecret);

    if (request.method === 'OPTIONS') {
      return new Response(null, {
        headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization' },
      });
    }

    if (path === '/' && request.method === 'GET') {
      return new Response(htmlApp, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    }

    if (!env.DB) return json({ error: 'Database (DB) is not bound in Cloudflare.' }, 500);
    await ensureSchema(env.DB);


    if (path === '/api/qr-token' && request.method === 'GET') {
      if (!session || session.role !== 'hr') return json({ error: 'HR Management sign-in required.' }, 401);
      const attDate = url.searchParams.get('date') || todayIST();
      const shift = url.searchParams.get('shift') || '7.30 to 4.00';
      const cabNo = (url.searchParams.get('cab') || 'Cab 1').trim();
      const slot = Math.floor(Date.now() / 30000);
      const secret = env.HR_MASTER_KEY || 'TEXMO2026';
      const token = await makeQrToken(secret, attDate, shift, cabNo, slot);
      const secondsLeft = 30 - (Math.floor(Date.now() / 1000) % 30);
      return json({ payload: `TEXMO-CAB|${attDate}|${shift}|${cabNo}|${token}`, secondsLeft });
    }

    if (path === '/api/rooms-availability' && request.method === 'GET') {
      const [hostelsRes, roomsRes, occRes] = await Promise.all([
        env.DB.prepare('SELECT name FROM hostels ORDER BY created_at ASC').all(),
        env.DB.prepare('SELECT * FROM rooms ORDER BY hostel, block, room_name').all(),
        env.DB.prepare("SELECT hostel, room, COUNT(*) as cnt FROM users WHERE role IN ('employee', 'intern') AND status != 'VACATED' GROUP BY hostel, room").all(),
      ]);
      const occMap = {};
      occRes.results.forEach((o) => { occMap[`${o.hostel}__${o.room}`] = o.cnt; });
      const rooms = roomsRes.results.map((r) => ({
        ...r,
        occupied: occMap[`${r.hostel}__${r.room_name}`] || 0,
        total_capacity: r.base_capacity + (r.extra_beds || 0),
      }));
      return json({ hostels: hostelsRes.results.map((h) => h.name), rooms });
    }

    if (path === '/api/hostels' && request.method === 'POST') {
      if (!session || session.role !== 'hr') return json({ error: 'HR Management sign-in required.' }, 401);
      const { name } = await request.json();
      if (!name || !name.trim()) return json({ error: 'Hostel name is required.' }, 400);
      await env.DB.prepare('INSERT OR IGNORE INTO hostels (name) VALUES (?)').bind(name.trim()).run();
      return json({ ok: true, name: name.trim() }, 201);
    }

    if (path === '/api/register' && request.method === 'POST') {
      const body = await request.json();
      const { id, name, role, password, hostel, dept, shift, room, phone, masterKey, weekOff } = body;
      if (!id || !name || !password || !role) return json({ error: 'Please fill all required fields.' }, 400);
      if (!['hr', 'employee', 'intern'].includes(role)) return json({ error: 'Invalid role selected.' }, 400);

      if (role === 'hr') {
        const expected = env.HR_MASTER_KEY;
        if (!expected) return json({ error: 'HR_MASTER_KEY is not set in Cloudflare.' }, 500);
        if (masterKey !== expected) return json({ error: 'Invalid HR Master Key. Access denied.' }, 403);
      } else {
        if (!hostel || !room) return json({ error: 'Please select Hostel and Room.' }, 400);
        const { results: rRows } = await env.DB.prepare('SELECT * FROM rooms WHERE hostel=? AND room_name=?').bind(hostel, room).all();
        if (!rRows.length) return json({ error: 'Selected room does not exist.' }, 400);
        const totalCap = rRows[0].base_capacity + (rRows[0].extra_beds || 0);
        const { results: roomOcc } = await env.DB.prepare("SELECT COUNT(*) as cnt FROM users WHERE role IN ('employee', 'intern') AND hostel=? AND room=? AND status != 'VACATED'").bind(hostel, room).all();
        if ((roomOcc[0]?.cnt || 0) >= totalCap) return json({ error: `${room} in ${hostel} is FULL (${totalCap}/${totalCap}).` }, 400);
      }

      const cleanPhone = (phone || '-').replace(/\s+/g, '').trim();
      if (role !== 'hr') {
        const { results: flags } = await env.DB.prepare(
          "SELECT * FROM resident_history WHERE is_red_flag = 1 AND ((phone = ? AND phone != '-') OR UPPER(emp_id) = UPPER(?)) ORDER BY created_at DESC LIMIT 1"
        ).bind(cleanPhone, id.trim()).all();
        if (flags.length) {
          const hit = flags[0];
          const attemptTime = `${todayIST()} ${new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })}`;
          await env.DB.prepare('UPDATE resident_history SET attempt_count = attempt_count + 1, last_attempt = ? WHERE id = ?')
            .bind(attemptTime, hit.id).run();
          return json({ error: `BLOCKED (Red Flag): Previous ${hit.exit_type} record on ${hit.exit_date} — "${hit.reason}". HR has been alerted.` }, 403);
        }
      }
      const pwHash = await hashPassword(password);
      const now = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
      const cleanId = id.trim().toUpperCase();
      try {
        await env.DB.prepare(
          'INSERT INTO users (id, name, role, password_hash, hostel, dept, shift, room, status, phone, last_update, last_shift_week, week_off) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        ).bind(cleanId, name.trim(), role, pwHash, role === 'hr' ? 'All Hostels' : hostel, role === 'hr' ? 'HR & Admin' : dept || 'PDN', role === 'hr' ? '7.30 to 4.00' : shift || '7.30 to 4.00', role === 'hr' ? null : room, 'IN', (phone || '-').trim(), now, currentMondayIST(), role === 'hr' ? 'Sunday' : ((weekOff || 'Sunday').trim())).run();
        return json({ user: { id: cleanId, name: name.trim(), role, hostel: role === 'hr' ? 'All Hostels' : hostel, dept: role === 'hr' ? 'HR & Admin' : dept, shift: role === 'hr' ? '7.30 to 4.00' : shift, room: role === 'hr' ? null : room, status: 'IN', phone: (phone || '-').trim(), last_update: now } }, 201);
      } catch (e) {
        return json({ error: 'This ID is already registered.' }, 409);
      }
    }

    if (path === '/api/login' && request.method === 'POST') {
      const { id, password, role } = await request.json();
      const pwHash = await hashPassword(password || '');
      const { results } = await env.DB.prepare('SELECT id, name, role, hostel, dept, shift, room, status, phone, last_update, week_off FROM users WHERE UPPER(id)=UPPER(?) AND role=? AND password_hash=?').bind((id || '').trim(), role || 'employee', pwHash).all();
      if (!results.length) return json({ error: 'Invalid ID or password for this portal.' }, 401);
      const u = results[0];
      const token = await signSessionToken(authSecret, u.id, u.role);
      return json({ user: u, token });
    }

    if (path === '/api/state' && request.method === 'GET') {
      if (!session) return json({ error: 'Please sign in again.' }, 401);
      await autoRotateWeeklyShifts(env.DB);
      await autoReturnShiftWorkers(env.DB);
      await autoMarkSilentLeave(env.DB);
      const [hostels, rooms, users, leaves, attendance, messages, gatePasses, residentHistory] = await Promise.all([
        env.DB.prepare('SELECT name FROM hostels ORDER BY created_at ASC').all(),
        env.DB.prepare('SELECT * FROM rooms ORDER BY hostel, block, room_name').all(),
        env.DB.prepare("SELECT id, name, role, hostel, dept, shift, room, status, phone, last_update, COALESCE(week_off, 'Sunday') as week_off FROM users ORDER BY created_at DESC").all(),
        env.DB.prepare('SELECT * FROM leaves ORDER BY created_at DESC LIMIT 200').all(),
        env.DB.prepare('SELECT * FROM attendance ORDER BY att_date DESC, created_at DESC LIMIT 500').all(),
        env.DB.prepare('SELECT * FROM messages ORDER BY created_at DESC LIMIT 200').all(),
        env.DB.prepare('SELECT * FROM gate_passes ORDER BY created_at DESC LIMIT 200').all(),
        env.DB.prepare('SELECT * FROM resident_history ORDER BY created_at DESC LIMIT 300').all(),
      ]);
      return json({ hostels: hostels.results.map((h) => h.name), rooms: rooms.results, users: users.results, leaves: leaves.results, attendance: attendance.results, messages: messages.results, gatePasses: gatePasses.results, residentHistory: residentHistory.results });
    }

    if (path === '/api/attendance' && request.method === 'POST') {
      if (!session) return json({ error: 'Please sign in again.' }, 401);
      const { attDate, hostel, empId, empName, dept, shift, cabNo, attStatus, markedBy, qrToken } = await request.json();
      if (!attDate || !empId || !attStatus) return json({ error: 'Missing attendance fields.' }, 400);
      const { results: activeChk } = await env.DB.prepare('SELECT id FROM users WHERE id=?').bind(empId).all();
      if (!activeChk.length) return json({ error: 'Account removed by HR Management.' }, 401);
      const cleanCab = (cabNo || 'Cab 1').trim();
      if (markedBy === 'Cab QR Scan') {
        const slot = Math.floor(Date.now() / 30000);
        const secret = env.HR_MASTER_KEY || 'TEXMO2026';
        const validCurr = await makeQrToken(secret, attDate, shift, cleanCab, slot);
        const validPrev = await makeQrToken(secret, attDate, shift, cleanCab, slot - 1);
        if (!qrToken || (qrToken !== validCurr && qrToken !== validPrev)) {
          return json({ error: 'QR Code Expired! Scan the live QR at the cab.' }, 403);
        }
      }
      const id = `${attDate}__${empId}`;
      const now = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
      await env.DB.prepare(
        'INSERT OR REPLACE INTO attendance (id, att_date, hostel, emp_id, emp_name, dept, shift, cab_no, att_status, marked_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).bind(id, attDate, hostel, empId, empName, dept, shift, cleanCab, attStatus, markedBy || empName).run();
      if (attStatus === 'Present') {
        const tag = markedBy === 'Cab QR Scan' ? `Cab Scanned (${now})` : now;
        await env.DB.prepare("UPDATE users SET status='OUT', shift=?, last_update=? WHERE id=?").bind(shift, tag, empId).run();
      }
      return json({ ok: true, time: now }, 201);
    }

    if (path === '/api/attendance/bulk-silent' && request.method === 'POST') {
      if (!session || session.role !== 'hr') return json({ error: 'HR Management sign-in required.' }, 401);
      const { attDate, records, markedBy } = await request.json();
      if (!Array.isArray(records) || !records.length) return json({ ok: true });
      const stmts = records.map((r) =>
        env.DB.prepare('INSERT OR REPLACE INTO attendance (id, att_date, hostel, emp_id, emp_name, dept, shift, att_status, marked_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .bind(`${attDate}__${r.empId}`, attDate, r.hostel, r.empId, r.empName, r.dept, r.shift, 'Silent Leave', markedBy)
      );
      await env.DB.batch(stmts);
      return json({ ok: true });
    }

    if (path === '/api/rooms' && request.method === 'POST') {
      if (!session || session.role !== 'hr') return json({ error: 'HR Management sign-in required.' }, 401);
      const { hostel, block, roomName, baseCapacity } = await request.json();
      if (!hostel || !block || !roomName || !baseCapacity) return json({ error: 'All room fields are required.' }, 400);
      const id = `${hostel.slice(0, 4).toUpperCase()}_${roomName.trim()}_${Date.now().toString().slice(-4)}`;
      await env.DB.prepare('INSERT INTO rooms (id, hostel, block, room_name, base_capacity, extra_beds) VALUES (?, ?, ?, ?, ?, 0)')
        .bind(id, hostel, block.trim(), roomName.trim(), Number(baseCapacity)).run();
      return json({ ok: true }, 201);
    }

    if (path === '/api/rooms' && request.method === 'DELETE') {
      if (!session || session.role !== 'hr') return json({ error: 'HR Management sign-in required.' }, 401);
      const { id } = await request.json();
      const { results: rRows } = await env.DB.prepare('SELECT * FROM rooms WHERE id=?').bind(id).all();
      if (!rRows.length) return json({ error: 'Room not found.' }, 404);
      const rm = rRows[0];
      const { results: occ } = await env.DB.prepare(
        "SELECT COUNT(*) as cnt FROM users WHERE role IN ('employee', 'intern') AND hostel=? AND room=? AND status != 'VACATED'"
      ).bind(rm.hostel, rm.room_name).all();
      if ((occ[0]?.cnt || 0) > 0) return json({ error: `Cannot delete ${rm.room_name}: ${occ[0].cnt} active resident(s) still assigned.` }, 400);
      await env.DB.prepare('DELETE FROM rooms WHERE id=?').bind(id).run();
      return json({ ok: true });
    }

    if (path === '/api/users/exit' && request.method === 'POST') {
      if (!session || session.role !== 'hr') return json({ error: 'HR Management sign-in required.' }, 401);
      const { id, exitType, reason } = await request.json();
      if (!id || !exitType || !reason) return json({ error: 'Exit type and reason are required.' }, 400);
      const { results } = await env.DB.prepare('SELECT * FROM users WHERE id=?').bind(id).all();
      if (!results.length) return json({ error: 'Resident not found.' }, 404);
      const u = results[0];
      if (u.status === 'VACATED') return json({ error: 'This resident is already exited/vacated. Double entry blocked.' }, 409);
      const hid = 'HIS-' + Date.now().toString().slice(-6);
      const isRed = exitType === 'Malpractice' ? 1 : 0;
      const now = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
      await env.DB.batch([
        env.DB.prepare('INSERT INTO resident_history (id, emp_id, name, phone, role, hostel, dept, exit_type, reason, is_red_flag, exit_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .bind(hid, u.id, u.name, (u.phone || '-').replace(/\s+/g, '').trim(), u.role, u.hostel || 'Vada Madurai', u.dept, exitType, reason.trim(), isRed, todayIST()),
        env.DB.prepare("UPDATE users SET status='VACATED', last_update=? WHERE id=?").bind(`${exitType} (${now})`, id),
      ]);
      return json({ ok: true });
    }

    if (path === '/api/rooms/extra-bed' && request.method === 'PATCH') {
      if (!session || session.role !== 'hr') return json({ error: 'HR Management sign-in required.' }, 401);
      const { roomId, delta } = await request.json();
      await env.DB.prepare('UPDATE rooms SET extra_beds = MAX(0, extra_beds + ?) WHERE id = ?').bind(Number(delta || 1), roomId).run();
      return json({ ok: true });
    }

    if (path === '/api/status' && request.method === 'PATCH') {
      if (!session) return json({ error: 'Please sign in again.' }, 401);
      const { id, status, room, hostel, shift } = await request.json();
      const now = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
      if (room && hostel) {
        await env.DB.prepare('UPDATE users SET hostel=?, room=?, last_update=? WHERE id=?').bind(hostel, room, now, id).run();
      }
      if (shift) {
        await env.DB.prepare('UPDATE users SET shift=?, last_shift_week=?, last_update=? WHERE id=?').bind(shift, currentMondayIST(), now, id).run();
      }
      if (status) {
        await env.DB.prepare('UPDATE users SET status=?, last_update=? WHERE id=?').bind(status, now, id).run();
      }
      return json({ ok: true, last_update: now });
    }

    if (path === '/api/users' && request.method === 'DELETE') {
      if (!session || session.role !== 'hr') return json({ error: 'HR Management sign-in required.' }, 401);
      const { id, exitType, reason } = await request.json();
      const { results } = await env.DB.prepare('SELECT * FROM users WHERE id=?').bind(id).all();
      const stmts = [];
      if (results.length && reason) {
        const u = results[0];
        const hid = 'HIS-' + Date.now().toString().slice(-6);
        const eType = ['Normal Vacate', 'Resigned', 'Malpractice'].includes(exitType) ? exitType : 'Normal Vacate';
        const isRed = eType === 'Malpractice' ? 1 : 0;
        stmts.push(
          env.DB.prepare('INSERT INTO resident_history (id, emp_id, name, phone, role, hostel, dept, exit_type, reason, is_red_flag, exit_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
            .bind(hid, u.id, u.name, (u.phone || '-').replace(/\s+/g, '').trim(), u.role, u.hostel || 'Vada Madurai', u.dept, eType, reason.trim(), isRed, todayIST())
        );
      }
      stmts.push(
        env.DB.prepare('DELETE FROM users WHERE id = ?').bind(id),
        env.DB.prepare('DELETE FROM leaves WHERE emp_id = ?').bind(id),
        env.DB.prepare('DELETE FROM attendance WHERE emp_id = ?').bind(id),
        env.DB.prepare('DELETE FROM gate_passes WHERE emp_id = ?').bind(id),
      );
      await env.DB.batch(stmts);
      return json({ ok: true });
    }

    if (path === '/api/leaves' && request.method === 'POST') {
      if (!session) return json({ error: 'Please sign in again.' }, 401);
      const { hostel, empId, empName, dept, leaveType, fromDate, toDate, reason } = await request.json();
      if (!empId || !reason) return json({ error: 'Reason is required.' }, 400);
      const { results: activeChk } = await env.DB.prepare('SELECT id FROM users WHERE id=?').bind(empId).all();
      if (!activeChk.length) return json({ error: 'Account removed by HR Management.' }, 401);
      const id = 'LV-' + Date.now().toString().slice(-6);
      await env.DB.prepare('INSERT INTO leaves (id, hostel, emp_id, emp_name, dept, leave_type, from_date, to_date, reason) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(id, hostel || 'Vada Madurai', empId, empName, dept, leaveType, fromDate, toDate, reason.trim()).run();
      return json({ ok: true, id }, 201);
    }

    if (path === '/api/leaves' && request.method === 'PATCH') {
      if (!session || session.role !== 'hr') return json({ error: 'HR Management sign-in required.' }, 401);
      const { id, status, remark } = await request.json();
      const approvedAt = status === 'Approved' ? new Date().toISOString() : '';
      await env.DB.prepare('UPDATE leaves SET status=?, remark=?, approved_at=? WHERE id=?').bind(status, remark || '', approvedAt, id).run();
      return json({ ok: true });
    }

    if (path === '/api/messages' && request.method === 'POST') {
      if (!session) return json({ error: 'Please sign in again.' }, 401);
      const { hostel, senderId, senderName, senderRole, category, title, body } = await request.json();
      if (!title || !body) return json({ error: 'Title and message are required.' }, 400);
      const id = 'MSG-' + Date.now().toString().slice(-6);
      await env.DB.prepare('INSERT INTO messages (id, hostel, sender_id, sender_name, sender_role, category, title, body) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(id, hostel || 'All Hostels', senderId, senderName, senderRole, category, title.trim(), body.trim()).run();
      return json({ ok: true, id }, 201);
    }


    if (path === '/api/gate-pass' && request.method === 'POST') {
      if (!session) return json({ error: 'Please sign in again.' }, 401);
      const { hostel, empId, empName, empRole, dept, reqType, leaveDate, returnDate, reason } = await request.json();
      if (!empId || !reqType || !reason) return json({ error: 'Request type and reason are required.' }, 400);
      const { results: activeChk } = await env.DB.prepare('SELECT id FROM users WHERE id=?').bind(empId).all();
      if (!activeChk.length) return json({ error: 'Account removed by HR Management.' }, 401);
      if (!['OUT', 'IN', 'VACATED'].includes(reqType)) return json({ error: 'Invalid request type.' }, 400);
      const id = 'GP-' + Date.now().toString().slice(-6);
      await env.DB.prepare('INSERT INTO gate_passes (id, hostel, emp_id, emp_name, emp_role, dept, req_type, leave_date, return_date, reason) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(id, hostel || 'Vada Madurai', empId, empName, empRole || 'employee', dept || 'PDN', reqType, leaveDate || todayIST(), returnDate || '', reason.trim()).run();
      return json({ ok: true, id }, 201);
    }

    if (path === '/api/gate-pass' && request.method === 'PATCH') {
      if (!session || session.role !== 'hr') return json({ error: 'HR Management sign-in required.' }, 401);
      const { id, status, remark } = await request.json();
      const { results } = await env.DB.prepare('SELECT * FROM gate_passes WHERE id=?').bind(id).all();
      if (!results.length) return json({ error: 'Gate pass not found.' }, 404);
      const gp = results[0];
      const stmts = [
        env.DB.prepare('UPDATE gate_passes SET status=?, remark=? WHERE id=?').bind(status, remark || '', id),
      ];
      if (status === 'Approved') {
        const now = new Date().toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' });
        stmts.push(env.DB.prepare('UPDATE users SET status=?, last_update=? WHERE id=?').bind(gp.req_type, `HR Approved (${now})`, gp.emp_id));
      }
      await env.DB.batch(stmts);
      return json({ ok: true });
    }


    if (path === '/api/users/week-off' && request.method === 'PATCH') {
      if (!session || session.role !== 'hr') return json({ error: 'HR Management sign-in required.' }, 401);
      const { id, dept, hostel, weekOff } = await request.json();
      const valid = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'None'];
      if (!valid.includes(weekOff)) return json({ error: 'Invalid week-off day.' }, 400);
      if (id) {
        await env.DB.prepare('UPDATE users SET week_off=? WHERE id=?').bind(weekOff, id).run();
      } else if (dept) {
        if (hostel && hostel !== 'All Hostels') {
          await env.DB.prepare("UPDATE users SET week_off=? WHERE dept=? AND hostel=? AND role IN ('employee', 'intern')").bind(weekOff, dept, hostel).run();
        } else {
          await env.DB.prepare("UPDATE users SET week_off=? WHERE dept=? AND role IN ('employee', 'intern')").bind(weekOff, dept).run();
        }
      } else {
        return json({ error: 'Provide resident id or department.' }, 400);
      }
      return json({ ok: true });
    }

    if (path === '/api/archive/clean' && request.method === 'DELETE') {
      if (!session || session.role !== 'hr') return json({ error: 'HR Management sign-in required.' }, 401);
      const { month } = await request.json();
      if (!month || !/^\d{4}-\d{2}$/.test(month)) {
        return json({ error: 'Valid YYYY-MM month is required.' }, 400);
      }
      await env.DB.batch([
        env.DB.prepare("DELETE FROM attendance WHERE att_date LIKE ?").bind(`${month}%`),
        env.DB.prepare("DELETE FROM leaves WHERE from_date LIKE ?").bind(`${month}%`),
        env.DB.prepare("DELETE FROM messages WHERE created_at LIKE ?").bind(`${month}%`),
        env.DB.prepare("DELETE FROM gate_passes WHERE leave_date LIKE ?").bind(`${month}%`),
      ]);
      return json({ ok: true, cleanedMonth: month });
    }

    return json({ error: 'Not Found' }, 404);
  },
  async scheduled(event, env, ctx) {
    if (!env.DB) return;
    await ensureSchema(env.DB);
    // Auto-clean logs older than 90 days on the 1st of every month so D1 stays fast & never fills up
    await env.DB.batch([
      env.DB.prepare("DELETE FROM attendance WHERE att_date < date('now', '-90 days')"),
      env.DB.prepare("DELETE FROM leaves WHERE to_date < date('now', '-90 days')"),
      env.DB.prepare("DELETE FROM messages WHERE created_at < datetime('now', '-90 days')"),
      env.DB.prepare("DELETE FROM gate_passes WHERE leave_date < date('now', '-90 days')"),
    ]);
  },
};
