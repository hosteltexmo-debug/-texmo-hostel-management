CREATE TABLE IF NOT EXISTS hostels (
  name TEXT PRIMARY KEY,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS rooms (
  id TEXT PRIMARY KEY,
  hostel TEXT NOT NULL,
  block TEXT NOT NULL,
  room_name TEXT NOT NULL,
  base_capacity INTEGER NOT NULL,
  extra_beds INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('hr', 'employee', 'intern')),
  password_hash TEXT NOT NULL,
  hostel TEXT,
  dept TEXT NOT NULL,
  shift TEXT NOT NULL,
  room TEXT,
  status TEXT NOT NULL DEFAULT 'IN' CHECK (status IN ('IN', 'OUT', 'VACATED')),
  phone TEXT DEFAULT '-',
  last_update TEXT NOT NULL,
  last_shift_week TEXT DEFAULT '',
  week_off TEXT DEFAULT 'Sunday',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS leaves (
  id TEXT PRIMARY KEY,
  hostel TEXT NOT NULL,
  emp_id TEXT NOT NULL,
  emp_name TEXT NOT NULL,
  dept TEXT NOT NULL,
  leave_type TEXT NOT NULL,
  from_date TEXT NOT NULL,
  to_date TEXT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Approved', 'Rejected')),
  remark TEXT DEFAULT '',
  approved_at TEXT DEFAULT '',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS attendance (
  id TEXT PRIMARY KEY,
  att_date TEXT NOT NULL,
  hostel TEXT NOT NULL,
  emp_id TEXT NOT NULL,
  emp_name TEXT NOT NULL,
  dept TEXT NOT NULL,
  shift TEXT NOT NULL,
  cab_no TEXT DEFAULT 'Cab 1',
  att_status TEXT NOT NULL CHECK (att_status IN ('Present', 'Approved Leave', 'Silent Leave')),
  marked_by TEXT NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  hostel TEXT NOT NULL DEFAULT 'All Hostels',
  sender_id TEXT NOT NULL,
  sender_name TEXT NOT NULL,
  sender_role TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('Emergency', 'Feedback', 'Notice')),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS gate_passes (
  id TEXT PRIMARY KEY,
  hostel TEXT NOT NULL,
  emp_id TEXT NOT NULL,
  emp_name TEXT NOT NULL,
  emp_role TEXT NOT NULL,
  dept TEXT NOT NULL,
  req_type TEXT NOT NULL CHECK (req_type IN ('OUT', 'IN', 'VACATED')),
  leave_date TEXT NOT NULL,
  return_date TEXT DEFAULT '',
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Approved', 'Rejected')),
  remark TEXT DEFAULT '',
  approved_at TEXT DEFAULT '',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS resident_history (
  id TEXT PRIMARY KEY,
  emp_id TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  role TEXT NOT NULL,
  hostel TEXT NOT NULL,
  dept TEXT NOT NULL,
  exit_type TEXT NOT NULL CHECK (exit_type IN ('Normal Vacate', 'Resigned', 'Malpractice')),
  reason TEXT NOT NULL,
  is_red_flag INTEGER NOT NULL DEFAULT 0,
  exit_date TEXT NOT NULL,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  last_attempt TEXT DEFAULT '',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
