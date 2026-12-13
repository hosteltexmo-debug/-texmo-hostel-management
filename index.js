import htmlApp from './app.html';

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
  });


async function makeQrToken(secret, attDate, shift, slot) {
  const raw = `${secret}|${attDate}|${shift}|${slot}`;
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
  return Array.from(new Uint8Array(buf)).slice(0, 6).map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}

async function hashPassword(pw) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pw));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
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
  ]);

  for (const sql of [
    "ALTER TABLE users ADD COLUMN hostel TEXT DEFAULT 'Vada Madurai'",
    "ALTER TABLE leaves ADD COLUMN hostel TEXT DEFAULT 'Vada Madurai'",
    "ALTER TABLE messages ADD COLUMN hostel TEXT DEFAULT 'All Hostels'",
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

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === 'OPTIONS') {
      return new Response(null, {
        headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' },
      });
    }

    if (path === '/' && request.method === 'GET') {
      return new Response(htmlApp, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    }

    if (!env.DB) return json({ error: 'Database (DB) is not bound in Cloudflare.' }, 500);
    await ensureSchema(env.DB);


    if (path === '/api/qr-token' && request.method === 'GET') {
      const attDate = url.searchParams.get('date') || todayIST();
      const shift = url.searchParams.get('shift') || '7.30 to 4.00';
      const slot = Math.floor(Date.now() / 30000);
      const secret = env.HR_MASTER_KEY || 'TEXMO2026';
      const token = await makeQrToken(secret, attDate, shift, slot);
      const secondsLeft = 30 - (Math.floor(Date.now() / 1000) % 30);
      return json({ payload: `TEXMO-CAB|${attDate}|${shift}|${token}`, secondsLeft });
    }

    if (path === '/api/rooms-availability' && request.method === 'GET') {
      const [hostelsRes, roomsRes, occRes] = await Promise.all([
        env.DB.prepare('SELECT name FROM hostels ORDER BY created_at ASC').all(),
        env.DB.prepare('SELECT * FROM rooms ORDER BY hostel, block, room_name').all(),
        env.DB.prepare("SELECT hostel, room, COUNT(*) as cnt FROM users WHERE role IN ('employee', 'intern', 'staff') AND status != 'VACATED' GROUP BY hostel, room").all(),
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
      const { name } = await request.json();
      if (!name || !name.trim()) return json({ error: 'Hostel name is required.' }, 400);
      await env.DB.prepare('INSERT OR IGNORE INTO hostels (name) VALUES (?)').bind(name.trim()).run();
      return json({ ok: true, name: name.trim() }, 201);
    }

    if (path === '/api/register' && request.method === 'POST') {
      const body = await request.json();
      const { id, name, role, password, hostel, dept, shift, room, phone, masterKey } = body;
      if (!id || !name || !password || !role) return json({ error: 'Please fill all required fields.' }, 400);
      if (!['hr', 'employee', 'intern', 'staff'].includes(role)) return json({ error: 'Invalid role selected.' }, 400);

      if (role === 'hr') {
        const expected = env.HR_MASTER_KEY;
        if (!expected) return json({ error: 'HR_MASTER_KEY is not set in Cloudflare.' }, 500);
        if (masterKey !== expected) return json({ error: 'Invalid HR Master Key. Access denied.' }, 403);
      } else {
        if (!hostel || !room) return json({ error: 'Please select Hostel and Room.' }, 400);
        const { results: rRows } = await env.DB.prepare('SELECT * FROM rooms WHERE hostel=? AND room_name=?').bind(hostel, room).all();
        if (!rRows.length) return json({ error: 'Selected room does not exist.' }, 400);
        const totalCap = rRows[0].base_capacity + (rRows[0].extra_beds || 0);
        const { results: roomOcc } = await env.DB.prepare("SELECT COUNT(*) as cnt FROM users WHERE role IN ('employee', 'intern', 'staff') AND hostel=? AND room=? AND status != 'VACATED'").bind(hostel, room).all();
        if ((roomOcc[0]?.cnt || 0) >= totalCap) return json({ error: `${room} in ${hostel} is FULL (${totalCap}/${totalCap}).` }, 400);
      }

      const pwHash = await hashPassword(password);
      const now = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
      const cleanId = id.trim().toUpperCase();
      try {
        await env.DB.prepare(
          'INSERT INTO users (id, name, role, password_hash, hostel, dept, shift, room, status, phone, last_update) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        ).bind(cleanId, name.trim(), role, pwHash, role === 'hr' ? 'All Hostels' : hostel, role === 'hr' ? 'HR & Admin' : dept || 'PDN', role === 'hr' ? '7.30 to 4.00' : shift || '7.30 to 4.00', role === 'hr' ? null : room, 'IN', (phone || '-').trim(), now).run();
        return json({ user: { id: cleanId, name: name.trim(), role, hostel: role === 'hr' ? 'All Hostels' : hostel, dept: role === 'hr' ? 'HR & Admin' : dept, shift: role === 'hr' ? '7.30 to 4.00' : shift, room: role === 'hr' ? null : room, status: 'IN', phone: (phone || '-').trim(), last_update: now } }, 201);
      } catch (e) {
        return json({ error: 'This ID is already registered.' }, 409);
      }
    }

    if (path === '/api/login' && request.method === 'POST') {
      const { id, password, role } = await request.json();
      const pwHash = await hashPassword(password || '');
      const { results } = await env.DB.prepare('SELECT id, name, role, hostel, dept, shift, room, status, phone, last_update FROM users WHERE UPPER(id)=UPPER(?) AND role=? AND password_hash=?').bind((id || '').trim(), role || 'employee', pwHash).all();
      if (!results.length) return json({ error: 'Invalid ID or password for this portal.' }, 401);
      return json({ user: results[0] });
    }

    if (path === '/api/state' && request.method === 'GET') {
      await autoReturnShiftWorkers(env.DB);
      const [hostels, rooms, users, leaves, attendance, messages, gatePasses] = await Promise.all([
        env.DB.prepare('SELECT name FROM hostels ORDER BY created_at ASC').all(),
        env.DB.prepare('SELECT * FROM rooms ORDER BY hostel, block, room_name').all(),
        env.DB.prepare('SELECT id, name, role, hostel, dept, shift, room, status, phone, last_update FROM users ORDER BY created_at DESC').all(),
        env.DB.prepare('SELECT * FROM leaves ORDER BY created_at DESC LIMIT 200').all(),
        env.DB.prepare('SELECT * FROM attendance ORDER BY att_date DESC, created_at DESC LIMIT 500').all(),
        env.DB.prepare('SELECT * FROM messages ORDER BY created_at DESC LIMIT 200').all(),
        env.DB.prepare('SELECT * FROM gate_passes ORDER BY created_at DESC LIMIT 200').all(),
      ]);
      return json({ hostels: hostels.results.map((h) => h.name), rooms: rooms.results, users: users.results, leaves: leaves.results, attendance: attendance.results, messages: messages.results, gatePasses: gatePasses.results });
    }

    if (path === '/api/attendance' && request.method === 'POST') {
      const { attDate, hostel, empId, empName, dept, shift, attStatus, markedBy, qrToken } = await request.json();
      if (!attDate || !empId || !attStatus) return json({ error: 'Missing attendance fields.' }, 400);
      if (markedBy === 'Cab QR Scan') {
        const slot = Math.floor(Date.now() / 30000);
        const secret = env.HR_MASTER_KEY || 'TEXMO2026';
        const validCurr = await makeQrToken(secret, attDate, shift, slot);
        const validPrev = await makeQrToken(secret, attDate, shift, slot - 1);
        if (!qrToken || (qrToken !== validCurr && qrToken !== validPrev)) {
          return json({ error: 'QR Code Expired! Scan the live QR at the cab.' }, 403);
        }
      }
      const id = `${attDate}__${empId}`;
      const now = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
      await env.DB.prepare(
        'INSERT OR REPLACE INTO attendance (id, att_date, hostel, emp_id, emp_name, dept, shift, att_status, marked_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).bind(id, attDate, hostel, empId, empName, dept, shift, attStatus, markedBy || empName).run();
      if (attStatus === 'Present') {
        const tag = markedBy === 'Cab QR Scan' ? `Cab Scanned (${now})` : now;
        await env.DB.prepare("UPDATE users SET status='OUT', shift=?, last_update=? WHERE id=?").bind(shift, tag, empId).run();
      }
      return json({ ok: true, time: now }, 201);
    }

    if (path === '/api/attendance/bulk-silent' && request.method === 'POST') {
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
      const { hostel, block, roomName, baseCapacity } = await request.json();
      if (!hostel || !block || !roomName || !baseCapacity) return json({ error: 'All room fields are required.' }, 400);
      const id = `${hostel.slice(0, 4).toUpperCase()}_${roomName.trim()}_${Date.now().toString().slice(-4)}`;
      await env.DB.prepare('INSERT INTO rooms (id, hostel, block, room_name, base_capacity, extra_beds) VALUES (?, ?, ?, ?, ?, 0)')
        .bind(id, hostel, block.trim(), roomName.trim(), Number(baseCapacity)).run();
      return json({ ok: true }, 201);
    }

    if (path === '/api/rooms/extra-bed' && request.method === 'PATCH') {
      const { roomId, delta } = await request.json();
      await env.DB.prepare('UPDATE rooms SET extra_beds = MAX(0, extra_beds + ?) WHERE id = ?').bind(Number(delta || 1), roomId).run();
      return json({ ok: true });
    }

    if (path === '/api/status' && request.method === 'PATCH') {
      const { id, status, room, hostel } = await request.json();
      const now = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
      if (room && hostel) {
        await env.DB.prepare('UPDATE users SET hostel=?, room=?, last_update=? WHERE id=?').bind(hostel, room, now, id).run();
      }
      if (status) {
        await env.DB.prepare('UPDATE users SET status=?, last_update=? WHERE id=?').bind(status, now, id).run();
      }
      return json({ ok: true, last_update: now });
    }

    if (path === '/api/users' && request.method === 'DELETE') {
      const { id } = await request.json();
      await env.DB.batch([
        env.DB.prepare('DELETE FROM users WHERE id = ?').bind(id),
        env.DB.prepare('DELETE FROM leaves WHERE emp_id = ?').bind(id),
        env.DB.prepare('DELETE FROM attendance WHERE emp_id = ?').bind(id),
      ]);
      return json({ ok: true });
    }

    if (path === '/api/leaves' && request.method === 'POST') {
      const { hostel, empId, empName, dept, leaveType, fromDate, toDate, reason } = await request.json();
      if (!empId || !reason) return json({ error: 'Reason is required.' }, 400);
      const id = 'LV-' + Date.now().toString().slice(-6);
      await env.DB.prepare('INSERT INTO leaves (id, hostel, emp_id, emp_name, dept, leave_type, from_date, to_date, reason) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(id, hostel || 'Vada Madurai', empId, empName, dept, leaveType, fromDate, toDate, reason.trim()).run();
      return json({ ok: true, id }, 201);
    }

    if (path === '/api/leaves' && request.method === 'PATCH') {
      const { id, status, remark } = await request.json();
      await env.DB.prepare('UPDATE leaves SET status=?, remark=? WHERE id=?').bind(status, remark || '', id).run();
      return json({ ok: true });
    }

    if (path === '/api/messages' && request.method === 'POST') {
      const { hostel, senderId, senderName, senderRole, category, title, body } = await request.json();
      if (!title || !body) return json({ error: 'Title and message are required.' }, 400);
      const id = 'MSG-' + Date.now().toString().slice(-6);
      await env.DB.prepare('INSERT INTO messages (id, hostel, sender_id, sender_name, sender_role, category, title, body) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(id, hostel || 'All Hostels', senderId, senderName, senderRole, category, title.trim(), body.trim()).run();
      return json({ ok: true, id }, 201);
    }


    if (path === '/api/gate-pass' && request.method === 'POST') {
      const { hostel, empId, empName, empRole, dept, reqType, leaveDate, returnDate, reason } = await request.json();
      if (!empId || !reqType || !reason) return json({ error: 'Request type and reason are required.' }, 400);
      if (!['OUT', 'IN', 'VACATED'].includes(reqType)) return json({ error: 'Invalid request type.' }, 400);
      const id = 'GP-' + Date.now().toString().slice(-6);
      await env.DB.prepare('INSERT INTO gate_passes (id, hostel, emp_id, emp_name, emp_role, dept, req_type, leave_date, return_date, reason) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(id, hostel || 'Vada Madurai', empId, empName, empRole || 'employee', dept || 'PDN', reqType, leaveDate || todayIST(), returnDate || '', reason.trim()).run();
      return json({ ok: true, id }, 201);
    }

    if (path === '/api/gate-pass' && request.method === 'PATCH') {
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

    if (path === '/api/archive/clean' && request.method === 'DELETE') {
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
